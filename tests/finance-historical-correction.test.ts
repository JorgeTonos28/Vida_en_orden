import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from "wrangler";
import { eligibleHistoricalFundPayments, fundFlowAccounting, type FundHistory, type FundLedgerTransaction } from "../lib/finance-funds-in-transit.ts";
import { economicRecordSpace, scopeFinanceState, transactionEconomicSpace } from "../lib/finance-space-attribution.ts";
import { calculateProjectionScenario } from "../lib/finance-projection.ts";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { syntheticQaAuthorizer } from "./helpers/qa-authorization.ts";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2StateFor } from "../lib/domain/v2-service.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import type { FinanceState } from "../lib/app-types.ts";

const history: FundHistory = {
  obligations: [{ id: "o", kind: "expense", frequency: "once", active: false, reservedMinor: 0, spaceId: "a" }],
  occurrences: [{ id: "c", obligationId: "o", status: "paid", expectedMinor: 10000, paidMinor: 10000, transactionId: "payment" }],
};
const ledger: FundLedgerTransaction[] = [
  { id: "origin", type: "income", status: "confirmed", amountMinor: 10000, occurredOn: "2026-12-01", currency: "DOP", spaceId: "a" },
  { id: "payment", type: "expense", status: "confirmed", amountMinor: 10000, occurredOn: "2026-12-02", currency: "DOP", spaceId: "a", obligationOccurrenceId: "c", feeMinor: 200 },
];
const flow = { id: "f", kind: "third_party" as const, currency: "DOP", spaceId: "a" };
const links = [{ id: "l1", flowId: "f", transactionId: "origin", role: "origin" as const },
  { id: "l2", flowId: "f", transactionId: "payment", role: "settlement" as const }];

test("only exact closed one-off payments can be reconciled, without changing the ledger", () => {
  const original = structuredClone(ledger);
  assert.equal(eligibleHistoricalFundPayments(history, ledger).get("payment"), "c");
  const result = fundFlowAccounting([flow], links, ledger, "2026-12-03", history);
  assert.deepEqual(result.historicalOccurrenceIds, ["c"]);
  assert.equal(result.thirdPartyOutstandingMinor, 0);
  assert.deepEqual(fundFlowAccounting([flow], links, ledger, "2026-12-01", history).historicalOccurrenceIds, []);
  assert.deepEqual(ledger, original);
  const invalid: FundHistory[] = [
    { ...history, obligations: [{ ...history.obligations[0], frequency: "monthly" }] },
    { ...history, obligations: [{ ...history.obligations[0], active: true }] },
    { ...history, obligations: [{ ...history.obligations[0], reservedMinor: 1 }] },
    { ...history, obligations: [{ ...history.obligations[0], spaceId: "b" }] },
    { ...history, occurrences: [{ ...history.occurrences[0], status: "partial" }] },
    { ...history, occurrences: [{ ...history.occurrences[0], paidMinor: 9000 }] },
    { ...history, occurrences: [{ ...history.occurrences[0], transactionId: "other" }] },
    { ...history, occurrences: [...history.occurrences, { ...history.occurrences[0], id: "c2" }] },
  ];
  for (const item of invalid) assert.throws(() => fundFlowAccounting([flow], links, ledger, "2026-12-03", item));
  for (const payment of [
    { ...ledger[1], amountMinor: 9999 }, { ...ledger[1], taskId: "task" },
    { ...ledger[1], projectId: "project" }, { ...ledger[1], goalId: "goal" },
    { ...ledger[1], distributions: [1] }, { ...ledger[1], paymentMethod: "recharge" },
    { ...ledger[1], accountType: "credit" }, { ...ledger[1], rechargeTaxMinor: 1 },
  ]) assert.throws(() => fundFlowAccounting([flow], links, [ledger[0], payment], "2026-12-03", history));
  assert.throws(() => fundFlowAccounting([flow], links, [...ledger, { ...ledger[1], id: "duplicate" }], "2026-12-03", history));
  assert.throws(() => fundFlowAccounting([flow], links, ledger, "2026-12-03"));
  assert.equal(fundFlowAccounting([flow], [], ledger, "2026-12-03", history).historicalOccurrenceIds.length, 0);
});

test("explicit ownership precedes account and unassigned records stay unassigned", () => {
  const accounts = new Map([["bank-b", "b"]]);
  assert.equal(economicRecordSpace("a", "bank-b", accounts), "a");
  assert.equal(economicRecordSpace(null, "bank-b", accounts), "b");
  assert.equal(economicRecordSpace(null, null, accounts), null);
  assert.equal(economicRecordSpace("inactive", "bank-b", accounts, new Set(["a"])), "b");
  assert.equal(transactionEconomicSpace({ accountId: "bank-b", obligationOccurrenceId: "unassigned" }, accounts, new Map([["unassigned", null]])), null);
});

