import type { CashflowPoint, FinanceState } from "./app-types.ts";
import { obligationActiveForMonth } from "./finance-math.ts";

export type ProjectionScenario = {
  cashflow: CashflowPoint[];
  excludedIncomeMinor: number;
  excludedIncomeThisMonthMinor: number;
  remainingIncomeThisMonthMinor: number;
  projectedBalanceMinor: number;
  unclassifiedObligationCount: number;
};

/** Builds the display-only forecast used by both Finance Summary and Reports. */
export function calculateProjectionScenario(finance: FinanceState, today: string, includeUncertain: boolean): ProjectionScenario {
  const obligations = new Map(finance.obligations.map((obligation) => [obligation.id, obligation]));
  const projected = new Map<string, number>();
  const unclassified = new Set<string>();
  const futureLinkedPayments = new Map<string, number>();
  let excludedIncomeMinor = 0;

  const add = (date: string, amount: number) => {
    if (amount) projected.set(date, (projected.get(date) || 0) + amount);
  };

  for (const transaction of finance.transactions) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today || !transaction.obligationOccurrenceId) continue;
    const occurrence = finance.occurrences.find((item) => item.id === transaction.obligationOccurrenceId);
    const obligation = occurrence && obligations.get(occurrence.obligationId);
    const matchesObligationKind = (obligation?.kind === "income" && transaction.type === "income")
      || (obligation?.kind === "expense" && transaction.type === "expense");
    if (!occurrence || !matchesObligationKind) continue;
    futureLinkedPayments.set(occurrence.id, (futureLinkedPayments.get(occurrence.id) || 0) + transaction.amountMinor);
  }

  for (const occurrence of finance.occurrences) {
    if (occurrence.status === "paid" || occurrence.status === "cancelled") continue;
    const obligation = obligations.get(occurrence.obligationId);
    if (!obligation) continue;
    const month = occurrence.dueDate.slice(0, 7);
    if (!obligationActiveForMonth(obligation, month)) continue;

    const remainingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor - (futureLinkedPayments.get(occurrence.id) || 0));
    if (remainingMinor === 0) continue;
    const due = occurrence.dueDate < today ? today : occurrence.dueDate;
    if (obligation.kind === "income") {
      if (obligation.incomeReliable == null) unclassified.add(obligation.id);
      if (obligation.incomeReliable !== true && !includeUncertain) {
        excludedIncomeMinor += remainingMinor;
        continue;
      }
      add(due, remainingMinor);
    } else {
      add(due, -remainingMinor);
    }
  }

  // Confirmed future-dated movements remain real forecast inputs in either scenario.
  for (const transaction of finance.transactions) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today) continue;
    const signed = transaction.type === "income" || transaction.type === "adjustment"
      ? transaction.amountMinor
      : transaction.type === "expense"
        ? -(transaction.amountMinor + transaction.feeMinor)
        : transaction.type === "transfer" ? -transaction.feeMinor : 0;
    add(transaction.occurredOn, signed);
  }

  let running = finance.summary.liquidMinor;
  const cashflow = [...projected.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, changeMinor]) => {
    running += changeMinor;
    return { date, changeMinor, balanceMinor: running };
  });

  const incomeRows = finance.incomeBudgets.filter((row) => row.month === today.slice(0, 7));
  let remainingIncomeThisMonthMinor = 0;
  let excludedIncomeThisMonthMinor = 0;
  for (const row of incomeRows) {
    const obligation = obligations.get(row.obligationId);
    if (!obligation || !obligationActiveForMonth(obligation, row.month)) continue;
    if (includeUncertain || obligation.incomeReliable === true) remainingIncomeThisMonthMinor += Math.max(0, row.remainingMinor);
    else excludedIncomeThisMonthMinor += Math.max(0, row.remainingMinor);
  }

  return {
    cashflow,
    excludedIncomeMinor,
    excludedIncomeThisMonthMinor,
    remainingIncomeThisMonthMinor,
    projectedBalanceMinor: cashflow.at(-1)?.balanceMinor ?? finance.summary.liquidMinor,
    unclassifiedObligationCount: unclassified.size,
  };
}
