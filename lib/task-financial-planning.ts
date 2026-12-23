import type { FinanceTaskBudgetAllocation, Task } from "./app-types.ts";

export type TaskForecast = {
  taskId: string;
  month: string | null;
  categoryId: string | null;
  conceptId: string | null;
  estimateMinor: number | null;
  spentMinor: number;
  remainingMinor: number | null;
  coveredRemainingMinor: number;
  unbudgetedMinor: number;
  uncoveredExecutedMinor: number;
  executionCoverageByMonth: Array<{ month: string; executedMinor: number; assignedMinor: number; uncoveredMinor: number }>;
  adjustmentPending: boolean;
};

export type TaskFinancialSummary = {
  availability: "available" | "unknown" | "not_authorized";
  reason: string | null;
  currency: "DOP";
  unit: "minor";
  period: string | null;
  estimateMinor: number | null;
  assignedEligibleMinor: number | null;
  effectiveCoveredMinor: number | null;
  executedMinor: number | null;
  budgetRemainderMinor: number | null;
  estimatedRemainderMinor: number | null;
  uncoveredEstimateMinor: number | null;
  /** Confirmed task spend that has no eligible budget portion in its own month. */
  uncoveredExecutedMinor: number | null;
  /** Historical execution and explicit task allocation by month, independent of the current schedule. */
  executionCoverageByMonth: Array<{ month: string; executedMinor: number; assignedMinor: number; uncoveredMinor: number }>;
  deviationMinor: number | null;
  coverageStatus: "not_estimated" | "zero_estimate" | "uncovered" | "partial" | "covered" | "over_estimate" | "unknown";
  review: { status: "clear" | "pending" | "unknown"; reason: string | null };
  classification: { categoryId: string | null; conceptId: string | null; financeSpaceId: string | null };
  allocations: Array<{
    allocationId: string;
    budgetId: string;
    month: string;
    amountMinor: number;
    allocationType: "base" | "additional" | null;
    eligible: boolean;
    reason: string | null;
  }>;
};

const taskMonth = (scheduledDate: string) => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(scheduledDate) ? scheduledDate.slice(0, 7) : null;
type FinancialTask = Pick<Task, "id" | "scheduledDate" | "estimatedExpenseMinor" | "expenseCategoryId" | "expenseConceptId" | "financeSpaceId" | "expenseAdjustmentPending"> & Partial<Pick<Task, "done" | "archived">>;

function spendForMonth(taskId: string, month: string, spendByMonth: Record<string, number>) {
  return Math.max(0, spendByMonth[`${taskId}|${month}`] || 0);
}

function allocationConceptMatches(task: Pick<Task, "expenseConceptId">, allocation: FinanceTaskBudgetAllocation) {
  return !task.expenseConceptId || allocation.conceptId === task.expenseConceptId
    || (allocation.allocationType === "base" && allocation.conceptId === null);
}

function allocationEligibility(task: Pick<Task, "id" | "scheduledDate" | "expenseCategoryId" | "expenseConceptId" | "financeSpaceId">, allocation: FinanceTaskBudgetAllocation) {
  const period = taskMonth(task.scheduledDate);
  if ((allocation.spaceId || null) !== (task.financeSpaceId || null)) return "otro espacio financiero";
  if (period && allocation.month !== period) return "otro período presupuestario";
  if (task.expenseCategoryId && allocation.categoryId !== task.expenseCategoryId) return "otra partida";
  if (!allocationConceptMatches(task, allocation)) return "otro concepto";
  return null;
}

function allocationClassificationEligibility(task: Pick<Task, "expenseCategoryId" | "expenseConceptId" | "financeSpaceId">, allocation: FinanceTaskBudgetAllocation) {
  if ((allocation.spaceId || null) !== (task.financeSpaceId || null)) return false;
  if (task.expenseCategoryId && allocation.categoryId !== task.expenseCategoryId) return false;
  if (!allocationConceptMatches(task, allocation)) return false;
  return true;
}

