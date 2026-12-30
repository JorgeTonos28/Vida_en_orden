import assert from "node:assert/strict";
import test from "node:test";
import { emptyFinance, type FinanceAccount, type FinanceObligation, type FinanceOccurrence, type FinanceState, type FinanceTransaction } from "../lib/app-types.ts";
import { calculateFinanceAvailabilityAtDate } from "../lib/finance-availability.ts";
import { calculateCommitments } from "../lib/finance-math.ts";

const opened = "2026-12-01";
const account = (id: string, openingBalanceMinor: number, patch: Partial<FinanceAccount> = {}): FinanceAccount => ({
  id, name: id, type: "bank", bankName: "Synthetic", currency: "DOP", openingBalanceMinor,
  openingBalanceDate: opened, archived: false, balanceMinor: openingBalanceMinor, createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z`, ...patch,
});
const obligation = (id: string, kind: "income" | "expense", patch: Partial<FinanceObligation> = {}): FinanceObligation => ({
  id, title: id, concept: id, kind, expectedAmountMinor: 0, reservedMinor: 0, accountId: null, categoryId: "cat",
  frequency: "once", coveredByBudget: kind === "expense", reserveMonth: "", incomePaymentMode: "fixed",
  expensePaymentMode: "fixed", incomeReliable: true, nextDueDate: "2026-12-01", active: true, stoppedFromMonth: null,
  createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z`, ...patch,
});
const occurrence = (id: string, obligationId: string, dueDate: string, expectedMinor: number, patch: Partial<FinanceOccurrence> = {}): FinanceOccurrence => ({
  id, obligationId, dueDate, expectedMinor, paidMinor: 0, status: "pending", transactionId: null,
  createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z`, ...patch,
});
const transaction = (id: string, type: string, amountMinor: number, occurredOn: string, patch: Partial<FinanceTransaction> = {}): FinanceTransaction => ({
  id, type, accountId: "cash", destinationAccountId: null, amountMinor, transferMode: null, feeMinor: 0,
  paymentMethod: "standard", counterpartyBank: "", feeCategoryId: "cat", occurredOn, status: "confirmed",
  categoryId: "cat", taskId: null, projectId: null, description: id, voidedAt: null, createdAt: `${occurredOn}T12:00:00.000Z`,
  updatedAt: `${occurredOn}T12:00:00.000Z`, obligationOccurrenceId: null, reservationConsumedMinor: 0,
  reservationMonth: "", goalId: null, goalReservationConsumedMinor: 0, conceptId: null, detail: "",
  conceptReviewStatus: "reviewed", ...patch,
});
function financeState(): FinanceState {
  return {
    ...emptyFinance,
    accounts: [account("cash", 100_000), account("destination", 0)],
    settings: { ...emptyFinance.settings, safetyBufferMinor: 5_000, updatedAt: `${opened}T10:00:00.000Z` },
  };
}

test("a later fund reconciliation prevents unsupported historical reconstruction", () => {
  const finance = financeState();
  finance.audits = [{ id: "audit", entityType: "fund_flow", entityId: "flow", action: "links_reconciled", metadata: "{}", occurredAt: "2026-12-06T12:00:00.000Z" }];
  const historical = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-07");
  assert.equal(historical.status, "insufficient_history");
  assert.match(historical.reason || "", /vínculos de fondos/);
  assert.equal(calculateFinanceAvailabilityAtDate(finance, "2026-12-07", true, "2026-12-07").status, "available");
});

test("los cortes diarios usan la fecha local de las marcas UTC al crear una cuenta", () => {
  const finance = financeState();
  finance.accounts[0] = account("cash", 100_000, { createdAt: "2026-12-27T00:30:00.000Z", updatedAt: "2026-12-27T00:30:00.000Z" });
  const current = calculateFinanceAvailabilityAtDate(finance, "2026-12-26", true, "2026-12-26");
  const historical = calculateFinanceAvailabilityAtDate(finance, "2026-12-26", true, "2026-12-27");
  assert.equal(current.liquidMinor, 100_000);
  assert.equal(historical.status, "available");
  assert.equal(historical.liquidMinor, 100_000);
  finance.accounts[0] = account("cash", 100_000, { createdAt: "2026-12-27T04:30:00.000Z", updatedAt: "2026-12-27T04:30:00.000Z" });
  assert.equal(calculateFinanceAvailabilityAtDate(finance, "2026-12-26", true, "2026-12-27").status, "insufficient_history");
});

test("daily availability applies income only through the selected day and follows the selected reliability scenario", () => {
  const finance = financeState();
  finance.obligations = [obligation("income-certain", "income"), obligation("income-uncertain", "income", { incomeReliable: false })];
  finance.occurrences = [occurrence("due-4", "income-certain", "2026-12-04", 2_000), occurrence("due-5", "income-uncertain", "2026-12-05", 5_000)];
  const day4 = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  const day5Complete = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", true, "2026-12-06");
  const day5Conservative = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", false, "2026-12-06");
  assert.equal(day4.status, "available");
  assert.equal(day4.afterIncomeMinor, day4.uncommittedMinor! + 2_000, "The day-5 income is excluded on day 4.");
  assert.equal(day5Complete.afterIncomeMinor, day5Complete.uncommittedMinor! + 7_000);
  assert.equal(day5Conservative.afterIncomeMinor, day5Conservative.uncommittedMinor! + 2_000);
  assert.equal(day5Conservative.excludedIncomeMinor, 5_000);
});

test("partial receipts and payments stay in liquid balance and are not projected twice", () => {
  const finance = financeState();
  finance.obligations = [obligation("payroll", "income"), obligation("rent", "expense")];
  finance.occurrences = [occurrence("payroll-dec", "payroll", "2026-12-04", 20_000, { paidMinor: 5_000, status: "partial" }), occurrence("rent-dec", "rent", "2026-12-04", 12_000, { paidMinor: 4_000, status: "partial" })];
  finance.transactions = [
    transaction("income-partial", "income", 5_000, "2026-12-03", { obligationOccurrenceId: "payroll-dec" }),
    transaction("rent-partial", "expense", 4_000, "2026-12-03", { obligationOccurrenceId: "rent-dec" }),
  ];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.liquidMinor, 101_000);
  assert.equal(snapshot.afterIncomeMinor, snapshot.uncommittedMinor! + 15_000, "Only the unpaid 15,000 income balance is projected.");
  assert.ok(snapshot.committedMinor! >= 8_000, "The unpaid expense balance is still a commitment.");
});

test("paid and cancelled occurrences do not remain as future income", () => {
  const finance = financeState();
  finance.obligations = [obligation("paid-income", "income"), obligation("cancelled-income", "income"), obligation("pending-income", "income")];
  finance.occurrences = [
    occurrence("paid-occurrence", "paid-income", "2026-12-04", 6_000, { paidMinor: 6_000, status: "paid" }),
    occurrence("cancelled-occurrence", "cancelled-income", "2026-12-04", 8_000, { status: "cancelled" }),
    occurrence("pending-occurrence", "pending-income", "2026-12-04", 1_000),
  ];
  finance.transactions = [transaction("paid-income-row", "income", 6_000, "2026-12-03", { obligationOccurrenceId: "paid-occurrence" })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.afterIncomeMinor, snapshot.uncommittedMinor! + 1_000);
});

test("the full month's obligations remain committed before their due dates", () => {
  const finance = financeState();
  finance.obligations = [
    obligation("paid-expense", "expense"),
    obligation("cancelled-expense", "expense"),
    obligation("later-expense", "expense"),
  ];
  finance.occurrences = [
    occurrence("paid-expense-occurrence", "paid-expense", "2026-12-04", 10_000, { paidMinor: 10_000, status: "paid" }),
    occurrence("cancelled-expense-occurrence", "cancelled-expense", "2026-12-04", 4_000, { status: "cancelled" }),
    occurrence("later-expense-occurrence", "later-expense", "2026-12-05", 6_000),
  ];
  finance.transactions = [transaction("paid-expense-row", "expense", 10_000, "2026-12-03", { obligationOccurrenceId: "paid-expense-occurrence" })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.liquidMinor, 90_000);
  assert.equal(snapshot.committedMinor, 11_000, "The 6,000 later obligation stays protected along with the 5,000 safety buffer; paid and cancelled rows are not charged again.");
});

test("monthly availability does not fall on obligation due dates; payments replace the same commitment", () => {
  const finance = financeState();
  finance.accounts[0] = { ...finance.accounts[0]!, openingBalanceMinor: 10_000_000, balanceMinor: 10_000_000 };
  finance.settings.safetyBufferMinor = 0;
  finance.budgetAllocations = [{ id: "home-base", month: "2026-12", categoryId: "home", assignedMinor: 100_000,
    concept: "synthetic", conceptId: null, sourceTaskId: null, allocationType: "base", createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z` }];
  finance.obligations = [obligation("home", "expense", { categoryId: "home", budgetCoverageScope: "general" }), obligation("school", "expense", { categoryId: "children", budgetCoverageScope: "general" })];
  finance.occurrences = [
    occurrence("utility-a", "home", "2026-12-06", 60_000),
    occurrence("utility-b", "home", "2026-12-10", 30_000),
    occurrence("home-repair", "home", "2026-12-18", 40_000),
    occurrence("school-trip", "school", "2026-12-25", 85_000),
    occurrence("utility-c", "home", "2026-12-29", 20_000),
  ];
  const snapshots = ["2026-12-04", "2026-12-05", "2026-12-10", "2026-12-17", "2026-12-25", "2026-12-30"]
    .map((date) => calculateFinanceAvailabilityAtDate(finance, date, true, date));
  assert.ok(snapshots.every((snapshot) => snapshot.status === "available"));
  assert.ok(snapshots.every((snapshot) => snapshot.committedMinor === snapshots[0]?.committedMinor), "Due dates alone must not release or newly reserve money.");
  assert.equal(snapshots[0]?.budgetRemainingMinor, 235_000, "The full horizon protects 150,000 in household obligations and 85,000 for school.");
  assert.equal(snapshots[0]!.budgetRemainingMinor - 100_000, 135_000, "The obligations add only the amount above the manual budget envelope.");

  const afterPaidHomePayment = { ...finance, occurrences: finance.occurrences.map((item) => item.id === "home-repair" ? { ...item, paidMinor: 40_000, status: "paid", updatedAt: "2026-12-18T12:00:00.000Z" } : item),
    transactions: [transaction("home-repair-payment", "expense", 40_000, "2026-12-18", { obligationOccurrenceId: "home-repair", categoryId: "home" })] };
  const paidSnapshot = calculateFinanceAvailabilityAtDate(afterPaidHomePayment, "2026-12-18", true, "2026-12-18");
  assert.equal(paidSnapshot.uncommittedMinor, snapshots[3]?.uncommittedMinor, "A recorded payment reduces liquid funds and the same commitment by equal amounts.");
});

