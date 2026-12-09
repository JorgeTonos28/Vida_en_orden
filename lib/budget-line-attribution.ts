export type BudgetActual = {
  conceptId: string | null;
  obligationOccurrenceId: string | null;
  amountMinor: number;
  isFeeOnly: boolean;
};

export type BudgetActualAttribution = {
  byConcept: Map<string, number>;
  byObligationOccurrence: Map<string, number>;
  unrelatedConcepts: Map<string, number>;
  withoutConceptMinor: number;
};

/**
 * Assign confirmed monthly actuals to budget detail rows using persistent IDs.
 * Obligation-linked actuals take precedence over their transaction concept so
 * one expense can never be displayed under both rows.
 */
export function attributeBudgetActuals(
  actuals: readonly BudgetActual[],
  validConceptIds: ReadonlySet<string>,
  obligationOccurrenceIds: ReadonlySet<string>,
): BudgetActualAttribution {
  const result: BudgetActualAttribution = {
    byConcept: new Map(),
    byObligationOccurrence: new Map(),
    unrelatedConcepts: new Map(),
    withoutConceptMinor: 0,
  };

  for (const actual of actuals) {
    if (!Number.isSafeInteger(actual.amountMinor) || actual.amountMinor < 0) {
      throw new Error("El importe del gasto debe estar expresado en centavos enteros no negativos");
    }
    if (actual.isFeeOnly) {
      result.withoutConceptMinor += actual.amountMinor;
      continue;
    }
    const occurrenceId = actual.obligationOccurrenceId;
    if (occurrenceId && obligationOccurrenceIds.has(occurrenceId)) {
      result.byObligationOccurrence.set(occurrenceId, (result.byObligationOccurrence.get(occurrenceId) || 0) + actual.amountMinor);
      continue;
    }
    if (!actual.conceptId) {
      result.withoutConceptMinor += actual.amountMinor;
      continue;
    }
    const target = validConceptIds.has(actual.conceptId) ? result.byConcept : result.unrelatedConcepts;
    target.set(actual.conceptId, (target.get(actual.conceptId) || 0) + actual.amountMinor);
  }
  return result;
}
