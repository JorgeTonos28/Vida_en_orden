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

export function deriveTaskForecasts(input: {
  tasks: Task[];
  taskSpend: Record<string, number>;
  taskSpendByMonth: Record<string, number>;
  allocations: FinanceTaskBudgetAllocation[];
  month?: string;
}) {
  const forecasts: TaskForecast[] = [];
  for (const task of input.tasks) {
    if (((task.archived || task.done) && !task.expenseAdjustmentPending) || task.estimatedExpenseMinor == null) continue;
    const estimateMinor = task.estimatedExpenseMinor;
    const spentMinor = Math.max(0, input.taskSpend[task.id] || 0);
    const remainingMinor = task.archived || task.done ? 0 : Math.max(0, estimateMinor - spentMinor);
    if (remainingMinor === 0 && !task.expenseAdjustmentPending) continue;
    const scheduledMonth = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(task.scheduledDate) ? task.scheduledDate.slice(0, 7) : null;
    if (input.month && scheduledMonth !== input.month) continue;
    const links = input.allocations.filter((item) => item.taskId === task.id);
    // A changed schedule leaves every old ID-bound assignment in place until
    // its portions are explicitly reviewed. Treat those links as stale for
    // the new forecast rather than allowing them to suppress it.
    const eligible = (task.expenseAdjustmentPending ? [] : links).filter((item) => {
      if (task.expenseCategoryId && item.categoryId !== task.expenseCategoryId) return false;
      if (task.expenseConceptId && item.conceptId !== task.expenseConceptId) return false;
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
    // A stale month is a review signal only until the owner explicitly adjusts
    // the linked portions. Do not re-flag an intentionally retained allocation.
    const adjustmentPending = task.expenseAdjustmentPending;
    if (unbudgetedMinor > 0 || adjustmentPending) forecasts.push({
      taskId: task.id, month: scheduledMonth, categoryId: task.expenseCategoryId, conceptId: task.expenseConceptId,
      estimateMinor, spentMinor, remainingMinor, coveredRemainingMinor: covered, unbudgetedMinor, adjustmentPending,
    });
  }
  const totalUnbudgetedMinor = forecasts.reduce((sum, item) => sum + item.unbudgetedMinor, 0);
  return { forecasts, totalUnbudgetedMinor };
}