test("persisted paid income closes the occurrence despite a small historical shortfall", () => {
  const finance = financeState();
  finance.obligations = [obligation("salary", "income")];
  finance.occurrences = [occurrence("salary-paid", "salary", "2026-12-04", 100_000, { paidMinor: 99_750, status: "paid" })];
  finance.transactions = [transaction("salary-receipt", "income", 99_750, "2026-12-04", { obligationOccurrenceId: "salary-paid" })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.afterIncomeMinor, snapshot.uncommittedMinor);
  assert.equal(snapshot.expectedIncome.length, 0);
  assert.equal(snapshot.closedIncome[0]?.expectedMinor - snapshot.closedIncome[0]?.receivedMinor, 250, "The variance stays explanatory history and is not projected as another receipt.");
});

test("partial income still projects only its real unpaid cents", () => {
  const finance = financeState();
  finance.obligations = [obligation("salary", "income")];
  finance.occurrences = [occurrence("salary-partial", "salary", "2026-12-04", 100_000, { paidMinor: 99_750, status: "partial" })];
  finance.transactions = [transaction("salary-partial-receipt", "income", 99_750, "2026-12-04", { obligationOccurrenceId: "salary-partial" })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  assert.equal(snapshot.afterIncomeMinor, snapshot.uncommittedMinor! + 250);
});

test("cashflow follows the dates while available-to-spend protects the complete month", () => {
  const finance = financeState();
  finance.summary.liquidMinor = 100_000;
  finance.settings.safetyBufferMinor = 0;
  finance.obligations = [obligation("future-income", "income"), obligation("future-rent", "expense")];
  finance.occurrences = [
    occurrence("income-dec-5", "future-income", "2026-12-05", 10_000),
    occurrence("rent-dec-5", "future-rent", "2026-12-05", 20_000),
  ];
  const beforeDue = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  const dueDay = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", true, "2026-12-04");
  assert.equal(beforeDue.uncommittedMinor, 80_000);
  assert.equal(dueDay.uncommittedMinor, 80_000, "The rent remains committed before and on its due date.");
  assert.equal(beforeDue.cashflowProjectedMinor, 100_000, "Tomorrow's income and payment do not affect today's projected end balance.");
  assert.equal(dueDay.cashflowProjectedMinor, 90_000, "The dated cashflow includes both the 10,000 receipt and 20,000 payment.");
  assert.equal(beforeDue.afterIncomeMinor, 80_000);
  assert.equal(dueDay.afterIncomeMinor, 90_000, "After-income is hypothetical available-to-spend, separate from the cashflow label.");
  assert.deepEqual(dueDay.cashflowEvents.map((event) => [event.date, event.kind, event.amountMinor]).sort(), [
    ["2026-12-05", "expense", -20_000], ["2026-12-05", "income", 10_000],
  ]);
});

test("a transaction voided after the selected day remains historical until its void date", () => {
  const finance = financeState();
  finance.transactions = [transaction("later-void", "expense", 5_000, "2026-12-03", { status: "voided", voidedAt: "2026-12-05T10:00:00.000Z", updatedAt: "2026-12-05T10:00:00.000Z" })];
  const beforeVoid = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  const afterVoid = calculateFinanceAvailabilityAtDate(finance, "2026-12-06", true, "2026-12-06");
  assert.equal(beforeVoid.status, "available");
  assert.equal(beforeVoid.liquidMinor, 95_000);
  assert.equal(afterVoid.liquidMinor, 100_000);
});

test("income arrears and a due-date occurrence reconcile across a year boundary", () => {
  const finance = financeState();
  finance.obligations = [obligation("year-income", "income")];
  finance.occurrences = [
    occurrence("dec-arrear", "year-income", "2026-12-31", 2_000),
    occurrence("jan-due", "year-income", "2027-01-01", 3_000),
    occurrence("later", "year-income", "2027-01-02", 7_000),
  ];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2027-01-01", true, "2026-12-31");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.afterIncomeMinor, snapshot.uncommittedMinor! + 5_000);
});

test("transfers move money internally while their fee reduces liquid funds; task estimates are not inputs", () => {
  const finance = financeState();
  finance.transactions = [transaction("own-transfer", "transfer", 10_000, "2026-12-03", { feeMinor: 250, destinationAccountId: "destination" })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.liquidMinor, 99_750);
  assert.equal(snapshot.flowMinor, -250);
  // Task estimates live outside FinanceState and cannot change this result.
  const repeated = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(repeated.uncommittedMinor, snapshot.uncommittedMinor);
});

test("calendar availability reconciles with Finance's shared commitment formula at the same cutoff", () => {
  const finance = financeState();
  finance.budgetAllocations = [{ id: "dec-budget", month: "2026-12", categoryId: "cat", assignedMinor: 25_000,
    concept: "Synthetic", conceptId: null, sourceTaskId: null, allocationType: "base", createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z` }];
  finance.obligations = [obligation("future-expense", "expense", { categoryId: "cat", budgetCoverageScope: "general" })];
  finance.occurrences = [occurrence("future-expense-occurrence", "future-expense", "2026-12-25", 40_000)];
  finance.transactions = [transaction("dec-spend", "expense", 7_000, "2026-12-02")];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  const financeFormula = calculateCommitments({
    month: "2026-12", liquidMinor: snapshot.liquidMinor!, safetyMinor: 5_000,
    budgets: [{ categoryId: "cat", assignedMinor: 25_000, allocationType: "base" }],
    expenseSpendByCategory: new Map([["cat", 7_000]]),
    obligations: [{ id: "future-expense", kind: "expense", active: true, stoppedFromMonth: null, reservedMinor: 0, categoryId: "cat", budgetCoverageScope: "general", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "future-expense-occurrence", obligationId: "future-expense", dueDate: "2026-12-25", expectedMinor: 40_000, paidMinor: 0, status: "pending" }],
    obligationPayments: [], goals: [], goalContributions: [],
  });
  assert.equal(snapshot.committedMinor, financeFormula.committedMinor);
  assert.equal(snapshot.uncommittedMinor, financeFormula.uncommittedMinor);
  assert.equal(snapshot.budgetRemainingMinor, 40_000, "The 25,000 general envelope covers 18,000 after actual spending; the remaining 22,000 obligation is added once, leaving 40,000 protected.");
});

test("date comparison separates month commitments, pending-income availability, and dated cashflow", () => {
  const finance = financeState();
  finance.accounts[0] = { ...finance.accounts[0]!, openingBalanceMinor: 100_000, balanceMinor: 100_000 };
  finance.summary.liquidMinor = 95_000;
  finance.settings.safetyBufferMinor = 0;
  finance.obligations = [
    obligation("reliable-pay", "income"),
    obligation("uncertain-bonus", "income", { incomeReliable: false }),
    obligation("partially-paid-utility", "expense"),
  ];
  finance.occurrences = [
    occurrence("pay-dec-5", "reliable-pay", "2026-12-05", 10_000),
    occurrence("bonus-dec-5", "uncertain-bonus", "2026-12-05", 5_000),
    occurrence("utility-dec-5", "partially-paid-utility", "2026-12-05", 20_000, { paidMinor: 5_000, status: "partial" }),
  ];
  finance.transactions = [transaction("utility-partial-payment", "expense", 5_000, "2026-12-03", { obligationOccurrenceId: "utility-dec-5" })];

  const day3 = calculateFinanceAvailabilityAtDate(finance, "2026-12-03", true, "2026-12-04");
  const day4 = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  const day5Complete = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", true, "2026-12-04");
  const day5Conservative = calculateFinanceAvailabilityAtDate(finance, "2026-12-05", false, "2026-12-04");

  const rows = [day3, day4, day5Complete, day5Conservative].map((snapshot) => ({
    liquid: snapshot.liquidMinor,
    commitments: snapshot.committedMinor,
    available: snapshot.uncommittedMinor,
    pendingIncome: snapshot.expectedIncome.reduce((sum, item) => sum + item.remainingMinor, 0),
    excludedIncome: snapshot.excludedIncomeMinor,
    afterIncome: snapshot.afterIncomeMinor,
    cashflow: snapshot.cashflowProjectedMinor,
  }));
  assert.deepEqual(rows, [
    { liquid: 95_000, commitments: 15_000, available: 80_000, pendingIncome: 0, excludedIncome: 0, afterIncome: 80_000, cashflow: 95_000 },
    { liquid: 95_000, commitments: 15_000, available: 80_000, pendingIncome: 0, excludedIncome: 0, afterIncome: 80_000, cashflow: 95_000 },
    { liquid: 95_000, commitments: 15_000, available: 80_000, pendingIncome: 15_000, excludedIncome: 0, afterIncome: 95_000, cashflow: 95_000 },
    { liquid: 95_000, commitments: 15_000, available: 80_000, pendingIncome: 10_000, excludedIncome: 5_000, afterIncome: 90_000, cashflow: 90_000 },
  ]);
  assert.equal(day5Complete.committedMinor, day4.committedMinor, "An expense due tomorrow stays committed today.");
  assert.equal(day5Complete.afterIncomeMinor! - day4.afterIncomeMinor!, 15_000, "Only eligible collections due on the selected day alter after-income.");
  assert.equal(day5Conservative.cashflowProjectedMinor, day5Complete.cashflowProjectedMinor! - 5_000, "Conservative cashflow excludes the uncertain receipt, not the expense.");
});

test("overdue prior-month expense balances are carried into the cutoff without moving the occurrence", () => {
  const finance = financeState();
  finance.obligations = [obligation("old-expense", "expense")];
  finance.occurrences = [occurrence("old-installment", "old-expense", "2026-11-25", 9_000)];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.committedMinor, 14_000, "The overdue obligation is included alongside the safety reserve.");
  assert.equal(finance.occurrences[0]?.dueDate, "2026-11-25", "No history date is rewritten.");
});

test("goal reserves are reconstructed from dated contributions and real consumption", () => {
  const finance = financeState();
  finance.goals = [{ id: "goal", title: "Synthetic goal", targetMinor: 20_000, reservedMinor: 7_000, usedMinor: 3_000,
    targetDate: "2027-01-01", priority: "P", accountId: null, categoryId: "cat", coveredByBudget: true,
    linkedTaskId: null, linkedProjectId: null, status: "active", createdAt: `${opened}T10:00:00.000Z`, updatedAt: `${opened}T10:00:00.000Z` }];
  finance.goalEntries = [{ id: "goal-entry", goalId: "goal", amountMinor: 10_000, occurredOn: "2026-12-03", concept: "Goal", note: "", voidedAt: null,
    createdAt: "2026-12-03T12:00:00.000Z", updatedAt: "2026-12-03T12:00:00.000Z" }];
  finance.transactions = [transaction("goal-spend", "expense", 3_000, "2026-12-04", { goalId: "goal", goalReservationConsumedMinor: 3_000 })];
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-04");
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.goalReservedMinor, 7_000);
});

test("historical values are withheld when account or financial history cannot be reconstructed", () => {
  const finance = financeState();
  finance.accounts[0] = account("cash", 100_000, { createdAt: "2026-12-05T10:00:00.000Z" });
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.status, "insufficient_history");
  assert.equal(snapshot.uncommittedMinor, null);
  assert.match(snapshot.reason || "", /saldo histórico/i);
});

test("a later account edit prevents treating its current opening balance as historical truth", () => {
  const finance = financeState();
  finance.accounts[0] = account("cash", 100_000, { updatedAt: "2026-12-05T10:00:00.000Z" });
  const snapshot = calculateFinanceAvailabilityAtDate(finance, "2026-12-04", true, "2026-12-06");
  assert.equal(snapshot.status, "insufficient_history");
  assert.match(snapshot.reason || "", /cuenta cambió después/i);
});

test("invalid dates are rejected without manufacturing monetary values", () => {
  const snapshot = calculateFinanceAvailabilityAtDate(financeState(), "2026-02-30", true, "2026-12-06");
  assert.equal(snapshot.status, "insufficient_history");
  assert.equal(snapshot.afterIncomeMinor, null);
});
