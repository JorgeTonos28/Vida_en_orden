import assert from "node:assert/strict";
import test from "node:test";
import { emptyFinance, type FinanceObligation, type FinanceOccurrence, type FinanceState, type FinanceTransaction } from "../lib/app-types.ts";
import { calculateAfterIncomeAvailabilityMinor, calculateExpectedIncomeThroughMonth, calculateProjectionScenario } from "../lib/finance-projection.ts";

const today = "2026-12-01";

function obligation(id: string, kind: "income" | "expense", incomeReliable: boolean | null = null, active = true, stoppedFromMonth: string | null = null): FinanceObligation {
  return {
    id, title: id, concept: id, kind, expectedAmountMinor: 0, reservedMinor: 0, accountId: null, categoryId: null,
    frequency: "monthly", coveredByBudget: kind === "expense", reserveMonth: "", incomePaymentMode: "fixed",
    expensePaymentMode: "fixed", incomeReliable, nextDueDate: today, active, stoppedFromMonth,
  };
}

function occurrence(id: string, obligationId: string, dueDate: string, expectedMinor: number, paidMinor = 0, status = "pending"): FinanceOccurrence {
  return { id, obligationId, dueDate, expectedMinor, paidMinor, status, transactionId: null };
}

function transaction(overrides: Partial<FinanceTransaction> & Pick<FinanceTransaction, "id" | "type" | "amountMinor" | "occurredOn">): FinanceTransaction {
  const base: FinanceTransaction = {
    id: overrides.id, type: overrides.type, accountId: "account", destinationAccountId: null, amountMinor: overrides.amountMinor,
    transferMode: null, feeMinor: 0, paymentMethod: "standard", counterpartyBank: "", feeCategoryId: null,
    occurredOn: overrides.occurredOn, status: overrides.status ?? "confirmed", categoryId: null, taskId: null,
    projectId: null, description: "Synthetic projection input", voidedAt: null, createdAt: today,
    obligationOccurrenceId: null, reservationConsumedMinor: 0, reservationMonth: "", goalId: null,
    goalReservationConsumedMinor: 0, conceptId: null, detail: "", conceptReviewStatus: "reviewed",
  };
  return { ...base, ...overrides };
}

function financeState(): FinanceState {
  return {
    ...emptyFinance,
    summary: { ...emptyFinance.summary, liquidMinor: 100_000, uncommittedMinor: 50_000 },
    obligations: [], occurrences: [], transactions: [], incomeBudgets: [],
  };
}

