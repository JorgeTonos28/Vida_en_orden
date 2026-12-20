import type { FinanceTaskBudgetAllocation, Task } from "./app-types.ts";

export type TaskForecast = {
  taskId: string;
  month: string | null;
  categoryId: string | null;
  conceptId: string | null;
  estimateMinor: number;
  spentMinor: number;
  remainingMinor: number;
  coveredRemainingMinor: number;
  unbudgetedMinor: number;
  adjustmentPending: boolean;
};

/**
 * Derive the review marker from the current schedule and its stored allocations.
 * Partial allocations are valid: the unbudgeted remainder remains available
 * to incorporate separately. An allocation in another financial space is
 * always out of scope for this task.
 */
export function taskBudgetAdjustmentPending(
  task: Pick<Task, "id" | "scheduledDate" | "estimatedExpenseMinor" | "expenseCategoryId" | "expenseConceptId" | "financeSpaceId" | "expenseAdjustmentPending"> & Partial<Pick<Task, "done" | "archived">>,
  allocations: FinanceTaskBudgetAllocation[],
  options: { spendByMonth?: ReadonlyMap<string, number> | Record<string, number>; preserveStoredFlag?: boolean; deriveFromLinks?: boolean } = {},
) {
  if (options.preserveStoredFlag !== false && task.expenseAdjustmentPending) return true;
  if (options.deriveFromLinks === false) return false;
  const links = allocations.filter((item) => item.taskId === task.id && item.amountMinor > 0);
  if (!links.length || task.estimatedExpenseMinor == null) return false;
  const scheduledMonth = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(task.scheduledDate) ? task.scheduledDate.slice(0, 7) : null;
  const taskSpaceId = task.financeSpaceId || null;
  const isStale = (item: FinanceTaskBudgetAllocation) => (item.spaceId || null) !== taskSpaceId
    || (!!scheduledMonth && item.month !== scheduledMonth)
    || (!!task.expenseCategoryId && item.categoryId !== task.expenseCategoryId)
    || (!!task.expenseConceptId && item.conceptId !== task.expenseConceptId);
  const staleMonths = new Set(links.filter(isStale).map((item) => item.month));
  const spendForMonth = (month: string) => {
    const values = options.spendByMonth;
    if (!values) return 0;
    const value = typeof (values as ReadonlyMap<string, number>).get === "function"
      ? (values as ReadonlyMap<string, number>).get(month)
      : (values as Record<string, number>)[month];
    return Math.max(0, value || 0);
  };
  // A stale link is actionable only while it leaves an actual shortfall or
  // unspent amount in its historical month. Once that month's linked amount
  // matches confirmed execution, it is settled history rather than a forecast.
  for (const month of staleMonths) {
    const assignedMinor = links.filter((item) => item.month === month).reduce((sum, item) => sum + item.amountMinor, 0);
    if (assignedMinor !== spendForMonth(month)) return true;
  }
  if (task.done || task.archived) {
    const byMonth = new Map<string, number>();
    for (const link of links) byMonth.set(link.month, (byMonth.get(link.month) || 0) + link.amountMinor);
    for (const [month, assignedMinor] of byMonth) if (assignedMinor > spendForMonth(month)) return true;
  }
  return false;
}

export function deriveTaskForecasts(input: {
  tasks: Task[];
  taskSpend: Record<string, number>;
  taskSpendByMonth: Record<string, number>;
  allocations: FinanceTaskBudgetAllocation[];
  month?: string;
}) {
  const forecasts: TaskForecast[] = [];
  for (const task of input.tasks) {
    const links = input.allocations.filter((item) => item.taskId === task.id);
    const adjustmentPending = taskBudgetAdjustmentPending(task, links);
    if (((task.archived || task.done) && !adjustmentPending) || task.estimatedExpenseMinor == null) continue;
    const estimateMinor = task.estimatedExpenseMinor;
    const spentMinor = Math.max(0, input.taskSpend[task.id] || 0);
    const remainingMinor = task.archived || task.done ? 0 : Math.max(0, estimateMinor - spentMinor);
    if (remainingMinor === 0 && !adjustmentPending) continue;
    const scheduledMonth = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(task.scheduledDate) ? task.scheduledDate.slice(0, 7) : null;
    if (input.month && scheduledMonth !== input.month) continue;
    // Budget coverage belongs to the same month as the scheduled estimate.
    // A review flag hides stale portions only until the owner reviews them.
    const eligible = links.filter((item) => {
      // Keep valid coverage visible while another legacy link needs review.
      // Hiding every link when one is stale can count the same amount once in
      // the budget and again as an unbudgeted task forecast.
      if ((item.spaceId || null) !== (task.financeSpaceId || null)) return false;
      if (task.expenseCategoryId && item.categoryId !== task.expenseCategoryId) return false;
      if (task.expenseConceptId && item.conceptId !== task.expenseConceptId) return false;
      if (scheduledMonth && item.month !== scheduledMonth) return false;
      return true;
    });
    const months = [...new Set(eligible.map((item) => item.month))];
    const coveredRemainingMinor = months.reduce((sum, linkedMonth) => {
      const assigned = eligible.filter((item) => item.month === linkedMonth).reduce((part, item) => part + item.amountMinor, 0);
      const spentInMonth = Math.max(0, input.taskSpendByMonth[`${task.id}|${linkedMonth}`] || 0);
      return sum + Math.max(0, assigned - spentInMonth);
    }, 0);
    const covered = Math.min(remainingMinor, coveredRemainingMinor);
    const unbudgetedMinor = Math.max(0, remainingMinor - covered);
    if (unbudgetedMinor > 0 || adjustmentPending) forecasts.push({
      taskId: task.id, month: scheduledMonth, categoryId: task.expenseCategoryId, conceptId: task.expenseConceptId,
      estimateMinor, spentMinor, remainingMinor, coveredRemainingMinor: covered, unbudgetedMinor, adjustmentPending,
    });
  }
  const totalUnbudgetedMinor = forecasts.reduce((sum, item) => sum + item.unbudgetedMinor, 0);
  return { forecasts, totalUnbudgetedMinor };
}
