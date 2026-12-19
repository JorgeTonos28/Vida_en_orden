import assert from "node:assert/strict";
import test from "node:test";
import { calculateRateMinor, decimalToMinor, percentToBasisPoints } from "../lib/finance-math.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { inspectMcpSchema, installMcpSchema } from "../lib/mcp/schema/installer.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { domainFixture, planAction as action } from "./helpers/domain.ts";
import { testDatabase } from "./helpers/d1.ts";

const actor = { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" };
const date = "2026-11-24";

test("recarga usa centavos enteros, porcentaje en puntos básicos y redondeo half-up explícito", () => {
  assert.equal(decimalToMinor("1000.00"), 100_000);
  assert.equal(percentToBasisPoints("0.20"), 20);
  assert.equal(percentToBasisPoints("0.25"), 25);
  assert.equal(calculateRateMinor(100_000, 20), 200);
  assert.equal(calculateRateMinor(100_000, 25), 250);
  assert.equal(calculateRateMinor(100_000, 0), 0);
  assert.equal(calculateRateMinor(1, 5_000), 1, "medio centavo se redondea hacia arriba");
  assert.equal(calculateRateMinor(1, 4_999), 0, "menos de medio centavo se redondea hacia abajo");
  assert.equal(decimalToMinor("1.005"), 0, "no acepta precisión subcentavo");
});

async function setup(f: ReturnType<typeof domainFixture>) {
  const result = await f.run([
    action("space", "finance.space.create", { name: "Synthetic recharge space" }),
    action("account", "finance.account.create", { name: "Synthetic recharge bank", type: "bank", bankName: "Synthetic Bank", openingBalanceMinor: 500_000, openingBalanceDate: "2026-11-01", spaceId: { $ref: "space" } }),
    action("category", "finance.category.create", { name: "Synthetic telecom", kind: "expense" }),
    action("budget", "finance.budget.set", { month: "2026-11", categoryId: { $ref: "category" }, assignedMinor: 400_000, spaceId: { $ref: "space" } }),
  ]);
  return { spaceId: result.receipt.results[0].entityId!, accountId: result.receipt.results[1].entityId!, categoryId: result.receipt.results[2].entityId! };
}

test("recarga registra principal, tasa histórica y componentes en un solo gasto conciliable", async () => {
  const f = domainFixture();
  try {
    const { accountId, categoryId } = await setup(f);
    const linked = await f.run([
      action("project", "project.create", { name: "Synthetic telecom project" }),
      action("task", "task.create", { title: "Synthetic recharge task", projectId: { $ref: "project" } }),
    ]);
    const projectId = linked.receipt.results[0].entityId!;
    const taskId = linked.receipt.results[1].entityId!;
    const configBefore = f.sqlite.prepare("SELECT recharge_tax_rate_bps FROM finance_settings WHERE owner_id=?").get(actor.userId);
    assert.equal(configBefore?.recharge_tax_rate_bps, 20, "instalaciones existentes parten de la tasa operativa de 0.20 %");
    const created = await f.run([action("recharge", "finance.transaction.create", {
      type: "expense", accountId, amountMinor: 100_000, occurredOn: date, categoryId, paymentMethod: "recharge",
      description: "Synthetic phone recharge", taskId, projectId,
    })]);
    const transactionId = created.receipt.results[0].entityId!;
    const row = f.sqlite.prepare("SELECT type,payment_method,amount_minor,recharge_tax_minor,fee_minor,destination_account_id,category_id FROM finance_transactions WHERE id=?").get(transactionId)!;
    assert.equal(row.type, "expense");
    assert.equal(row.payment_method, "recharge");
    assert.equal(row.amount_minor, 100_000);
    assert.equal(row.recharge_tax_minor, 200);
    assert.equal(row.fee_minor, 0);
    assert.equal(row.destination_account_id, null);
    assert.equal(row.category_id, categoryId);
    assert.deepEqual(created.plan.payload.financialImpact?.accounts.map((item) => [item.beforeMinor, item.afterMinor]), [[500_000, 399_800]]);

    const reads = createMcpReadService(f.database, actor, () => new Date("2026-12-02T12:00:00.000Z"));
    const account = await reads.getAccount({ account_id: accountId, as_of: date }) as { account: { balanceMinor: number } };
    assert.equal(account.account.balanceMinor, 399_800, "el débito bancario total es principal + impuesto, una sola vez");
    const item = await reads.getTransaction({ transaction_id: transactionId }) as { transaction: { amountMinor: number; rechargeTaxMinor: number; feeMinor: number; totalDebitMinor: number; paymentMethod: string; destinationAccountId: string | null } };
    assert.deepEqual([item.transaction.amountMinor, item.transaction.rechargeTaxMinor, item.transaction.feeMinor, item.transaction.totalDebitMinor], [100_000, 200, 0, 100_200]);
    assert.equal(item.transaction.paymentMethod, "recharge");
    assert.equal(item.transaction.destinationAccountId, null);
    const budget = await reads.getBudget({ month: "2026-11", limit: 20 }) as { summary: { expenseActualMinor: number }; items: Array<{ categoryId: string; spentMinor: number }> };
    assert.equal(budget.summary.expenseActualMinor, 100_200, "principal e impuesto consumen presupuesto juntos una sola vez");
    assert.equal(budget.items.find((entry) => entry.categoryId === categoryId)?.spentMinor, 100_200);
    const report = await reads.getFinanceReport({ group_by: "type", date_from: "2026-11-01", date_to: "2026-11-30" }) as { summary: { grossMinor: number; rechargeTaxMinor: number; feesMinor: number; netCashImpactMinor: number }; items: Array<{ key: string; grossMinor: number; rechargeTaxMinor: number }> };
    assert.deepEqual([report.summary.grossMinor, report.summary.rechargeTaxMinor, report.summary.feesMinor, report.summary.netCashImpactMinor], [100_000, 200, 0, -100_200]);
    assert.equal(report.items.find((entry) => entry.key === "expense")?.rechargeTaxMinor, 200);
    const task = await reads.getTask({ task_id: taskId }) as { ownerFinancialSummary: { spentMinor: number } };
    const project = await reads.getProject({ project_id: projectId }) as { project: { spentMinor: number } };
    assert.equal(task.ownerFinancialSummary.spentMinor, 100_200);
    assert.equal(project.project.spentMinor, 100_200, "task and project spend include tax exactly once");
    const audit = JSON.parse(String(f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_id=? AND action='created'").get(transactionId)?.metadata));
    assert.equal(audit.totalDebitMinor, 100_200);
    assert.equal(audit.rechargeTaxMinor, 200);
  } finally { f.close(); }
});

test("tasa cero y 0.25 %, corrección manual, preservación histórica, comisión, edición y anulación", async () => {
  const f = domainFixture();
  try {
    const { accountId, categoryId } = await setup(f);
    const updateRate = async (rechargeTaxRateBps: number) => f.run([action("settings", "finance.settings.update", {
      timezone: "America/Santo_Domingo", safetyBufferMinor: 0, transferSameBankRateBps: 20,
      transferAchRateBps: 20, transferLbtrSurchargeMinor: 0, transferBankFees: {}, rechargeTaxRateBps,
    })]);
    await updateRate(0);
    const zero = await f.run([action("zero", "finance.transaction.create", { type: "expense", accountId, amountMinor: 10_000, occurredOn: date, categoryId, paymentMethod: "recharge", description: "Synthetic zero-rate recharge" })]);
    const zeroId = zero.receipt.results[0].entityId!;
    assert.equal(f.sqlite.prepare("SELECT recharge_tax_minor FROM finance_transactions WHERE id=?").get(zeroId)?.recharge_tax_minor, 0);

    await updateRate(25);
    const standard = await f.run([action("standard", "finance.transaction.create", { type: "expense", accountId, amountMinor: 100_000, occurredOn: date, categoryId, paymentMethod: "recharge", description: "Synthetic 0.25 percent recharge" })]);
    const standardId = standard.receipt.results[0].entityId!;
    assert.equal(f.sqlite.prepare("SELECT recharge_tax_minor FROM finance_transactions WHERE id=?").get(standardId)?.recharge_tax_minor, 250);
    assert.equal(f.sqlite.prepare("SELECT recharge_tax_minor FROM finance_transactions WHERE id=?").get(zeroId)?.recharge_tax_minor, 0, "una modificación de tasa no recalcula operaciones guardadas");

    await f.run([action("correct", "finance.transaction.update_amount", {
      id: standardId, amountMinor: 100_000, rechargeTaxMinor: 333, rechargeCommissionMinor: 45,
    })]);
    let components = f.sqlite.prepare("SELECT amount_minor,recharge_tax_minor,fee_minor,fee_category_id FROM finance_transactions WHERE id=?").get(standardId)!;
    assert.deepEqual([components.amount_minor, components.recharge_tax_minor, components.fee_minor], [100_000, 333, 45]);
    assert.ok(components.fee_category_id, "la comisión queda clasificada separadamente");
    await f.run([action("edit", "finance.transaction.update_amount", { id: standardId, amountMinor: 105_000 })]);
    components = f.sqlite.prepare("SELECT amount_minor,recharge_tax_minor,fee_minor FROM finance_transactions WHERE id=?").get(standardId)!;
    assert.deepEqual([components.amount_minor, components.recharge_tax_minor, components.fee_minor], [105_000, 333, 45], "edición del principal conserva impuesto y comisión efectivamente registrados");

    const reads = createMcpReadService(f.database, actor, () => new Date("2026-12-02T12:00:00.000Z"));
    const report = await reads.getFinanceReport({ group_by: "type", date_from: "2026-11-01", date_to: "2026-11-30" }) as { summary: { grossMinor: number; rechargeTaxMinor: number; feesMinor: number; netCashImpactMinor: number } };
    assert.deepEqual([report.summary.grossMinor, report.summary.rechargeTaxMinor, report.summary.feesMinor, report.summary.netCashImpactMinor], [115_000, 333, 45, -115_378]);
    const configuration = await reads.getConfiguration({ section: "finance" }) as { finance: { rechargeTaxRateBps: number; rechargeSchemaReady: boolean } };
    assert.deepEqual([configuration.finance.rechargeTaxRateBps, configuration.finance.rechargeSchemaReady], [25, true]);
    const audits = f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_id=? AND action='updated'").all(standardId).map((row) => JSON.parse(String(row.metadata)));
    assert.ok(audits.some((entry) => entry.oldRechargeTaxMinor === 250 && entry.rechargeTaxMinor === 333 && entry.oldFeeMinor === 0 && entry.feeMinor === 45), "the manual correction is auditable");
    assert.ok(audits.some((entry) => entry.oldRechargeTaxMinor === 333 && entry.rechargeTaxMinor === 333 && entry.oldFeeMinor === 45 && entry.feeMinor === 45), "a principal edit preserves the effective components");

    await f.run([action("void", "finance.transaction.void", { id: standardId, reason: "Synthetic recharge void" })]);
    const account = await reads.getAccount({ account_id: accountId, as_of: date }) as { account: { balanceMinor: number } };
    assert.equal(account.account.balanceMinor, 490_000, "anular restaura principal, impuesto y comisión juntos");
    const voidAudit = JSON.parse(String(f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_id=? AND action='voided'").get(standardId)?.metadata));
    assert.equal(voidAudit.totalDebitMinor, 105_378);
    assert.equal(f.sqlite.prepare("SELECT status FROM finance_transactions WHERE id=?").get(standardId)?.status, "voided");
  } finally { f.close(); }
});

test("MCP conserva el riesgo R2 y rechaza categorías ausentes y cuentas que no son bancarias", async () => {
  const f = domainFixture();
  try {
    const { spaceId, accountId, categoryId } = await setup(f);
    assert.equal(actionRegistry.get("finance.transaction.create")?.risk, "R2");
    const cash = await f.run([action("cash", "finance.account.create", { name: "Synthetic cash", type: "cash", bankName: "", openingBalanceMinor: 0, openingBalanceDate: "2026-11-01", spaceId })]);
    const cashId = cash.receipt.results[0].entityId!;
    await assert.rejects(() => f.engine.prepare([action("missing-category", "finance.transaction.create", {
      type: "expense", accountId, amountMinor: 1000, occurredOn: date, description: "Synthetic invalid recharge", paymentMethod: "recharge",
    })]), /categoría de gasto/);
    await assert.rejects(() => f.engine.prepare([action("cash-recharge", "finance.transaction.create", {
      type: "expense", accountId: cashId, amountMinor: 1000, occurredOn: date, categoryId, description: "Synthetic invalid recharge", paymentMethod: "recharge",
    })]), /cuenta bancaria o de ahorros/);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE payment_method='recharge'").get()?.n, 0, "la validación no crea movimientos antes de aprobar la propuesta");
  } finally { f.close(); }
});

test("el cierre de cuenta reconoce también el impuesto y no deja un saldo residual", async () => {
  const f = domainFixture();
  try {
    const space = await f.run([action("space", "finance.space.create", { name: "Synthetic archive space" })]);
    const spaceId = space.receipt.results[0].entityId!;
    const category = await f.run([action("category", "finance.category.create", { name: "Synthetic archive telecom", kind: "expense" })]);
    const categoryId = category.receipt.results[0].entityId!;
    const account = await f.run([action("account", "finance.account.create", { name: "Synthetic fully debited bank", type: "bank", bankName: "Synthetic Bank", openingBalanceMinor: 100_200, openingBalanceDate: "2026-11-01", spaceId })]);
    const accountId = account.receipt.results[0].entityId!;
    await f.run([action("recharge", "finance.transaction.create", { type: "expense", accountId, amountMinor: 100_000, occurredOn: date, categoryId, description: "Synthetic fully debited recharge", paymentMethod: "recharge" })]);
    const reads = createMcpReadService(f.database, actor, () => new Date("2026-12-02T12:00:00.000Z"));
    assert.equal((await reads.getAccount({ account_id: accountId, as_of: date }) as { account: { balanceMinor: number } }).account.balanceMinor, 0);
    await f.run([action("archive", "finance.account.archive", { id: accountId })]);
    assert.equal(f.sqlite.prepare("SELECT archived FROM finance_accounts WHERE id=?").get(accountId)?.archived, 1);
  } finally { f.close(); }
});

test("esquema MCP v17 instala las cuatro columnas aditivas en D1 sintética y conserva movimientos v16", async () => {
  const f = testDatabase(16);
  try {
    const createdAt = "2026-11-24T12:00:00.000Z";
    f.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,bank_name,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run("legacy-account", actor.userId, "Legacy account", "bank", "Synthetic Bank", 50_000, "2026-11-01", createdAt, createdAt);
    f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("legacy-category", actor.userId, "Legacy telecom", "expense", createdAt, createdAt);
    f.sqlite.prepare("INSERT INTO finance_settings(owner_id,updated_at) VALUES(?,?)").run(actor.userId, createdAt);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("legacy-expense", actor.userId, "expense", "legacy-account", 1200, date, "confirmed", "legacy-category", "Pre-existing movement", createdAt, createdAt);
    const before = f.sqlite.prepare("SELECT id,type,amount_minor,occurred_on,status,category_id,description FROM finance_transactions WHERE id='legacy-expense'").get();
    const inspection = await inspectMcpSchema(f.database);
    assert.equal(inspection.compatible, true);
    assert.equal(inspection.ready, false);
    const installed = await installMcpSchema(f.database, actor, 1_795_000_000_000);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.ready, true);
    const after = f.sqlite.prepare("SELECT id,type,amount_minor,occurred_on,status,category_id,description,recharge_tax_minor FROM finance_transactions WHERE id='legacy-expense'").get();
    for (const key of ["id", "type", "amount_minor", "occurred_on", "status", "category_id", "description"]) assert.equal(after?.[key], before?.[key]);
    assert.equal(after?.recharge_tax_minor, 0);
    assert.equal(f.sqlite.prepare("SELECT recharge_tax_rate_bps FROM finance_settings WHERE owner_id=?").get(actor.userId)?.recharge_tax_rate_bps, 20);
    for (const [table, column, defaultValue] of [
      ["finance_transactions", "recharge_tax_minor", "0"],
      ["finance_settings", "recharge_tax_rate_bps", "20"],
      ["mcp_stage_finance_transactions", "recharge_tax_minor", "0"],
      ["mcp_stage_finance_settings", "recharge_tax_rate_bps", "20"],
    ]) {
      const info = f.sqlite.prepare(`PRAGMA table_info(${table})`).all().find((item) => String(item.name) === column);
      assert.ok(info, `${table}.${column} exists`);
      assert.equal(String(info.type).toUpperCase(), "INTEGER");
      assert.equal(Number(info.notnull), 1);
      assert.equal(String(info.dflt_value), defaultValue);
    }
    assert.equal(f.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='d1_migrations'").get(), undefined, "la instalación no crea ni reconstruye el ledger histórico");
  } finally { f.close(); }
});