function deriveCoverage(task: FinancialTask, allocations: FinanceTaskBudgetAllocation[], taskSpendMinor: number, taskSpendByMonth: Record<string, number>) {
  const links = allocations.filter((item) => item.taskId === task.id && item.amountMinor > 0);
  const period = taskMonth(task.scheduledDate);
  const eligible = links.filter((item) => !allocationEligibility(task, item));
  const assignedEligibleMinor = eligible.reduce((sum, item) => sum + item.amountMinor, 0);
  const assignedByMonth = new Map<string, number>();
  for (const item of eligible) assignedByMonth.set(item.month, (assignedByMonth.get(item.month) || 0) + item.amountMinor);
  const budgetRemainderMinor = [...assignedByMonth].reduce((sum, [month, assigned]) => sum + Math.max(0, assigned - spendForMonth(task.id, month, taskSpendByMonth)), 0);
  const historicalAssignedByMonth = new Map<string, number>();
  for (const item of links.filter((allocation) => allocationClassificationEligibility(task, allocation))) {
    historicalAssignedByMonth.set(item.month, (historicalAssignedByMonth.get(item.month) || 0) + item.amountMinor);
  }
  const executionCoverageByMonth = [...new Set([...historicalAssignedByMonth.keys(), ...Object.keys(taskSpendByMonth)
    .filter((key) => key.startsWith(`${task.id}|`)).map((key) => key.slice(task.id.length + 1))])]
    .sort()
    .map((month) => {
      const executedMinor = spendForMonth(task.id, month, taskSpendByMonth);
      const assignedMinor = historicalAssignedByMonth.get(month) || 0;
      return { month, executedMinor, assignedMinor, uncoveredMinor: Math.max(0, executedMinor - assignedMinor) };
    });
  const uncoveredExecutedMinor = executionCoverageByMonth.reduce((sum, item) => sum + item.uncoveredMinor, 0);
  const estimateMinor = task.estimatedExpenseMinor;
  const executedMinor = Math.max(0, taskSpendMinor || 0);
  const estimatedRemainderMinor = estimateMinor === null ? null : Math.max(0, estimateMinor - executedMinor);
  const effectiveCoveredMinor = estimatedRemainderMinor === null ? null : Math.min(estimatedRemainderMinor, budgetRemainderMinor);
  const uncoveredEstimateMinor = estimatedRemainderMinor === null || effectiveCoveredMinor === null
    ? null
    : Math.max(0, estimatedRemainderMinor - effectiveCoveredMinor);
  const spendByMonth = new Map(Object.entries(taskSpendByMonth)
    .filter(([key]) => key.startsWith(`${task.id}|`))
    .map(([key, amount]) => [key.slice(task.id.length + 1), amount]));
  const adjustmentPending = taskBudgetAdjustmentPending(task, links, { spendByMonth });
  const staleReasons = [...new Set(links.map((item) => allocationEligibility(task, item)).filter((reason) => reason !== null))];
  const reviewReason = !adjustmentPending && uncoveredExecutedMinor === 0 ? null
    : uncoveredExecutedMinor > 0 ? "El gasto confirmado vinculado supera la cobertura presupuestaria de uno o más períodos. Revisa la diferencia antes de conciliar."
      : staleReasons.length ? `Revisar asignaciones por ${staleReasons.join(", ")}.`
      : task.done || task.archived ? "La tarea está cerrada y conserva una porción superior al gasto ejecutado del período."
        : "La tarea mantiene una revisión presupuestaria pendiente.";
  const deviationMinor = estimateMinor === null ? null : executedMinor - estimateMinor;
  const coverageStatus: TaskFinancialSummary["coverageStatus"] = estimateMinor === null ? "not_estimated"
    : estimateMinor === 0 ? "zero_estimate"
      : deviationMinor !== null && deviationMinor > 0 ? "over_estimate"
        : effectiveCoveredMinor === 0 ? "uncovered"
          : (uncoveredEstimateMinor || 0) > 0 ? "partial" : "covered";
  return {
    period,
    estimateMinor,
    assignedEligibleMinor,
    effectiveCoveredMinor,
    executedMinor,
    budgetRemainderMinor,
    estimatedRemainderMinor,
    uncoveredEstimateMinor,
    uncoveredExecutedMinor,
    executionCoverageByMonth,
    deviationMinor,
    coverageStatus,
    adjustmentPending,
    reviewReason,
    allocations: links.map((item) => {
      const reason = allocationEligibility(task, item);
      return { allocationId: item.id, budgetId: item.budgetId, month: item.month, amountMinor: item.amountMinor, allocationType: item.allocationType || null, eligible: !reason, reason };
    }),
  };
}

