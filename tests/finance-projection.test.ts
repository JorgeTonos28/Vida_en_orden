import assert from "node:assert/strict";
import test from "node:test";
import { emptyFinance, type FinanceObligation, type FinanceOccurrence, type FinanceState, type FinanceTransaction } from "../lib/app-types.ts";
import { calculateProjectionScenario } from "../lib/finance-projection.ts";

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
    goalReservationConsumedMinor: 0,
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
  assert.equal(conservative.unclassifiedObligationCount, 1);
  assert.deepEqual(conservative.cashflow, [
    { date: "2026-12-04", changeMinor: 2_000, balanceMinor: 102_000 },
    { date: "2026-12-06", changeMinor: -1_200, balanceMinor: 100_800 },
    { date: "2026-12-10", changeMinor: 3_000, balanceMinor: 103_800 },
  ]);
  assert.equal(complete.cashflow.find((point) => point.date === today)?.changeMinor, 800, "Only the 800-cent unpaid balance is projected, not the 250 cents already received.");
  assert.equal(conservative.projectedBalanceMinor, 103_800);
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