test("the conservative scenario excludes only pending uncertain income while preserving trusted income and every expense", () => {
  const finance = financeState();
  finance.obligations = [
    obligation("uncertain-partial", "income", false),
    obligation("trusted", "income", true),
    obligation("legacy-unclassified", "income", null),
    obligation("expense", "expense"),
  ];
  finance.obligations[1].incomePaymentMode = "variable";
  finance.occurrences = [
    occurrence("partial", "uncertain-partial", "2026-11-30", 1_050, 250, "partial"),
    occurrence("trusted-pending", "trusted", "2026-12-04", 2_000),
    occurrence("legacy-pending", "legacy-unclassified", "2026-12-05", 775),
    occurrence("expense-pending", "expense", "2026-12-06", 1_200),
  ];
  finance.transactions = [
    transaction({ id: "confirmed-partial-receipt", type: "income", amountMinor: 250, occurredOn: today, obligationOccurrenceId: "partial" }),
    transaction({ id: "future-confirmed-income", type: "income", amountMinor: 3_000, occurredOn: "2026-12-10" }),
  ];
  finance.incomeBudgets = [
    { id: "b1", month: "2026-12", obligationId: "uncertain-partial", title: "uncertain", categoryId: null, expectedMinor: 1_050, receivedMinor: 250, remainingMinor: 800 },
    { id: "b2", month: "2026-12", obligationId: "trusted", title: "trusted", categoryId: null, expectedMinor: 2_000, receivedMinor: 0, remainingMinor: 2_000 },
    { id: "b3", month: "2026-12", obligationId: "legacy-unclassified", title: "legacy", categoryId: null, expectedMinor: 775, receivedMinor: 0, remainingMinor: 775 },
  ];

  const complete = calculateProjectionScenario(finance, today, true);
  const conservative = calculateProjectionScenario(finance, today, false);
  assert.equal(complete.excludedIncomeMinor, 0);
  assert.equal(conservative.excludedIncomeMinor, 1_575, "Only the 800-cent partial balance and 775-cent legacy income are excluded.");
  assert.equal(conservative.excludedIncomeThisMonthMinor, 1_575);
  assert.equal(conservative.remainingIncomeThisMonthMinor, 2_000, "Trusted current-month income remains after income.");
  assert.equal(complete.remainingIncomeThisMonthMinor, 3_575, "The complete scenario includes prior-month arrears and all current-month pending income.");
  assert.equal(complete.excludedIncomeThisMonthMinor, 0);
  assert.equal(calculateAfterIncomeAvailabilityMinor(finance.summary.uncommittedMinor, finance.obligations, finance.occurrences, today.slice(0, 7)), 53_575, "The availability indicator always shows the complete scenario even when the projection toggle is conservative.");
  assert.equal(conservative.unclassifiedObligationCount, 1);
  assert.deepEqual(conservative.cashflow, [
    { date: "2026-12-04", changeMinor: 2_000, balanceMinor: 102_000 },
    { date: "2026-12-06", changeMinor: -1_200, balanceMinor: 100_800 },
    { date: "2026-12-10", changeMinor: 3_000, balanceMinor: 103_800 },
  ]);
  assert.equal(complete.cashflow.find((point) => point.date === today)?.changeMinor, 800, "Only the 800-cent unpaid balance is projected, not the 250 cents already received.");
  assert.equal(conservative.projectedBalanceMinor, 103_800);
});