/**
 * Shared read model for the task detail UI and owner-authorized MCP reads.
 * Values are integer minor units; zero remains a measured zero and null means
 * the source is unavailable or no estimate exists, as indicated by status.
 */
export function deriveTaskFinancialSummary(input: {
  task: FinancialTask;
  allocations: FinanceTaskBudgetAllocation[];
  taskSpendMinor: number;
  taskSpendByMonth: Record<string, number>;
  financeAvailable?: boolean;
  authorized?: boolean;
}): TaskFinancialSummary {
  const classification = {
    categoryId: input.task.expenseCategoryId || null,
    conceptId: input.task.expenseConceptId || null,
    financeSpaceId: input.task.financeSpaceId || null,
  };
  if (input.authorized === false) return {
    availability: "not_authorized", reason: "La información financiera requiere acceso autorizado del propietario.", currency: "DOP", unit: "minor", period: null,
    estimateMinor: null, assignedEligibleMinor: null, effectiveCoveredMinor: null, executedMinor: null, budgetRemainderMinor: null,
    estimatedRemainderMinor: null, uncoveredEstimateMinor: null, uncoveredExecutedMinor: null, executionCoverageByMonth: [], deviationMinor: null, coverageStatus: "unknown",
    review: { status: "unknown", reason: null }, classification: { categoryId: null, conceptId: null, financeSpaceId: null }, allocations: [],
  };
  if (input.financeAvailable === false) return {
    availability: "unknown", reason: "El esquema de planificación financiera de tareas no está disponible.", currency: "DOP", unit: "minor", period: taskMonth(input.task.scheduledDate),
    estimateMinor: input.task.estimatedExpenseMinor, assignedEligibleMinor: null, effectiveCoveredMinor: null, executedMinor: null, budgetRemainderMinor: null,
    estimatedRemainderMinor: null, uncoveredEstimateMinor: null, uncoveredExecutedMinor: null, executionCoverageByMonth: [], deviationMinor: null, coverageStatus: "unknown",
    review: { status: "unknown", reason: null }, classification, allocations: [],
  };
  const derived = deriveCoverage(input.task, input.allocations, input.taskSpendMinor, input.taskSpendByMonth);
  return {
    availability: "available", reason: null, currency: "DOP", unit: "minor", period: derived.period,
    estimateMinor: derived.estimateMinor, assignedEligibleMinor: derived.assignedEligibleMinor,
    effectiveCoveredMinor: derived.effectiveCoveredMinor, executedMinor: derived.executedMinor,
    budgetRemainderMinor: derived.budgetRemainderMinor, estimatedRemainderMinor: derived.estimatedRemainderMinor,
    uncoveredEstimateMinor: derived.uncoveredEstimateMinor, uncoveredExecutedMinor: derived.uncoveredExecutedMinor,
    executionCoverageByMonth: derived.executionCoverageByMonth, deviationMinor: derived.deviationMinor,
    coverageStatus: derived.coverageStatus, review: { status: derived.adjustmentPending || (derived.uncoveredExecutedMinor || 0) > 0 ? "pending" : "clear", reason: derived.reviewReason },
    classification, allocations: derived.allocations,
  };
}

/**
 * Derive the review marker from the current schedule and its stored allocations.
 * Partial allocations are valid: the unbudgeted remainder remains available
 * to incorporate separately. An allocation in another financial space is
 * always out of scope for this task.
 */
