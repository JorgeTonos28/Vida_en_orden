// Fixed synthetic/local rehearsal. No target URL, credentials or remote DB option.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getPlatformProxy } from 'wrangler';
import { sitesMigrationProjection } from './sites-migration-projection.mjs';
import { planSitesUpgrade } from './sites-upgrade-migration-plan.mjs';
import { runWithDomainDatabase } from '../lib/domain/context.ts';
import { v2Action } from '../lib/domain/v2-service.ts';
import { action } from '../lib/domain/home-service.ts';
import { createMcpReadService } from '../lib/mcp/read-service.ts';
import { canonicalize } from '../lib/mcp/plans/canonical.ts';
import { BUSINESS_TABLES } from '../lib/mcp/plans/tables.ts';
import { runtimeProposalEngine } from '../lib/mcp/plans/runtime.ts';
import { MCP_SCHEMA_MANIFEST, MCP_SCHEMA_PREFIX_DIGESTS } from '../lib/mcp/schema/manifest.generated.ts';
if (process.argv.length !== 2)
    throw Error('This rehearsal accepts no arguments or targets; it only creates temporary synthetic LOCAL databases.');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), scratch = mkdtempSync(join(tmpdir(), 'veo-phase2-upgrade-')), wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const migrations = sitesMigrationProjection(join(root, 'drizzle')), owner = { userId: 'synthetic-upgrade-owner', email: 'owner@example.test', fullName: null }, date = '2026-11-24', month = '2026-11';
