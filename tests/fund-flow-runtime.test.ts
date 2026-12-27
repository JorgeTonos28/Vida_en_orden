import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from "wrangler";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { syntheticQaAuthorizer } from "./helpers/qa-authorization.ts";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2StateFor } from "../lib/domain/v2-service.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { readFundFlowAccounting } from "../lib/domain/fund-flow-read.ts";
import { calculateBudgetOtherIndicators } from "../lib/finance-economic-movements.ts";
import { calculateFinanceAvailabilityAtDate } from "../lib/finance-availability.ts";
import { calculateProjectionScenario } from "../lib/finance-projection.ts";
import type { FinanceState } from "../lib/app-types.ts";

test("fondos D1/workerd: propuesta R3, parcial, duplicados, auditoría y reintento", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-funds-"));
  let proxy: PlatformProxy<{ DB: D1Database }> | undefined;
  try {
    const config = join(root, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "veo-funds-test", compatibility_date: "2026-05-15",
      compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic", database_id: "00000000-0000-4000-8000-000000000000" }] }));
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const db = proxy.env.DB;
    for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(f => /^\d{4}.*\.sql$/.test(f)).sort()) {
      await db.batch(unstable_splitSqlQuery(readFileSync(new URL("../drizzle/" + file, import.meta.url), "utf8")).map(sql => db.prepare(sql)));
    }
    await db.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic')").bind(MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest).run();
    const owner = "synthetic-owner", stamp = "2026-12-01T12:00:00.000Z";
    await db.batch([
      db.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").bind("space", owner, "Synthetic", stamp, stamp),
      db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES(?,?,?,'bank','DOP',100000,'2026-01-01',0,?,?)").bind("account", owner, "Synthetic", stamp, stamp),
      db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").bind("assignment", owner, "space", "account", stamp),
      ...[["origin","income",10000,"2026-12-01"],["partial","expense",4000,"2026-12-02"],["over","expense",7000,"2026-12-03"]].map(([id,type,amount,date]) =>
        db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,description,created_at,updated_at) VALUES(?,?,?,'account',?,?,'synthetic',?,?)").bind(id,owner,type,amount,date,stamp,stamp)),
    ]);
    const actor = { userId: owner, email: "owner@example.test", fullName: null };
    const engine = new ProposalEngine(db, { actor, registry: actionRegistry, executionEnabled: true,
      authorizeExecution: syntheticQaAuthorizer(db, actor, actionRegistry),
      verifier: { channel: "isolated-test", async verify(proof, challenge) {
        if (proof !== challenge) throw Error("Test denied");
        return { credentialId: "synthetic-key" };
      } } });
    const input = { kind: "third_party", spaceId: "space", currency: "DOP",
      movements: [{ transactionId: "origin", role: "origin" }, { transactionId: "partial", role: "settlement" }] };
    const prepare = (value: Record<string, unknown>) => engine.prepare([{ actionId: "fund", kind: "finance.fund_flow.reconcile", input: value }]);
    await assert.rejects(prepare({ ...input, movements: [...input.movements, { transactionId: "over", role: "settlement" }] }));
    await assert.rejects(prepare({ ...input, movements: [input.movements[0], input.movements[0]] }));
    const plan = await prepare(input);
    assert.equal(plan.payload.risk, "R3");
    assert.equal(plan.payload.financialImpact?.after.committedMinor, (plan.payload.financialImpact?.before.committedMinor || 0) + 6000);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM finance_fund_flows").first<{n:number}>())?.n, 0);
    const challenge = await engine.requestApproval(plan.proposalId);
    await engine.approve(plan.proposalId, challenge.challenge, challenge.challenge);
    const receipt = await engine.commit(plan.proposalId, plan.revision, plan.digest, "fund-test");
    assert.deepEqual(await engine.commit(plan.proposalId, plan.revision, plan.digest, "fund-test"), receipt);
    const read = (date: string) => readFundFlowAccounting(async (sql, ...args) => (await db.prepare(sql).bind(...args).all<Record<string, unknown>>()).results, owner, "space", date);
    assert.equal((await read("2026-12-01"))?.thirdPartyOutstandingMinor, 10000);
    assert.equal((await read("2026-12-02"))?.thirdPartyOutstandingMinor, 6000);
    const clock = () => new Date("2026-12-02T15:00:00.000Z");
    const state = await runWithDomainDatabase(db, () => v2StateFor(owner), clock);
    const service = createMcpReadService(db, actor, clock);
    const budget = await service.getBudget({ month: "2026-12", finance_space_id: "space" }) as { summary: Record<string, number>; fundFlowAccounting: { thirdPartyOutstandingMinor: number } };
    assert.equal(state.finance.summary.liquidMinor, 106000);
    assert.equal(state.finance.summary.committedMinor, 6000);
    assert.equal(state.finance.summary.uncommittedMinor, 100000);
    assert.equal(budget.summary.liquidMinor, state.finance.summary.liquidMinor);
    assert.equal(budget.summary.committedMinor, state.finance.summary.committedMinor);
    assert.equal(budget.summary.uncommittedMinor, state.finance.summary.uncommittedMinor);
    assert.equal(budget.summary.expenseActualMinor, 0);
    assert.equal(budget.fundFlowAccounting.thirdPartyOutstandingMinor, 6000);
    const report = await service.getFinanceReport({ group_by: "day", finance_space_id: "space" }) as { economicSummary: { incomeMinor: number; expenseMinor: number } };
    assert.equal(report.economicSummary.incomeMinor, 0);
    assert.equal(report.economicSummary.expenseMinor, 7000);
    const grouped = await service.getFinanceReport({ group_by: "category", finance_space_id: "space" }) as { economicSummary: { incomeMinor: number; expenseMinor: number } };
    assert.equal(grouped.economicSummary.incomeMinor, 0);
    assert.equal(grouped.economicSummary.expenseMinor, 7000);
    await assert.rejects(prepare(input));
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id=? AND entity_type='fund_flow'").bind(owner).first<{n:number}>())?.n, 1);
    assert.equal((await db.prepare("SELECT SUM(amount_minor) n FROM finance_transactions WHERE owner_id=?").bind(owner).first<{n:number}>())?.n, 21000);

    const commitAction = async (kind: string, data: Record<string, unknown>, key: string) => {
      const proposal = await engine.prepare([{ actionId: "action", kind, input: data }]);
      const approval = await engine.requestApproval(proposal.proposalId);
      await engine.approve(proposal.proposalId, approval.challenge, approval.challenge);
      return engine.commit(proposal.proposalId, proposal.revision, proposal.digest, key);
    };
    await assert.rejects(engine.prepare([{ actionId: "void", kind: "finance.transaction.void", input: { id: "origin", reason: "Synthetic" } }]));
    await commitAction("finance.transaction.void", { id: "over", reason: "Synthetic reversal" }, "void-over");
    // Align the isolated fixture's historical cutoff after the real-time guarded commit.
    await db.prepare("UPDATE finance_transactions SET voided_at=?,updated_at=? WHERE id='over' AND owner_id=?")
      .bind("2026-12-05T12:00:00.000Z", "2026-12-05T12:00:00.000Z", owner).run();
    await db.batch([
      db.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,'expense',?,?)").bind("fees", owner, "Synthetic fees", stamp, stamp),
      ...[
        ["partial2", "expense", 2500, "2026-12-03", 10],
        ["final", "expense", 3500, "2026-12-04", 25],
        ["own-out", "expense", 2000, "2026-12-02", 50],
        ["own-back", "income", 2000, "2026-12-05", 0],
      ].map(([id, type, amount, date, fee]) => db.prepare(
        "INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,fee_minor,fee_category_id,description,created_at,updated_at) VALUES(?,?,?,'account',?,?,?,?,'synthetic',?,?)",
      ).bind(id, owner, type, amount, date, fee, Number(fee) ? "fees" : null, stamp, stamp)),
    ]);
    const flow = await db.prepare("SELECT id,updated_at FROM finance_fund_flows WHERE owner_id=?").bind(owner).first<{ id: string; updated_at: string }>();
    assert.ok(flow);
    await commitAction("finance.fund_flow.reconcile", { ...input, id: flow.id, expectedUpdatedAt: flow.updated_at,
      movements: [...input.movements, { transactionId: "partial2", role: "settlement" }, { transactionId: "final", role: "settlement" }] }, "close-third");
    await commitAction("finance.fund_flow.reconcile", { kind: "own_transit", spaceId: "space", currency: "DOP",
      movements: [{ transactionId: "own-out", role: "origin" }, { transactionId: "own-back", role: "settlement" }] }, "own-flow");
    assert.equal((await read("2026-12-03"))?.thirdPartyOutstandingMinor, 3500);
    assert.equal((await read("2026-12-03"))?.ownTransitMinor, 2000);
    assert.equal((await read("2026-12-05"))?.thirdPartyOutstandingMinor, 0);
    assert.equal((await read("2026-12-05"))?.ownTransitMinor, 0);
    const finalClock = () => new Date("2026-12-05T15:00:00.000Z");
    const finalState = await runWithDomainDatabase(db, () => v2StateFor(owner), finalClock);
    const finalService = createMcpReadService(db, actor, finalClock);
    const finalBudget = await finalService.getBudget({ month: "2026-12", finance_space_id: "space" }) as { summary: Record<string, number> };
    assert.equal(finalState.finance.summary.liquidMinor, 99915);
    assert.equal(finalState.finance.summary.uncommittedMinor, 99915);
    assert.equal(finalBudget.summary.liquidMinor, finalState.finance.summary.liquidMinor);
    assert.equal(finalBudget.summary.committedMinor, finalState.finance.summary.committedMinor);
    assert.equal(finalBudget.summary.expenseActualMinor, 85);
    assert.equal(finalBudget.summary.otherExpenseMinor, 85);
    assert.equal(finalBudget.summary.otherIncomeMinor, 0);
    const linked = new Set(finalState.finance.fundFlowAccounting?.links.map(link => link.transactionId));
    const indicators = calculateBudgetOtherIndicators({ rows: finalState.finance.budgets.filter(row => row.month === "2026-12"),
      movements: finalState.finance.transactions, linked, forecastOccurrenceIds: new Set(), month: "2026-12", throughDate: "2026-12-05" });
    assert.equal(indicators.otherExpenseMinor, finalBudget.summary.otherExpenseMinor);
    assert.equal(indicators.otherIncomeMinor, finalBudget.summary.otherIncomeMinor);
    // v2StateFor maps persisted rows to the FinanceState contract.
    const finance = finalState.finance as unknown as FinanceState;
    const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", true, "2026-12-05");
    assert.equal(snapshot.flowMinor, -85);
    assert.equal(snapshot.confirmedIncomeMinor, 0);
    assert.equal(snapshot.cashflowOwnProjectedMinor, 99915);
    assert.equal(calculateProjectionScenario(finance, "2026-12-05", true).projectedOwnBalanceMinor, 99915);
    const day = await finalService.getFinancialDayProjection({ date: "2026-12-05", finance_space_id: "space" }) as {
      metrics: { availableWithoutCommitmentsMinor: number; realizedMonthFlowThroughDateMinor: number };
      cashflow: { projectedOwnBalanceMinor: number }; commitments: { thirdPartyOutstandingMinor: number };
    };
    assert.equal(day.metrics.availableWithoutCommitmentsMinor, 99915);
    assert.equal(day.metrics.realizedMonthFlowThroughDateMinor, -85);
    assert.equal(day.cashflow.projectedOwnBalanceMinor, 99915);
    assert.equal(day.commitments.thirdPartyOutstandingMinor, 0);
    const finalReport = await finalService.getFinanceReport({ group_by: "category", finance_space_id: "space" }) as { economicSummary: { incomeMinor: number; expenseMinor: number } };
    assert.deepEqual(finalReport.economicSummary, { incomeMinor: 0, expenseMinor: 85 });
    // The destination can see an incoming transfer, but only the source bears its fee.
    await db.batch([
      db.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES('other-space',?,?,1,?,?)").bind(owner, "Other", stamp, stamp),
      db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES('other-account',?,?,'bank','DOP',5000,'2026-01-01',0,?,?)").bind(owner, "Other", stamp, stamp),
      db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES('other-assignment',?,'other-space','other-account',?)").bind(owner, stamp),
      db.prepare("INSERT INTO finance_space_preferences(owner_id,selected_space_id,updated_at) VALUES(?,'space',?)").bind(owner, stamp),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,destination_account_id,amount_minor,occurred_on,fee_minor,fee_category_id,description,created_at,updated_at) VALUES('incoming',?,'transfer','other-account','account',1000,'2026-12-05',11,'fees','synthetic',?,?)").bind(owner, stamp, stamp),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,fee_minor,category_id,description,created_at,updated_at) VALUES('unassigned-fee',?,'expense','account',100,'2026-12-05',7,'fees','synthetic',?,?)").bind(owner, stamp, stamp),
    ]);
    const scopedState = await runWithDomainDatabase(db, () => v2StateFor(owner), finalClock);
    const scopedBudget = await finalService.getBudget({ month: "2026-12", finance_space_id: "space" }) as { summary: Record<string, number> };
    const scopedIndicators = calculateBudgetOtherIndicators({ rows: scopedState.finance.budgets.filter(row => row.month === "2026-12"),
      movements: scopedState.finance.transactions, linked, forecastOccurrenceIds: new Set(), month: "2026-12", throughDate: "2026-12-05",
      accountIds: new Set(scopedState.finance.accounts.map(account => account.id)) });
    assert.equal(scopedBudget.summary.otherExpenseMinor, 192);
    assert.equal(scopedIndicators.otherExpenseMinor, 192);
    const scopedReport = await finalService.getFinanceReport({ group_by: "category", finance_space_id: "space" }) as {
      economicSummary: { expenseMinor: number }; items: Array<{ key: string; economicExpenseMinor: number }> };
    assert.equal(scopedReport.economicSummary.expenseMinor, 192);
    assert.equal(scopedReport.items.find(item => item.key === "Sin categoría")?.economicExpenseMinor, 7);
    await db.batch([
      ...[["credit", "credit", "DOP"], ["usd", "bank", "USD"]].flatMap(([id, type, currency]) => [
        db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES(?,?,?,?,?,0,'2026-01-01',0,?,?)").bind(id, owner, id, type, currency, stamp, stamp),
        db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,'space',?,?)").bind(`assignment-${id}`, owner, id, stamp),
      ]),
      ...[["credit-tx", "credit", "standard", "confirmed"], ["usd-tx", "usd", "standard", "confirmed"],
        ["recharge-tx", "account", "recharge", "confirmed"], ["void-tx", "account", "standard", "voided"]].map(([id, account, method, status]) =>
        db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,payment_method,status,description,created_at,updated_at) VALUES(?,?,'expense',?,100,'2026-12-01',?,?,'synthetic',?,?)")
          .bind(id, owner, account, method, status, stamp, stamp)),
    ]);
    for (const id of ["credit-tx", "usd-tx", "recharge-tx", "void-tx"]) {
      await assert.rejects(prepare({ kind: "own_transit", spaceId: "space", currency: "DOP", movements: [{ transactionId: id, role: "origin" }] }));
    }
    const ownFlow = await db.prepare("SELECT id,updated_at FROM finance_fund_flows WHERE owner_id=? AND kind='own_transit'")
      .bind(owner).first<{ id: string; updated_at: string }>();
    assert.ok(ownFlow);
    await commitAction("finance.fund_flow.reconcile", { id: ownFlow.id, expectedUpdatedAt: ownFlow.updated_at,
      kind: "own_transit", spaceId: "space", currency: "DOP", movements: [] }, "unlink-own");
    await commitAction("finance.transaction.void", { id: "own-out", reason: "Synthetic after unlink" }, "void-own");
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM finance_fund_flow_links WHERE owner_id=? AND transaction_id IN ('own-out','own-back')")
      .bind(owner).first<{ n: number }>())?.n, 0);
    assert.equal((await db.prepare("SELECT status FROM finance_transactions WHERE owner_id=? AND id='own-out'")
      .bind(owner).first<{ status: string }>())?.status, "voided");
  } finally {
    await proxy?.dispose();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