export function taskBudgetAdjustmentPending(
  task: FinancialTask,
  allocations: FinanceTaskBudgetAllocation[],
  options: { spendByMonth?: ReadonlyMap<string, number> | Record<string, number>; preserveStoredFlag?: boolean; deriveFromLinks?: boolean } = {},
) {
  if (options.preserveStoredFlag !== false && task.expenseAdjustmentPending) return true;
  if (options.deriveFromLinks === false) return false;
  const links = allocations.filter((item) => item.taskId === task.id && item.amountMinor > 0);
  const scheduledMonth = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(task.scheduledDate) ? task.scheduledDate.slice(0, 7) : null;
  const taskSpaceId = task.financeSpaceId || null;
  const isStale = (item: FinanceTaskBudgetAllocation) => (item.spaceId || null) !== taskSpaceId
    || (!!scheduledMonth && item.month !== scheduledMonth)
    || (!!task.expenseCategoryId && item.categoryId !== task.expenseCategoryId)
    || !allocationConceptMatches(task, item);
  const staleMonths = new Set(links.filter(isStale).map((item) => item.month));
  const spendForMonth = (month: string) => {
    const values = options.spendByMonth;
    if (!values) return 0;
    const value = typeof (values as ReadonlyMap<string, number>).get === "function"
      ? (values as ReadonlyMap<string, number>).get(month)
      : (values as Record<string, number>)[month];
    return Math.max(0, value || 0);
  };
  if (!links.length) return false;
  // A stale link is actionable only while it leaves an actual shortfall or
  // unspent amount in its historical month. Once that month's linked amount
  // matches confirmed execution, it is settled history rather than a forecast.
  for (const month of staleMonths) {
    const assignedMinor = links.filter((item) => item.month === month).reduce((sum, item) => sum + item.amountMinor, 0);
    if (assignedMinor !== spendForMonth(month)) return true;
  }
  if ((task.done || task.archived) && task.estimatedExpenseMinor !== null) {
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
    const derived = deriveCoverage(task, links, input.taskSpend[task.id] || 0, input.taskSpendByMonth);
    const adjustmentPending = derived.adjustmentPending;
    const estimateMinor = task.estimatedExpenseMinor;
    const spentMinor = Math.max(0, input.taskSpend[task.id] || 0);
    const remainingMinor = estimateMinor === null ? null : task.archived || task.done ? 0 : (derived.estimatedRemainderMinor || 0);
    const uncoveredExecutionByMonth = derived.executionCoverageByMonth.filter((item) => item.uncoveredMinor > 0);
    if (((task.archived || task.done) && !adjustmentPending && !uncoveredExecutionByMonth.length) || (remainingMinor === 0 && !adjustmentPending && !uncoveredExecutionByMonth.length)) continue;
    const scheduledMonth = derived.period;
    if (input.month && scheduledMonth !== input.month && !uncoveredExecutionByMonth.some((item) => item.month === input.month)) continue;
    const covered = Math.min(remainingMinor || 0, derived.budgetRemainderMinor);
    const unbudgetedMinor = Math.max(0, (remainingMinor || 0) - covered);
    if (unbudgetedMinor > 0 || adjustmentPending || uncoveredExecutionByMonth.length) forecasts.push({
      taskId: task.id, month: scheduledMonth, categoryId: task.expenseCategoryId, conceptId: task.expenseConceptId,
      estimateMinor, spentMinor, remainingMinor, coveredRemainingMinor: covered, unbudgetedMinor, adjustmentPending,
      uncoveredExecutedMinor: uncoveredExecutionByMonth.reduce((sum, item) => sum + item.uncoveredMinor, 0),
      executionCoverageByMonth: derived.executionCoverageByMonth,
    });
  }
  const totalUnbudgetedMinor = forecasts.reduce((sum, item) => sum + item.unbudgetedMinor, 0);
  return { forecasts, totalUnbudgetedMinor };
}