test("after-income includes arrears through the selected month, honors reliability and lifecycle, and recalculates on amount and receipt changes", () => {
  const obligations = [
    obligation("prior-reliable", "income", true),
    obligation("partial-uncertain", "income", false),
    obligation("current-reliable", "income", true),
    obligation("current-unclassified", "income", null),
    obligation("paid", "income", true),
    obligation("cancelled", "income", true),
    obligation("stopped-in-december", "income", true, false, "2026-12"),
  ];
  const occurrences = [
    occurrence("prior-pending", "prior-reliable", "2026-11-28", 10_000),
    occurrence("prior-partial", "partial-uncertain", "2026-11-29", 20_000, 5_000, "partial"),
    occurrence("current-pending", "current-reliable", "2026-12-04", 25_000),
    occurrence("current-uncertain", "current-unclassified", "2026-12-05", 6_000),
    occurrence("future-pending", "current-reliable", "2027-01-02", 50_000),
    occurrence("already-paid", "paid", "2026-12-06", 9_000, 9_000, "paid"),
    occurrence("cancelled-partial", "cancelled", "2026-12-07", 2_000, 1_000, "cancelled"),
    occurrence("stopped-arrear", "stopped-in-december", "2026-11-25", 5_000),
    occurrence("stopped-current", "stopped-in-december", "2026-12-25", 8_000),
  ];

  const complete = calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", true);
  const conservative = calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", false);
  assert.deepEqual(complete, { remainingMinor: 61_000, excludedMinor: 0 }, "Only unpaid current/prior income is included; future, paid, cancelled and post-stop rows are ignored.");
  assert.deepEqual(conservative, { remainingMinor: 40_000, excludedMinor: 21_000 }, "Uncertain and unclassified arrears are excluded only in the conservative scenario.");

  const beforeChange = complete.remainingMinor;
  occurrences[1].expectedMinor = 22_400;
  const afterExpectedAmountChange = calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", true).remainingMinor;
  assert.equal(afterExpectedAmountChange, beforeChange + 2_400, "Editing the expected amount changes only the unpaid difference.");

  occurrences[1].paidMinor = 12_000;
  const afterPartialReceipt = calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", true).remainingMinor;
  assert.equal(afterPartialReceipt, afterExpectedAmountChange - 7_000, "A new partial receipt reduces the remaining expected amount once.");
  assert.equal(50_000 + afterExpectedAmountChange, 57_000 + afterPartialReceipt, "Moving a receipt into liquid balance while reducing the remaining projection preserves the after-income total.");

  occurrences[1].paidMinor = 22_400;
  occurrences[1].status = "paid";
  assert.equal(calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", true).remainingMinor, beforeChange - 15_000, "A fully collected occurrence no longer contributes its former remainder.");

  occurrences[1].status = "cancelled";
  assert.equal(calculateExpectedIncomeThroughMonth(obligations, occurrences, "2026-12", true).remainingMinor, beforeChange - 15_000, "Cancelling the occurrence removes its unpaid remainder without moving the due date.");
  assert.equal(occurrences[1].dueDate, "2026-11-29", "Projection leaves the original overdue date unchanged.");
});

test("paid, cancelled, stopped and out-of-period occurrences follow their own dates and lifecycle", () => {
  const finance = financeState();
  finance.obligations = [
    obligation("stopped-after-november", "income", true, false, "2026-12"),
    obligation("stopped-in-december", "income", null, false, "2026-12"),
    obligation("cancelled", "income", null),
    obligation("paid", "expense"),
    obligation("future", "expense"),
  ];
  finance.occurrences = [
    occurrence("historical-pending", "stopped-after-november", "2026-11-28", 500),
    occurrence("stopped-cancelled", "stopped-in-december", "2026-12-03", 900, 0, "cancelled"),
    occurrence("cancelled-income", "cancelled", "2026-12-04", 1_000, 0, "cancelled"),
    occurrence("already-paid-expense", "paid", "2026-12-05", 700, 700, "paid"),
    occurrence("future-expense", "future", "2030-01-01", 1_234),
  ];

  const result = calculateProjectionScenario(finance, today, false);
  assert.deepEqual(result.cashflow, [
    { date: today, changeMinor: 500, balanceMinor: 100_500 },
    { date: "2030-01-01", changeMinor: -1_234, balanceMinor: 99_266 },
  ], "Overdue eligible rows roll forward to today; a future date stays in the projection range.");
  assert.equal(result.excludedIncomeMinor, 0);
  assert.equal(result.unclassifiedObligationCount, 0, "Cancelled obligations are not reported as pending classifications.");
});

test("confirmed future receipts are counted once, cents remain exact, and scenario calculation does not mutate finance data", () => {
  const finance = financeState();
  finance.summary.liquidMinor = 25_000;
  finance.obligations = [obligation("partial", "income", true)];
  finance.occurrences = [occurrence("future-partial", "partial", "2026-12-10", 1_001, 501, "partial")];
  finance.transactions = [
    transaction({ id: "past-partial-payment", type: "income", amountMinor: 501, occurredOn: today, obligationOccurrenceId: "future-partial" }),
    transaction({ id: "scheduled-partial-payment", type: "income", amountMinor: 200, occurredOn: "2026-12-10", obligationOccurrenceId: "future-partial" }),
    transaction({ id: "independent-future-confirmed", type: "income", amountMinor: 333, occurredOn: "2026-12-12" }),
  ];
  const before = structuredClone(finance);

  const result = calculateProjectionScenario(finance, today, false);
  assert.deepEqual(result.cashflow, [
    { date: "2026-12-10", changeMinor: 500, balanceMinor: 25_500 },
    { date: "2026-12-12", changeMinor: 333, balanceMinor: 25_833 },
  ]);
  assert.equal(result.projectedBalanceMinor, 25_833);
  assert.deepEqual(finance, before);
});
