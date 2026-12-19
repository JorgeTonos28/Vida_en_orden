import type { AppData } from "../app-types.ts";
import { attributeBudgetActuals } from "../budget-line-attribution.ts";
import { obligationActiveForMonth } from "../finance-math.ts";
import { effectiveTransactionDistributions } from "../domain/transaction-distribution.ts";

/** Uses the same persistent-ID attribution as the budget detail UI. */
export function assignedConceptMinor(data: AppData, categoryId: string, conceptId: string, month: string) {
  return data.finance.budgetAllocations
    .filter(row => row.categoryId === categoryId && row.conceptId === conceptId && row.month === month)
    .reduce((total, row) => total + row.assignedMinor, 0);
}

export function conceptSpentMinor(data: AppData, categoryId: string, conceptId: string, month: string) {
  const obligationOccurrenceIds = new Set(data.finance.occurrences.flatMap(occurrence => {
    const obligation = data.finance.obligations.find(item => item.id === occurrence.obligationId);
    return obligation?.kind === "expense" && obligation.categoryId === categoryId && occurrence.dueDate.startsWith(month)
      && occurrence.status !== "cancelled" && obligationActiveForMonth(obligation, month) ? [occurrence.id] : [];
  }));
  const relationIds = data.finance.conceptCategories.filter(item => item.active && item.categoryId === categoryId).map(item => item.conceptId);
  const assignedIds = data.finance.budgetAllocations.filter(item => item.categoryId === categoryId && item.month === month && item.conceptId).map(item => item.conceptId as string);
  const validConceptIds = new Set([...relationIds, ...assignedIds]);
  const actuals: Array<{ conceptId: string | null; obligationOccurrenceId: string | null; amountMinor: number; isFeeOnly: boolean }> = [];

  for (const transaction of data.finance.transactions) {
    if (transaction.status !== "confirmed" || !transaction.occurredOn.startsWith(month)) continue;
    if (transaction.type === "expense") {
      for (const line of effectiveTransactionDistributions(transaction, transaction.distributions)) {
        if (line.categoryId === categoryId) actuals.push({ conceptId: line.conceptId, obligationOccurrenceId: transaction.obligationOccurrenceId, amountMinor: line.amountMinor, isFeeOnly: false });
      }
      if ((transaction.rechargeTaxMinor || 0) > 0 && transaction.categoryId === categoryId)
        actuals.push({ conceptId: transaction.conceptId, obligationOccurrenceId: null, amountMinor: transaction.rechargeTaxMinor || 0, isFeeOnly: false });
    }
    const feeCategoryId = transaction.feeCategoryId || (transaction.type === "transfer" ? transaction.categoryId : null);
    if (transaction.feeMinor > 0 && feeCategoryId === categoryId)
      actuals.push({ conceptId: null, obligationOccurrenceId: null, amountMinor: transaction.feeMinor, isFeeOnly: true });
  }

  return attributeBudgetActuals(actuals, validConceptIds, obligationOccurrenceIds).byConcept.get(conceptId) || 0;
}
