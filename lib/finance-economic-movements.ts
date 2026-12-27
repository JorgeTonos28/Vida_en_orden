/** Economic principal excludes explicitly linked fund flows. Cash balances remain unchanged. */
type EconomicMovement = {
  id: string; type: string; amountMinor: number; feeMinor: number; accountId?: string;
  rechargeTaxMinor?: number; categoryId?: string | null; feeCategoryId?: string | null;
  obligationOccurrenceId?: string | null; goalReservationConsumedMinor?: number;
  status: string; occurredOn: string;
  distributions?: readonly { categoryId?: string | null; amountMinor: number }[];
};

export function economicMovementAmounts(movement: EconomicMovement, linked: ReadonlySet<string>) {
  const principal = linked.has(movement.id) ? 0 : movement.amountMinor;
  return {
    incomeMinor: movement.type === "income" ? principal : 0,
    expenseMinor: movement.type === "expense" ? principal + (movement.rechargeTaxMinor || 0) + movement.feeMinor
      : movement.type === "transfer" ? movement.feeMinor : 0,
  };
}

export function unassignedEconomicExpenseMinor(movement: EconomicMovement, linked: ReadonlySet<string>) {
  if (movement.type === "transfer") return movement.feeCategoryId || movement.categoryId ? 0 : movement.feeMinor;
  if (movement.type !== "expense") return 0;
  let amount = 0;
  if (!linked.has(movement.id)) {
    if (movement.distributions?.length) {
      for (const line of movement.distributions) if (!line.categoryId) amount += line.amountMinor;
    } else if (!movement.categoryId) amount += movement.amountMinor;
  }
  if (!movement.categoryId) amount += movement.rechargeTaxMinor || 0;
  if (!movement.feeCategoryId) amount += movement.feeMinor;
  return amount;
}

type BudgetIndicatorRow = { categoryId: string; effectiveAssignedMinor: number; goalAllocatedMinor: number; spentMinor: number };

/** "Otros" describes lack of a budget/forecast, regardless of category names. */
export function calculateBudgetOtherIndicators(input: {
  rows: readonly BudgetIndicatorRow[]; movements: readonly EconomicMovement[];
  linked: ReadonlySet<string>; forecastOccurrenceIds: ReadonlySet<string>; month: string; throughDate: string;
  accountIds?: ReadonlySet<string>;
}) {
  const goalSpend = new Map<string, number>();
  let otherIncomeMinor = 0, forecastIncomeMinor = 0, unassignedExpenseMinor = 0;
  for (const movement of input.movements) {
    if (movement.status !== "confirmed" || !movement.occurredOn.startsWith(input.month) || movement.occurredOn > input.throughDate) continue;
    if (input.accountIds && movement.accountId && !input.accountIds.has(movement.accountId)) continue;
    const amounts = economicMovementAmounts(movement, input.linked);
    if (amounts.incomeMinor) {
      if (movement.obligationOccurrenceId && input.forecastOccurrenceIds.has(movement.obligationOccurrenceId)) forecastIncomeMinor += amounts.incomeMinor;
      else otherIncomeMinor += amounts.incomeMinor;
    }
    if (movement.type === "expense") {
      if (movement.categoryId && movement.goalReservationConsumedMinor) {
        goalSpend.set(movement.categoryId, (goalSpend.get(movement.categoryId) || 0) + movement.goalReservationConsumedMinor);
      }
    }
    unassignedExpenseMinor += unassignedEconomicExpenseMinor(movement, input.linked);
  }
  let budgetExpenseMinor = 0, otherExpenseMinor = unassignedExpenseMinor;
  for (const row of input.rows) {
    const nonGoal = Math.max(0, row.spentMinor - Math.min(row.spentMinor, goalSpend.get(row.categoryId) || 0));
    if (Math.max(0, row.effectiveAssignedMinor - row.goalAllocatedMinor) > 0) budgetExpenseMinor += nonGoal;
    else otherExpenseMinor += nonGoal;
  }
  return { budgetExpenseMinor, otherExpenseMinor, forecastIncomeMinor, otherIncomeMinor, unassignedExpenseMinor };
}
