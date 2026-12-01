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
async function business(db) { const tables = BUSINESS_TABLES.map(t => ({ ...t, columns: t.columns.filter(column => column !== 'income_reliable') })); const results = await db.batch(tables.map(t => db.prepare(`SELECT ${t.columns.join(',')} FROM ${t.name} ORDER BY ${t.primaryKey}`))); return Object.fromEntries(tables.map((t, i) => [t.name, results[i].results.map(canonicalize).sort()])); }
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
    await ui({ action: 'finance.budget.set', month, categoryId: category, assignedMinor: 20000 });
    await ui({ action: 'finance.transaction.create', type: 'transfer', accountId: a, destinationAccountId: b, amountMinor: 12345, occurredOn: date, description: 'Synthetic preserved transfer', transferMode: 'ach' });
    await ui({ action: 'finance.transaction.create', type: 'expense', accountId: a, categoryId: category, amountMinor: 2500, occurredOn: date, description: 'Synthetic preserved expense', taskId: task, projectId: project });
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
    assert.deepEqual(legacyPlan.migrations.map(item => item.id), [12,13,14,15,16,17,18,19,20]);
    assert.equal(legacyPlan.ledgerUnchanged, true);
    assert.equal(legacyPlan.appliesSql, false);
    assert.equal(legacyPlan.modifiesLedger, false);
    assert.deepEqual(legacyPlan.skippedColumns.map(item => item.table + '.' + item.column).sort(), ['finance_obligations.expense_payment_mode','finance_obligations.income_payment_mode','finance_obligations.stopped_from_month']);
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
    const engine = runtimeProposalEngine(parityDb, owner, { MCP_PROPOSALS_ENABLED: 'true', MCP_APPROVAL_ORIGIN: 'https://approval.example.test', MCP_APPROVAL_CREDENTIALS: '[]' });
    await assert.rejects(() => engine.prepare([{ actionId: 'task', kind: 'task.create', input: { title: 'Synthetic blocked over quota' } }]), { code: 'snapshot_limit' });
    assert.equal(canonicalize(await business(parityDb)), canonicalize(beforeBusiness));
    assert.equal((await engine.health()).businessWritesEnabled, false);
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
    console.log(JSON.stringify({ status: 'passed', localOnly: true, synthetic: true, nativeWranglerExport: true, ledgerRestored: true, sitesLegacyMigrations: 3, githubMigrationsAliased: 9, migrationsBefore: 11, migrationsAfter: 20, onlyPendingApplied: 9, failedMigrationRolledBack: true, upgradeIncludesFailureRehearsal: true, repeatApplyNoChange: true, businessPreserved: true, viewsPreserved: true, historicalTransactions: 2100, historicalAudits: 5000, tables: finalUserTables.length, triggers: 54, indexVerified: true, domainParityColumnsVerified: true, authorizationTablesVerified: true, over2000FailsClosed: true, backupBytes: backupBytes.length, backupSha256: hash(backupBytes), backupMs, restoreMs, upgradeMs, d1IntegrityPragmaAvailable, exportedSqliteIntegrityVerified: true, sitesLedgerVerified: false, sitesUpgradeVerified: false, sitesMigrationPlanSynthetic: true }));
}
finally {
    await live?.dispose();
    const target = resolve(scratch);
    assert.ok(target.startsWith(resolve(tmpdir()) + sep) && target.includes('veo-phase2-upgrade-'));
    rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