test("historical R3 and cross-space projections agree in isolated D1/workerd", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-corrective-"));
  let proxy: PlatformProxy<{ DB: D1Database }> | undefined;
  try {
    const config = join(root, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "veo-corrective-test", compatibility_date: "2026-05-15",
      compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic", database_id: "00000000-0000-4000-8000-000000000000" }] }));
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const db = proxy.env.DB;
    for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(f => /^\d{4}.*\.sql$/.test(f)).sort()) {
      await db.batch(unstable_splitSqlQuery(readFileSync(new URL("../drizzle/" + file, import.meta.url), "utf8")).map(sql => db.prepare(sql)));
    }
    await db.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic')").bind(MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest).run();
    const owner = "owner", stamp = "2026-12-01T12:00:00.000Z";
    await db.batch([
      ...["a","b"].map(id => db.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").bind(id,owner,id,stamp,stamp)),
      ...["a","b"].map(id => db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES(?,?,?,'bank','DOP',1000000,'2026-01-01',0,?,?)").bind("bank-"+id,owner,id,stamp,stamp)),
      ...["a","b"].map(id => db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").bind("assign-"+id,owner,id,"bank-"+id,stamp)),
      db.prepare("INSERT INTO finance_space_preferences(owner_id,default_space_id,selected_space_id,updated_at) VALUES(?,?,?,?)").bind(owner,"a","a",stamp),
      db.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,'expense',?,?)").bind("cat",owner,"Synthetic",stamp,stamp),
      ...[
        ["closed","expense",10000,0,"bank-a","a",0,"once","2026-12-02"],
        ["future-income","income",800000,0,"bank-b","a",1,"once","2027-01-10"],
        ["future-income-paid","income",200000,0,"bank-b","a",0,"once","2027-01-15"],
        ["future-expense","expense",317900,0,"bank-b","a",1,"once","2027-01-12"],
        ["overdue","expense",1467800,0,"bank-a","a",1,"once","2026-12-03"],
      ].map(([id,kind,amount,reserve,account,space,active,freq,due]) => db.prepare("INSERT INTO finance_obligations(id,owner_id,title,kind,expected_amount_minor,reserved_minor,account_id,space_id,frequency,next_due_date,active,category_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'cat',?,?)").bind(id,owner,id,kind,amount,reserve,account,space,freq,due,active,stamp,stamp)),
      ...[
        ["closed-occ","closed","2026-12-02",10000,10000,"paid","payment"],
        ["income-occ","future-income","2027-01-10",800000,0,"pending",null],
        ["income-paid-occ","future-income-paid","2027-01-15",200000,200000,"paid","future-income-tx"],
        ["expense-occ","future-expense","2027-01-12",317900,317900,"paid","future-paid"],
        ["overdue-occ","overdue","2026-12-03",1467800,0,"pending",null],
      ].map(([id,ob,due,expected,paid,status,tx]) => db.prepare("INSERT INTO finance_obligation_occurrences(id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,owner,ob,due,expected,paid,status,tx,stamp,stamp)),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,description,created_at,updated_at) VALUES('origin',?,'income','bank-a',10000,'2026-12-01','synthetic',?,?)").bind(owner,stamp,stamp),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,fee_minor,fee_category_id,obligation_occurrence_id,description,created_at,updated_at) VALUES('payment',?,'expense','bank-a',10000,'2026-12-02',200,'cat','closed-occ','synthetic',?,?)").bind(owner,stamp,stamp),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,obligation_occurrence_id,description,created_at,updated_at) VALUES('future-paid',?,'expense','bank-b',317900,'2027-01-12','expense-occ','synthetic',?,?)").bind(owner,stamp,stamp),
      db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,obligation_occurrence_id,description,created_at,updated_at) VALUES('future-income-tx',?,'income','bank-b',200000,'2027-01-15','income-paid-occ','synthetic',?,?)").bind(owner,stamp,stamp),
    ]);
    const actor = { userId: owner, email: "owner@example.test", fullName: null };
    const clock = () => new Date("2026-12-10T15:00:00.000Z");
    const api = createMcpReadService(db, actor, clock);
    const engine = new ProposalEngine(db, { actor, registry: actionRegistry, executionEnabled: true,
      authorizeExecution: syntheticQaAuthorizer(db, actor, actionRegistry),
      verifier: { channel: "isolated-test", async verify(proof, challenge) {
        if (proof !== challenge) throw Error("Test denied");
        return { credentialId: "synthetic-key" };
      } } });
    const commit = async (input: Record<string, unknown>, key: string) => {
      const plan = await engine.prepare([{ actionId: "fund", kind: "finance.fund_flow.reconcile", input }]);
      assert.equal(plan.payload.risk, "R3");
      const challenge = await engine.requestApproval(plan.proposalId);
      await engine.approve(plan.proposalId, challenge.challenge, challenge.challenge);
      return engine.commit(plan.proposalId, plan.revision, plan.digest, key);
    };
    const input = { kind: "third_party", spaceId: "a", currency: "DOP", movements: [
      { transactionId: "origin", role: "origin" }, { transactionId: "payment", role: "settlement" }] };
    const before = await db.prepare("SELECT * FROM finance_transactions ORDER BY id").all();
    await commit(input, "link");
    assert.deepEqual((await db.prepare("SELECT * FROM finance_transactions ORDER BY id").all()).results, before.results);
    const status = await db.prepare("SELECT status,paid_minor FROM finance_obligation_occurrences WHERE id='closed-occ'").first();
    assert.deepEqual(status, { status: "paid", paid_minor: 10000 });
    const report = await api.getFinanceReport({ group_by: "day", finance_space_id: "a", date_to: "2026-12-31" }) as { economicSummary: { incomeMinor: number; expenseMinor: number } };
    assert.deepEqual(report.economicSummary, { incomeMinor: 0, expenseMinor: 200 });
    const row = await db.prepare("SELECT id,updated_at FROM finance_fund_flows WHERE owner_id=?").bind(owner).first<{ id: string; updated_at: string }>();
    assert.ok(row);
    await commit({ ...input, id: row.id, expectedUpdatedAt: row.updated_at, movements: [] }, "unlink");
    const restored = await api.getFinanceReport({ group_by: "category", finance_space_id: "a", date_to: "2026-12-31" }) as { economicSummary: { incomeMinor: number; expenseMinor: number } };
    assert.deepEqual(restored.economicSummary, { incomeMinor: 10000, expenseMinor: 10200 });
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM audit_log WHERE entity_type='fund_flow'").first<{n:number}>())?.n, 2);

    const state = await runWithDomainDatabase(db, () => v2StateFor(owner), clock);
    const complete = await runWithDomainDatabase(db, () => v2StateFor(owner, { includeAllFinanceSpacesForBackup: true }), clock);
    // The SQL reader's inferred return type widens string literals at the boundary.
    const finance = complete.finance as unknown as FinanceState;
    const scopedA = scopeFinanceState(finance, "a");
    const projectionA = calculateProjectionScenario(scopedA, "2026-12-10", true);
    assert.ok(!projectionA.cashflow.some(point => point.date === "2027-01-12"));
    const projectionB = calculateProjectionScenario(scopeFinanceState(finance, "b"), "2026-12-10", true);
    assert.equal(projectionB.cashflow.find(point => point.date === "2027-01-12")?.changeMinor, -317900);
    assert.equal(projectionB.cashflow.find(point => point.date === "2027-01-15")?.changeMinor, 200000);
    assert.ok(!projectionA.cashflow.some(point => point.date === "2027-01-15"));
    for (const space of ["a","b",null]) {
      const budget = await api.getBudget({ month: "2027-01", ...(space ? { finance_space_id: space } : {}) }) as { summary: Record<string, number> };
      const day = await api.getFinancialDayProjection({ date: "2027-01-31", ...(space ? { finance_space_id: space } : {}) }) as { status: string; reason?: string; metrics: Record<string, number> };
      assert.equal(day.status, "available", `${space}: ${day.reason}`);
      assert.equal(budget.summary.incomeExpectedMinor, space === "b" ? 0 : 1000000);
      assert.equal(day.metrics.committedMinor, budget.summary.committedMinor);
    }
    const reportA = await api.getFinanceReport({ group_by: "category", finance_space_id: "a" }) as { economicSummary: { expenseMinor: number } };
    const reportB = await api.getFinanceReport({ group_by: "day", finance_space_id: "b" }) as { economicSummary: { expenseMinor: number } };
    assert.equal(reportA.economicSummary.expenseMinor, 10200 + 317900);
    assert.equal(reportB.economicSummary.expenseMinor, 0);
    const uiBudget = state.finance.budgets.find(b => b.month === "2027-01");
    const apiBudget = await api.getBudget({ month: "2027-01", finance_space_id: "a" }) as { summary: Record<string, number> };
    assert.ok(uiBudget);
    assert.equal(uiBudget!.manualAssignedMinor, 0);
    assert.equal(state.finance.summary.committedMinor, (await api.getBudget({ month: "2026-12", finance_space_id: "a" }) as { summary: Record<string, number> }).summary.committedMinor);
    assert.ok(apiBudget.summary.committedMinor >= 1467800);
    await db.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,space_id,created_at,updated_at) VALUES('temp',?,'2026-12','cat',518700,'synthetic','additional','a',?,?)").bind(owner,stamp,stamp).run();
    const deletion = await engine.prepare([{ actionId: "delete", kind: "finance.budget.delete", input: { id: "temp" } }]);
    const approval = await engine.requestApproval(deletion.proposalId);
    await engine.approve(deletion.proposalId, approval.challenge, approval.challenge);
    await engine.commit(deletion.proposalId, deletion.revision, deletion.digest, "delete-temp");
    const deletionAudit = await db.prepare("SELECT metadata FROM audit_log WHERE entity_type='budget' AND entity_id='temp' AND action='deleted'").first<{metadata:string}>();
    assert.equal(JSON.parse(deletionAudit!.metadata).assignedMinor, 518700);
  } finally {
    if (proxy) await proxy.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});