const hash = value => createHash('sha256').update(value).digest('hex');
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' };
delete env.CLOUDFLARE_API_TOKEN;
delete env.CLOUDFLARE_ACCOUNT_ID;
delete env.CLOUDFLARE_API_KEY;
writeFileSync(join(scratch, 'empty.env'), '');
function location(name) { const dir = join(scratch, name), migrationDir = join(dir, 'migrations'), state = join(dir, '.wrangler/state'), config = join(dir, 'wrangler.json'); mkdirSync(migrationDir, { recursive: true }); writeFileSync(config, JSON.stringify({ name: 'synthetic-upgrade-' + name, compatibility_date: '2026-05-15', compatibility_flags: ['nodejs_compat'], d1_databases: [{ binding: 'DB', database_name: 'synthetic-upgrade', database_id: '00000000-0000-4000-8000-000000000000', migrations_dir: migrationDir }] })); return { dir, migrationDir, state, config }; }
function cli(target, args) { assert.ok(args.includes('--local') && !args.includes('--remote')); return execFileSync(process.execPath, [wrangler, 'd1', ...args, '--config', target.config, '--env-file', join(scratch, 'empty.env')], { cwd: target.dir, env, encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024, timeout: 120000 }); }
const proxy = target => getPlatformProxy({ configPath: target.config, envFiles: [], persist: { path: join(target.state, 'v3') }, remoteBindings: false });
const source = location('source'), restored = location('restored');
let live;
async function business(db) {
    // Compare the schema/data shared across the legacy v17 and candidate v18+ layouts.
    // v18 fields are intentionally excluded: this rehearsal proves older business rows survive
    // additive upgrades, while dedicated v17→v18 fixtures assert the new fields separately.
    const excludedTables = new Set(['finance_banks', 'finance_spaces', 'finance_space_accounts', 'finance_space_preferences', 'finance_concept_categories', 'finance_task_budget_allocations', 'finance_transaction_distributions', 'home_user_preferences']);
    const excludedColumns = new Set(['bank_id', 'holder_name', 'holder_identification', 'account_number', 'account_type', 'safety_buffer_minor', 'space_id', 'finance_space_id', 'income_reliable', 'recharge_tax_rate_bps', 'recharge_tax_minor', 'distribution_revision', 'concept_id', 'budget_coverage_scope', 'obligation_coverage_snapshot', 'source_account_name_snapshot', 'source_bank_name_snapshot', 'source_bank_id_snapshot', 'destination_account_name_snapshot', 'destination_bank_name_snapshot', 'destination_bank_id_snapshot', 'transfer_fee_rate_bps_snapshot', 'transfer_fee_surcharge_minor_snapshot', 'allocation_detail', 'detail', 'concept_review_status', 'source_task_id', 'active', 'estimated_expense_minor', 'expense_category_id', 'expense_concept_id', 'expense_adjustment_pending']);
    const existingTables = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(row => String(row.name)));
    const tables = [];
    for (const t of BUSINESS_TABLES.filter(t => !excludedTables.has(t.name) && !t.name.startsWith('shopping_') && existingTables.has(t.name))) {
        const existingColumns = new Set((await db.prepare(`PRAGMA table_info(${t.name})`).all()).results.map(row => String(row.name)));
        tables.push({ ...t, columns: t.columns.filter(column => !excludedColumns.has(column) && existingColumns.has(column)) });
    }
    const results = await db.batch(tables.map(t => db.prepare(`SELECT ${t.columns.join(',')} FROM ${t.name} ORDER BY ${t.primaryKey}`)));
    return Object.fromEntries(tables.map((t, i) => [t.name, results[i].results.map(canonicalize).sort()]));
}
async function ledger(db) { return (await db.prepare('SELECT id,name,applied_at FROM d1_migrations ORDER BY id').all()).results; }
async function views(db) { const reads = createMcpReadService(db, owner, () => new Date(date + 'T16:00:00Z')); return { accounts: await reads.listAccounts({ as_of: date, include_archived: true, limit: 50 }), budget: await reads.getBudget({ month, limit: 50 }), report: await reads.getFinanceReport({ date_from: date, date_to: date, group_by: 'type', limit: 50 }), references: await reads.validateReferences({ limit: 50 }) }; }
try {
    for (const m of migrations.filter(m => Number(m.file.slice(0, 4)) <= 7))
        writeFileSync(join(source.migrationDir, m.file), m.sql);
    for (const file of readdirSync(join(root, 'tests/fixtures/sites-phase2-migrations')).filter(file => file.endsWith('.sql')))
        cpSync(join(root, 'tests/fixtures/sites-phase2-migrations', file), join(source.migrationDir, file));
    cli(source, ['migrations', 'apply', 'DB', '--local', '--persist-to', source.state]);
    live = await proxy(source);
    const db = live.env.DB;
    const ui = body => runWithDomainDatabase(db, () => v2Action(owner.userId, body), () => new Date(date + 'T16:00:00Z'));
    await runWithDomainDatabase(db, () => action(owner.userId, 'Synthetic owner', { action: 'createTask', title: 'Synthetic preserved task' }));
    const task = (await db.prepare("SELECT id FROM home_tasks WHERE title='Synthetic preserved task'").first()).id;
    await ui({ action: 'area.create', name: 'Synthetic preserved area' });
    const area = (await db.prepare("SELECT id FROM home_areas WHERE name='Synthetic preserved area'").first()).id;
    await ui({ action: 'project.create', name: 'Synthetic preserved project', areaId: area });
    const project = (await db.prepare("SELECT id FROM home_projects WHERE name='Synthetic preserved project'").first()).id;
    await ui({ action: 'event.create', title: 'Synthetic preserved event', startDate: date, allDay: true, linkedTaskId: task, projectId: project });
    for (const [name, openingBalanceMinor, bankName] of [['Synthetic A', 100000, 'Synthetic bank A'], ['Synthetic B', 0, 'Synthetic bank B']])
        await ui({ action: 'finance.account.create', name, type: 'bank', openingBalanceMinor, openingBalanceDate: date, bankName });
    const accounts = (await db.prepare("SELECT id,name FROM finance_accounts WHERE name LIKE 'Synthetic %' ORDER BY name").all()).results, a = accounts[0].id, b = accounts[1].id;
    await ui({ action: 'finance.category.create', name: 'Synthetic preserved category', kind: 'expense' });
    const category = (await db.prepare("SELECT id FROM finance_categories WHERE name='Synthetic preserved category'").first()).id;
    await ui({ action: 'finance.settings.update', timezone: 'America/Santo_Domingo', safetyBufferMinor: 500, transferSameBankRateBps: 0, transferAchRateBps: 5, transferLbtrSurchargeMinor: 100, transferBankFees: {} });
    // Seed only the legacy-format budget/transaction rows here. Their current interactive write
    // actions correctly require the explicit v18 installer; this rehearsal begins at the older
    // Sites schema and must preserve representative pre-v18 rows without bypassing production.
    await db.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,'Asignación base','base',?,?)").bind('synthetic-preserved-budget', owner.userId, month, category, 20000, date, date).run();
    const txStamp = `${date}T16:00:00.000Z`;
    await db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,destination_account_id,amount_minor,occurred_on,status,category_id,task_id,project_id,description,transfer_mode,fee_minor,payment_method,counterparty_bank,fee_category_id,goal_id,goal_reservation_consumed_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'confirmed',NULL,NULL,NULL,?, 'ach',0,'transfer','',NULL,NULL,0,?,?)").bind('synthetic-preserved-transfer', owner.userId, 'transfer', a, b, 12345, date, 'Synthetic preserved transfer', txStamp, txStamp).run();
    await db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,task_id,project_id,description,payment_method,counterparty_bank,fee_minor,goal_reservation_consumed_minor,created_at,updated_at) VALUES(?,?, 'expense',?,?,?,'confirmed',?,?,?,?, 'standard','',0,0,?,?)").bind('synthetic-preserved-expense', owner.userId, a, 2500, date, category, task, project, 'Synthetic preserved expense', txStamp, txStamp).run();
    const obligationId = 'synthetic-preserved-obligation', occurrenceId = 'synthetic-preserved-occurrence', stamp = `${date}T12:00:00.000Z`;
    await db.prepare('INSERT INTO finance_obligations(id,owner_id,title,concept,kind,expected_amount_minor,reserved_minor,account_id,category_id,frequency,covered_by_budget,reserve_month,income_payment_mode,expense_payment_mode,next_due_date,active,stopped_from_month,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(obligationId, owner.userId, 'Synthetic preserved obligation', 'Synthetic preserved obligation', 'expense', 2000, 1000, a, category, 'monthly', 1, month, 'fixed', 'fixed', date, 1, null, stamp, stamp).run();
    await db.prepare('INSERT INTO finance_obligation_occurrences(id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(occurrenceId, owner.userId, obligationId, date, 2000, 0, 'pending', null, stamp, stamp).run();
    await ui({ action: 'finance.goal.create', title: 'Synthetic preserved goal', targetMinor: 5000, accountId: a, categoryId: category });
    const goal = (await db.prepare("SELECT id FROM finance_goals WHERE title='Synthetic preserved goal'").first()).id;
    await ui({ action: 'finance.goal.contribute', goalId: goal, amountMinor: 3000, occurredOn: date });
    await db.prepare("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<2100) INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,description,status,voided_at,created_at,updated_at) SELECT 'synthetic-old-'||x,?,'expense',?,1,?,'Synthetic preserved history','voided',?,?,? FROM n").bind(owner.userId, a, date, date, date, date).run();
    await db.prepare("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<5000) INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT 'synthetic-audit-'||x,?,'task',?,'updated','{}',? FROM n").bind(owner.userId, task, date).run();
    const beforeBusiness = await business(db), beforeViews = await views(db), beforeLedger = await ledger(db);
    assert.equal(beforeLedger.length, 11);
    const obligationColumns = (await db.prepare('PRAGMA table_info(finance_obligations)').all()).results.map(row => String(row.name));
    const legacyPlan = planSitesUpgrade({ directory: join(root, 'drizzle'), lineage: 'sites-phase2', ledger: beforeLedger.map(row => ({ id: Number(row.id), name: String(row.name) })), columns: { finance_obligations: obligationColumns } });
    assert.equal(legacyPlan.status, 'dry_run_only');
    assert.equal(legacyPlan.startsAt, 12);
    assert.deepEqual(legacyPlan.migrations.map(item => item.id), Array.from({ length: legacyPlan.migrations.length }, (_, index) => legacyPlan.startsAt + index), 'planned D1 migrations remain a contiguous sequence');
    assert.ok(legacyPlan.migrations[10].file.startsWith('0022_') && legacyPlan.migrations[10].basedOn === '0018_issue39_44_concepts_and_task_forecasts.sql');
    assert.ok(legacyPlan.migrations[11].file.startsWith('0023_') && legacyPlan.migrations[11].basedOn === '0019_bizarre_sister_grimm.sql');
    assert.equal(legacyPlan.ledgerUnchanged, true);
    assert.equal(legacyPlan.appliesSql, false);
    assert.equal(legacyPlan.modifiesLedger, false);
    assert.deepEqual(legacyPlan.skippedColumns.map(item => item.table + '.' + item.column).sort(), ['finance_obligations.expense_payment_mode','finance_obligations.income_payment_mode','finance_obligations.stopped_from_month']);
    const partiallyPresentPlan = planSitesUpgrade({
        directory: join(root, 'drizzle'), lineage: 'sites-phase2',
        ledger: beforeLedger.map(row => ({ id: Number(row.id), name: String(row.name) })),
        columns: { finance_obligations: [...obligationColumns, 'concept_id'], mcp_stage_finance_obligations: ['concept_id'] },
    });
    const partiallyPresentCoverageMigration = partiallyPresentPlan.migrations.find(item => item.basedOn === "0033_steady_nighthawk.sql");
    assert.ok(partiallyPresentCoverageMigration?.basedOn === '0033_steady_nighthawk.sql');
    assert.match(partiallyPresentCoverageMigration.sql, /finance_obligations` ADD `budget_coverage_scope`/);
    assert.doesNotMatch(partiallyPresentCoverageMigration.sql, /finance_obligations` ADD `concept_id`/);
    assert.match(partiallyPresentCoverageMigration.sql, /mcp_stage_finance_obligations` ADD `budget_coverage_scope`/);
    assert.doesNotMatch(partiallyPresentCoverageMigration.sql, /mcp_stage_finance_obligations` ADD `concept_id`/);
    assert.deepEqual(partiallyPresentPlan.skippedColumns.filter(item => item.migration === '0033_steady_nighthawk.sql').map(item => `${item.table}.${item.column}`).sort(), ['finance_obligations.concept_id','mcp_stage_finance_obligations.concept_id']);
    assert.equal(beforeViews.references.valid, true);
    await live.dispose();
    live = undefined;
    const backup = join(scratch, 'native-phase2.sql'), backupStart = performance.now();
    cli(source, ['export', 'DB', '--local', '--output', backup, '--compatibility', 'd1']);
    const backupMs = performance.now() - backupStart;
    const backupBytes = readFileSync(backup);
    assert.ok(backupBytes.toString('utf8').includes('d1_migrations'), 'Native export omitted migration ledger');
    const second = join(scratch, 'native-phase2-copy.sql');
    cpSync(backup, second);
    assert.equal(hash(readFileSync(second)), hash(backupBytes));
    const restoreStart = performance.now();
    cli(restored, ['execute', 'DB', '--local', '--persist-to', restored.state, '--file', second]);
    const restoreMs = performance.now() - restoreStart;
    live = await proxy(restored);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    assert.deepEqual(await ledger(live.env.DB), beforeLedger);
    assert.equal(canonicalize(await views(live.env.DB)), canonicalize(beforeViews));
    await live.dispose();
    live = undefined;
    for (const migration of legacyPlan.migrations.slice(0, 5))
        writeFileSync(join(restored.migrationDir, migration.file), migration.sql);
    const upgradeStart = performance.now();
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    const intermediateLedger = await ledger(live.env.DB);
    assert.equal(intermediateLedger.length, 16);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    await live.dispose();
    live = undefined;
    const finalMigration = legacyPlan.migrations[5];
    assert.ok(finalMigration.file.startsWith('0017_'), 'Expected the aliased domain-parity migration');
    // Inject a failure AFTER the staged obligation columns, only in this temporary fixture.
    // Native migration atomicity must roll back both DDL and ledger insertion.
    writeFileSync(join(restored.migrationDir, finalMigration.file), finalMigration.sql + "\nINSERT INTO synthetic_missing_table(id) VALUES('synthetic-failure');\n");
    assert.throws(() => cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]), error => {
        assert.notEqual(error.status, 0);
        assert.match(String(error.stdout) + String(error.stderr), /synthetic_missing_table/);
        return true;
    });
    live = await proxy(restored);
    assert.deepEqual(await ledger(live.env.DB), intermediateLedger);
    assert.deepEqual((await live.env.DB.prepare('PRAGMA index_info(audit_log_seed_context_idx)').all()).results.map(r => r.name), ['owner_id', 'entity_type', 'entity_id', 'action', 'id']);
    const failedStageColumns = new Set((await live.env.DB.prepare('PRAGMA table_info(mcp_stage_finance_obligations)').all()).results.map(r => r.name));
    for (const column of ['income_payment_mode','expense_payment_mode','stopped_from_month']) assert.ok(!failedStageColumns.has(column), 'Failed migration left partial staged DDL');
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    assert.equal(canonicalize(await views(live.env.DB)), canonicalize(beforeViews));
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, finalMigration.file), finalMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    let upgradeMs = performance.now() - upgradeStart;
    live = await proxy(restored);
    let upgraded = live.env.DB, afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 17);
    assert.deepEqual(afterLedger.slice(0, 11), beforeLedger);
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal(canonicalize(await views(upgraded)), canonicalize(beforeViews));
    const userTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.filter(r => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_') && r.name !== 'd1_migrations');
    assert.equal(userTables.length, 48);
    assert.equal((await upgraded.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger'").first()).n, 54);
    await live.dispose();
    live = undefined;
    const installerMigration = legacyPlan.migrations[6];
    assert.ok(installerMigration.file.startsWith('0018_'), 'Expected the aliased MCP schema marker migration');
    writeFileSync(join(restored.migrationDir, installerMigration.file), installerMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    upgradeMs = performance.now() - upgradeStart;
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 18);
    const authorizationMigration = legacyPlan.migrations[7];
    assert.ok(authorizationMigration.file.startsWith('0019_'), 'Expected the aliased temporary-authorization migration');
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, authorizationMigration.file), authorizationMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 19);
    await live.dispose();
    live = undefined;
    const confidenceMigration = legacyPlan.migrations[8];
    assert.ok(confidenceMigration.file.startsWith('0020_'), 'Expected the income confidence migration.');
    writeFileSync(join(restored.migrationDir, confidenceMigration.file), confidenceMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 20);
    assert.equal((await upgraded.prepare('SELECT income_reliable FROM finance_obligations WHERE id=?').bind(obligationId).first()).income_reliable, null, 'The migration leaves the synthetic pre-existing obligation unclassified.');
    const finalUserTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.filter(r => !r.name.startsWith('sqlite_') && !r.name.startsWith('_cf_') && r.name !== 'd1_migrations');
    assert.equal(finalUserTables.length, 51);
    assert.ok(finalUserTables.some(r=>r.name==='mcp_owner_authorization_challenges'));
    assert.ok(finalUserTables.some(r=>r.name==='mcp_owner_authorizations'));
    const parityDb = upgraded;
    const parityLedger = afterLedger;
    const businessColumns = new Set((await parityDb.prepare('PRAGMA table_info(finance_obligations)').all()).results.map(r => r.name));
    const upgradedStageColumns = new Set((await parityDb.prepare('PRAGMA table_info(mcp_stage_finance_obligations)').all()).results.map(r => r.name));
    for (const column of ['income_payment_mode','expense_payment_mode','stopped_from_month','income_reliable']) { assert.ok(businessColumns.has(column)); assert.ok(upgradedStageColumns.has(column)); }
    assert.deepEqual((await parityDb.prepare('PRAGMA index_info(audit_log_seed_context_idx)').all()).results.map(r => r.name), ['owner_id', 'entity_type', 'entity_id', 'action', 'id']);
    assert.equal(await parityDb.prepare('SELECT installation_id FROM mcp_installation').first(), null, 'Read-only upgrade must not create an installation identity');
    const beforeRechargeEngine = runtimeProposalEngine(parityDb, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => beforeRechargeEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked before recharge schema' } }]), { code: 'migration_required' });
    assert.equal(canonicalize(await business(parityDb)), canonicalize(beforeBusiness));
    let d1IntegrityPragmaAvailable = true;
    try {
        assert.equal((await parityDb.prepare('PRAGMA integrity_check').first()).integrity_check, 'ok');
    }
    catch (error) {
        assert.match(String(error), /SQLITE_AUTH|not authorized/i);
        d1IntegrityPragmaAvailable = false;
    }
    const sqliteCopy = new DatabaseSync(':memory:');
    try {
        sqliteCopy.exec(backupBytes.toString('utf8'));
        assert.equal(sqliteCopy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    }
    finally {
        sqliteCopy.close();
    }
    assert.equal((await parityDb.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    await live.dispose();
    live = undefined;
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    assert.deepEqual(await ledger(live.env.DB), parityLedger);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    const rechargeMigration = legacyPlan.migrations[9];
    assert.ok(rechargeMigration.file.startsWith('0021_'), 'Expected the additive recharge migration after income reliability.');
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, rechargeMigration.file), rechargeMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 21);
    await upgraded.prepare('INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,?,?)').bind(21, MCP_SCHEMA_PREFIX_DIGESTS['21'], Date.now(), owner.userId).run();
    assert.deepEqual(afterLedger.slice(0, 11), beforeLedger);
    assert.equal((await upgraded.prepare('SELECT recharge_tax_rate_bps FROM finance_settings WHERE owner_id=?').bind(owner.userId).first()).recharge_tax_rate_bps, 20);
    assert.equal((await upgraded.prepare('SELECT recharge_tax_minor FROM finance_transactions WHERE description=?').bind('Synthetic preserved expense').first()).recharge_tax_minor, 0);
    for (const [table,column] of [['mcp_stage_finance_settings','recharge_tax_rate_bps'],['mcp_stage_finance_transactions','recharge_tax_minor']]) {
      const schema = (await upgraded.prepare('PRAGMA table_info('+table+')').all()).results;
      assert.ok(schema.some(item => item.name === column), table+'.'+column+' missing');
    }
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal(canonicalize(await views(upgraded)), canonicalize(beforeViews));
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const afterRechargeEngine = runtimeProposalEngine(upgraded, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => afterRechargeEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked before v18 concepts' } }]), { code: 'migration_required' });
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    await assert.rejects(() => afterRechargeEngine.health(), { code: 'migration_required' });
    const rechargeLedger = afterLedger;
    await live.dispose();
    live = undefined;
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    assert.deepEqual(await ledger(live.env.DB), rechargeLedger);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    const issueMigration = legacyPlan.migrations[10];
    assert.ok(issueMigration.file.startsWith('0022_') && issueMigration.basedOn === '0018_issue39_44_concepts_and_task_forecasts.sql');
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, issueMigration.file), issueMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 22);
    assert.deepEqual(afterLedger.slice(0, 11), beforeLedger);
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal((await upgraded.prepare("SELECT concept_id,detail,concept_review_status,description FROM finance_transactions WHERE id='synthetic-preserved-expense'").first()).concept_id, null);
    const oldExpense = await upgraded.prepare("SELECT concept_id,detail,concept_review_status,description FROM finance_transactions WHERE id='synthetic-preserved-expense'").first();
    assert.equal(oldExpense.detail, '');
    assert.equal(oldExpense.concept_review_status, 'pending');
    assert.equal(oldExpense.description, 'Synthetic preserved expense');
    const oldBudget = await upgraded.prepare("SELECT concept_id,concept,assigned_minor FROM finance_budgets WHERE id='synthetic-preserved-budget'").first();
    assert.equal(oldBudget.concept_id, null);
    assert.equal(oldBudget.concept, 'Asignación base');
    assert.equal(oldBudget.assigned_minor, 20000);
    const oldTask = await upgraded.prepare("SELECT estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id=?").bind(task).first();
    assert.equal(oldTask.estimated_expense_minor, null);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM finance_task_budget_allocations').first()).total, 0);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM finance_concept_categories').first()).total, 0);
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const migratedEngine = runtimeProposalEngine(upgraded, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => migratedEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked until shopping schema' } }]), { code: 'migration_required' });
    const issueLedger = afterLedger;
    await live.dispose();
    live = undefined;
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    assert.deepEqual(await ledger(live.env.DB), issueLedger);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    const shoppingMigration = legacyPlan.migrations[11];
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, shoppingMigration.file), shoppingMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 23);
    const shoppingTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name GLOB 'shopping_*' OR name GLOB 'mcp_stage_shopping_*')").all()).results.map(row => String(row.name));
    const stagedShoppingTables = shoppingTables.filter(name => name.startsWith('mcp_stage_shopping_'));
    const businessShoppingTables = shoppingTables.filter(name => name.startsWith('shopping_'));
    assert.equal(businessShoppingTables.length, 21);
    assert.equal(stagedShoppingTables.length, 21);
    assert.equal((await upgraded.prepare("SELECT count(*) AS total FROM sqlite_master WHERE type='trigger' AND name LIKE 'mcp_revision_shopping_%'").first()).total, 63);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM shopping_products').first()).total, 0, 'la migración solo instala esquema y no importa catálogo');
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM shopping_establishments').first()).total, 0, 'Nacional/Bravo se muestran como opciones integradas, no como datos de negocio sembrados');
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    const distributionMigration = legacyPlan.migrations[12];
    assert.ok(distributionMigration.file.startsWith('0024_') && distributionMigration.basedOn === '0020_warm_praxagora.sql');
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, distributionMigration.file), distributionMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 24);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM finance_transaction_distributions').first()).total, 0);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM mcp_stage_finance_transaction_distributions').first()).total, 0);
    assert.ok((await upgraded.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='index' AND name LIKE 'finance_transaction_distributions_%'").first()).total >= 3);
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const completeEngine = runtimeProposalEngine(upgraded, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => completeEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked between additive migrations' } }]), { code: 'migration_required' });
    const distributionLedger = afterLedger;
    await live.dispose();
    live = undefined;
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    assert.deepEqual(await ledger(live.env.DB), distributionLedger);
    assert.equal(canonicalize(await business(live.env.DB)), canonicalize(beforeBusiness));
    const revisionMigration = legacyPlan.migrations[13];
    assert.ok(revisionMigration.file.startsWith('0025_') && revisionMigration.basedOn === '0021_brave_iron_patriot.sql');
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, revisionMigration.file), revisionMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 25);
    for (const [table,column] of [['finance_transactions','distribution_revision'],['mcp_stage_finance_transactions','distribution_revision']]) {
      const schema=(await upgraded.prepare(`PRAGMA table_info(${table})`).all()).results;
      assert.ok(schema.some(item=>item.name===column),table+'.'+column+' missing');
    }
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const fullyInstalledEngine = runtimeProposalEngine(upgraded, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => fullyInstalledEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked until manifest is current' } }]), { code: 'migration_required' });
    assert.equal(afterLedger.length, 25);
    const privacyMigrations = legacyPlan.migrations.slice(14, 18);
    assert.deepEqual(privacyMigrations.map(item => item.basedOn), ['0022_cold_spirit.sql','0023_cool_boomerang.sql','0024_faithful_mimic.sql','0025_silky_stingray.sql']);
    await live.dispose();
    live = undefined;
    for (const migration of privacyMigrations) writeFileSync(join(restored.migrationDir, migration.file), migration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, 29);
    const privacyTables = ['privacy_authenticators','privacy_challenges','privacy_devices','privacy_recovery_codes','privacy_recovery_generations','privacy_sessions','privacy_settings'];
    const installedPrivacyTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'privacy_*' ORDER BY name").all()).results.map(row => String(row.name));
    assert.deepEqual(installedPrivacyTables, privacyTables);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM privacy_authenticators').first()).total, 0);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM privacy_settings').first()).total, 0, 'new privacy policies remain disabled until owner configuration');
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const notificationsMigration = legacyPlan.migrations[18];
    assert.ok(notificationsMigration?.file.endsWith('_sites_issue59_internal_notifications.sql') && notificationsMigration.basedOn === '0026_issue59_internal_notifications.sql');
    assert.equal(afterLedger.length, notificationsMigration.id - 1);
    await live.dispose();
    live = undefined;
    writeFileSync(join(restored.migrationDir, notificationsMigration.file), notificationsMigration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    afterLedger = await ledger(upgraded);
    assert.equal(afterLedger.length, notificationsMigration.id);
    const notificationTables = ['notification_budget_threshold_states','notification_rules','notification_settings','notifications'];
    const installedNotificationTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name GLOB 'notification_*' OR name='notifications') ORDER BY name").all()).results.map(row => String(row.name));
    assert.deepEqual(installedNotificationTables, notificationTables);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM notification_settings').first()).total, 0);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM notifications').first()).total, 0);
    for (const table of ['shopping_lists','mcp_stage_shopping_lists']) {
      const schema = (await upgraded.prepare(`PRAGMA table_info(${table})`).all()).results;
      assert.ok(schema.some(item => item.name === 'planned_for'), `${table}.planned_for missing`);
    }
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const multiuserMigration = legacyPlan.migrations[19];
    const financeWorkspaceMigration = legacyPlan.migrations[20];
    const obligationCoverageMigration = legacyPlan.migrations.find(item => item.basedOn === "0033_steady_nighthawk.sql");
    assert.ok(multiuserMigration?.file.endsWith('_issue43_invited_memberships.sql') && multiuserMigration.basedOn === '0027_issue43_invited_memberships.sql');
    assert.ok(financeWorkspaceMigration?.file.endsWith('_daffy_carmella_unuscione.sql') && financeWorkspaceMigration.basedOn === '0028_daffy_carmella_unuscione.sql');
    assert.ok(obligationCoverageMigration?.file.endsWith('_steady_nighthawk.sql') && obligationCoverageMigration.basedOn === '0033_steady_nighthawk.sql');
    for (const migration of [multiuserMigration, financeWorkspaceMigration]) writeFileSync(join(restored.migrationDir, migration.file), migration.sql);
    await live.dispose();
    live = undefined;
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    const workspaceLedger = await ledger(upgraded);
    assert.equal(workspaceLedger.length, financeWorkspaceMigration.id);
    const installedMultiuserTables = (await upgraded.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_access_audit','app_user_invites','app_users') ORDER BY name").all()).results.map(row => String(row.name));
    assert.deepEqual(installedMultiuserTables, ['app_access_audit','app_user_invites','app_users']);
    for (const table of ['finance_banks','finance_spaces','finance_space_accounts','finance_space_preferences','mcp_stage_finance_banks','mcp_stage_finance_spaces']) {
      const count = await upgraded.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first();
      assert.equal(count.total, 0, `${table} must start empty and must not seed business data`);
    }
    for (const [table,column] of [['finance_accounts','bank_id'],['finance_accounts','holder_name'],['finance_accounts','holder_identification'],['finance_accounts','account_number'],['finance_accounts','account_type'],['finance_budgets','space_id'],['mcp_stage_finance_accounts','account_number'],['mcp_stage_finance_budgets','space_id']]) {
      const schema = (await upgraded.prepare(`PRAGMA table_info(${table})`).all()).results;
      assert.ok(schema.some(item => item.name === column), `${table}.${column} missing`);
    }
    const existingAccountDefaults = (await upgraded.prepare("SELECT bank_id,holder_name,holder_identification,account_number,account_type FROM finance_accounts WHERE id IN (?,?) ORDER BY id").bind(a,b).all()).results;
    assert.equal(existingAccountDefaults.length, 2);
    assert.ok(existingAccountDefaults.every(row => row.bank_id == null && row.holder_name === '' && row.holder_identification === '' && row.account_number === '' && row.account_type === ''), 'existing accounts gain only neutral empty detail defaults');
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    assert.equal(canonicalize(await business(upgraded)), canonicalize(beforeBusiness));
    assert.equal(workspaceLedger.length, financeWorkspaceMigration.id);
    await live.dispose();
    live = undefined;
    const remainingMigrations = legacyPlan.migrations.slice(financeWorkspaceMigration.id - legacyPlan.startsAt + 1);
    const fundFlowMigration = remainingMigrations.find(item => item.basedOn === "0034_clean_luminals.sql");
    assert.ok(fundFlowMigration, "La migración de fondos debe estar incluida.");
    assert.equal(remainingMigrations.at(-1)?.file, fundFlowMigration.file);
    for (const migration of remainingMigrations) writeFileSync(join(restored.migrationDir, migration.file), migration.sql);
    cli(restored, ['migrations', 'apply', 'DB', '--local', '--persist-to', restored.state]);
    live = await proxy(restored);
    upgraded = live.env.DB;
    const coverageLedger = await ledger(upgraded);
    assert.equal(coverageLedger.length, fundFlowMigration.id);
    assert.equal((await upgraded.prepare('SELECT COUNT(*) AS total FROM home_user_preferences').first()).total, 0);
    assert.ok((await upgraded.prepare('SELECT safety_buffer_minor FROM finance_accounts WHERE id IN (?,?)').bind(a,b).all()).results.every(row => row.safety_buffer_minor == null));
    assert.ok((await upgraded.prepare('SELECT source_account_name_snapshot,source_bank_name_snapshot,source_bank_id_snapshot,destination_account_name_snapshot,destination_bank_name_snapshot,destination_bank_id_snapshot,transfer_fee_rate_bps_snapshot,transfer_fee_surcharge_minor_snapshot FROM finance_transactions WHERE id IN (?,?)').bind('synthetic-preserved-transfer','synthetic-preserved-expense').all()).results.every(row => Object.values(row).every(value => value == null)));
    assert.equal((await upgraded.prepare('SELECT finance_space_id FROM home_tasks WHERE id=?').bind(task).first()).finance_space_id, null);
    assert.equal((await upgraded.prepare("SELECT allocation_detail FROM finance_budgets WHERE id='synthetic-preserved-budget'").first()).allocation_detail, '');
    for (const table of ['finance_obligations','mcp_stage_finance_obligations']) {
      const columns = new Set((await upgraded.prepare(`PRAGMA table_info(${table})`).all()).results.map(row => String(row.name)));
      assert.ok(columns.has('concept_id'), `${table}.concept_id missing after v33`);
      assert.ok(columns.has('budget_coverage_scope'), `${table}.budget_coverage_scope missing after v33`);
    }
    const preservedObligation = await upgraded.prepare('SELECT concept_id,budget_coverage_scope FROM finance_obligations WHERE id=?').bind(obligationId).first();
    assert.equal(preservedObligation.concept_id, null, 'v33 does not infer a historical concept');
    assert.equal(preservedObligation.budget_coverage_scope, null, 'v33 does not infer a historical coverage scope');
    assert.equal((await upgraded.prepare('PRAGMA foreign_key_check').all()).results.length, 0);
    const finalBusiness = await business(upgraded);
    assert.equal(canonicalize(Object.fromEntries(Object.keys(beforeBusiness).map(key => [key, finalBusiness[key]]))), canonicalize(beforeBusiness), "preserve existing business rows");
    assert.deepEqual(finalBusiness.finance_fund_flows, [], "new fund flows must be empty");
    assert.deepEqual(finalBusiness.finance_fund_flow_links, [], "new fund links must be empty");
    await upgraded.prepare('UPDATE mcp_schema_installation SET manifest_version=?,manifest_digest=?,installed_at=?,installed_by=? WHERE id=1').bind(MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest, Date.now(), owner.userId).run();
    const currentSchemaEngine = runtimeProposalEngine(upgraded, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => currentSchemaEngine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked over quota' } }]), { code: 'snapshot_limit' });
    console.log(JSON.stringify({ status: 'passed', localOnly: true, synthetic: true, nativeWranglerExport: true, ledgerRestored: true, migrationPlanCandidateV33PartialResume: true, migrationsBefore: 11, migrationsPlanned: legacyPlan.migrations.length, migrationsApplied: coverageLedger.length, historicalTransactions: 2100, historicalAudits: 5000, v17RowsPreservedOnIssueMigration: true, oldConceptsLeftPendingReview: true, failedMigrationRolledBack: true, upgradeIncludesFailureRehearsal: true, repeatApplyNoChange: true, businessPreserved: true, viewsPreservedThroughV17: true, issue39And44MigrationAppliedSynthetic: true, shoppingSchemaAppliedSynthetic: true, financeDistributionSchemaAppliedSynthetic: true, privacySchemaAppliedSynthetic: true, notificationsSchemaAppliedSynthetic: true, invitedMembershipSchemaAppliedSynthetic: true, financeWorkspaceSchemaAppliedSynthetic: true, obligationCoverageSchemaAppliedSynthetic: true, historicalObligationsRemainUnclassified: true, privacyTables: installedPrivacyTables.length, notificationTables: installedNotificationTables.length, privacyDefaultsDisabled: true, workspaceDefaultsNeutral: true, shoppingBusinessTables: businessShoppingTables.length, shoppingStagingTables: stagedShoppingTables.length, shoppingRevisionTriggers: 63, noBusinessSeeded: true, indexVerified: true, domainParityColumnsVerified: true, authorizationTablesVerified: true, snapshotLimitFailsClosedAfterFullSchema: true, backupBytes: backupBytes.length, backupSha256: hash(backupBytes), backupMs, restoreMs, upgradeMs, d1IntegrityPragmaAvailable, exportedSqliteIntegrityVerified: true, sitesLedgerVerified: false, sitesUpgradeVerified: false, sitesMigrationPlanSynthetic: true }));
}
finally {
    await live?.dispose();
    const target = resolve(scratch);
    assert.ok(target.startsWith(resolve(tmpdir()) + sep) && target.includes('veo-phase2-upgrade-'));
    rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
