import test from "node:test";
import assert from "node:assert/strict";
import { deriveTaskFinancialSummary, deriveTaskForecasts, taskBudgetAdjustmentPending } from "../lib/task-financial-planning.ts";
import { emptyFinance, type Task } from "../lib/app-types.ts";
import { calculateFinanceAvailabilityAtDate } from "../lib/finance-availability.ts";

const task = (patch: Partial<Task> = {}): Task => ({
  id: "task-1", parentId: null, title: "Task", description: "", priority: "P", effort: "media", owner: "",
  areaId: null, projectId: null, startDate: "", scheduledDate: "2026-12-10", scheduledStartTime: "", scheduledEndTime: "", dueDate: "",
  createdAt: null, updatedAt: "", completedAt: null, done: false, archived: false, estimate: null, actual: null,
  estimatedExpenseMinor: 10000, expenseCategoryId: "cat-a", expenseConceptId: "concept-a", expenseAdjustmentPending: false,
  tags: [], risk: "", order: 0, ...patch,
});

test("an unbudgeted task forecasts only its remaining estimated amount", () => {
  const result = deriveTaskForecasts({ tasks: [task()], taskSpend: { "task-1": 2500 }, taskSpendByMonth: { "task-1|2026-12": 2500 }, allocations: [], month: "2026-12" });
  assert.equal(result.totalUnbudgetedMinor, 7500);
});

test("partial allocations and same-month execution reduce the forecast without duplicating spend", () => {
  const result = deriveTaskForecasts({
    tasks: [task()], taskSpend: { "task-1": 1000 }, taskSpendByMonth: { "task-1|2026-12": 1000 },
    allocations: [{ id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 4000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" }], month: "2026-12",
  });
  assert.equal(result.totalUnbudgetedMinor, 6000);
  assert.equal(result.forecasts[0]?.coveredRemainingMinor, 3000);
});

test("a past-month assignment does not cover a newly scheduled month and stays flagged", () => {
  const result = deriveTaskForecasts({
    tasks: [task({ scheduledDate: "2027-01-05", expenseAdjustmentPending: true })], taskSpend: { "task-1": 5000 }, taskSpendByMonth: { "task-1|2026-12": 5000 },
    allocations: [{ id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 10000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" }], month: "2027-01",
  });
  assert.equal(result.totalUnbudgetedMinor, 5000);
  assert.equal(result.forecasts[0]?.adjustmentPending, true);
});

test("a completed task keeps an explicit zero-forecast row when assigned budget needs review", () => {
  const result = deriveTaskForecasts({
    tasks: [task({ done: true, expenseAdjustmentPending: true })], taskSpend: { "task-1": 4000 }, taskSpendByMonth: { "task-1|2026-12": 4000 },
    allocations: [{ id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 10000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" }], month: "2026-12",
  });
  assert.equal(result.forecasts.length, 1);
  assert.equal(result.forecasts[0]?.remainingMinor, 0);
  assert.equal(result.forecasts[0]?.unbudgetedMinor, 0);
  assert.equal(result.forecasts[0]?.adjustmentPending, true);
  assert.equal(result.totalUnbudgetedMinor, 0);
});

test("same-month rescheduling and a covered estimate overrun do not create review alerts", () => {
  const allocation = { id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 10_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  assert.equal(taskBudgetAdjustmentPending(task({ scheduledDate: "2026-12-16" }), [allocation]), false);
  assert.equal(taskBudgetAdjustmentPending(task({ done: true, estimatedExpenseMinor: 5_000 }), [allocation], { spendByMonth: { "2026-12": 10_000 } }), false,
    "actual execution can exceed the original estimate while the historical budget portion fully covers it");
});

test("a real stale-month remainder stays reviewable while settled historical coverage does not", () => {
  const moved = task({ scheduledDate: "2027-01-05" });
  const allocation = { id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 10_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  assert.equal(taskBudgetAdjustmentPending(moved, [allocation], { spendByMonth: { "2026-12": 4_000 } }), true);
  assert.equal(taskBudgetAdjustmentPending(moved, [allocation], { spendByMonth: { "2026-12": 10_000 } }), false);
});

test("an explicit review marker survives unrelated edits until the review action resolves it", () => {
  const taskWithReview = task({ expenseAdjustmentPending: true });
  const allocation = { id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 10_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  assert.equal(taskBudgetAdjustmentPending(taskWithReview, [allocation], { deriveFromLinks: false }), true);
  assert.equal(taskBudgetAdjustmentPending({ ...taskWithReview, expenseAdjustmentPending: false }, [allocation], { deriveFromLinks: false }), false);
});

test("monthless tasks remain in a separate pool and consider explicit linked allocations", () => {
  const result = deriveTaskForecasts({
    tasks: [task({ scheduledDate: "" })], taskSpend: {}, taskSpendByMonth: {},
    allocations: [{ id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 2000, month: "2027-01", categoryId: "cat-a", conceptId: "concept-a" }],
  });
  assert.equal(result.forecasts[0]?.month, null);
  assert.equal(result.totalUnbudgetedMinor, 8000);
});

test("monthless estimates stay out of monthly budget forecasts until the task is scheduled", () => {
  const unplanned = task({ id: "unplanned", scheduledDate: "" });
  const unplannedPool = deriveTaskForecasts({ tasks: [unplanned], taskSpend: {}, taskSpendByMonth: {}, allocations: [] });
  const decemberBeforeScheduling = deriveTaskForecasts({ tasks: [unplanned], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2026-12" });
  const scheduled = { ...unplanned, scheduledDate: "2026-12-12" };
  const decemberAfterScheduling = deriveTaskForecasts({ tasks: [scheduled], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2026-12" });
  const januaryAfterScheduling = deriveTaskForecasts({ tasks: [scheduled], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2027-01" });

  assert.equal(unplannedPool.forecasts[0]?.month, null, "the planning selector can still surface an estimate with no date");
  assert.equal(decemberBeforeScheduling.forecasts.length, 0, "an undated task cannot be counted in December");
  assert.equal(decemberAfterScheduling.forecasts[0]?.month, "2026-12");
  assert.equal(decemberAfterScheduling.totalUnbudgetedMinor, 10000);
  assert.equal(januaryAfterScheduling.forecasts.length, 0, "the scheduled task is excluded from other months");
});

test("forecasts are independent by task ID, regardless of hierarchy or shared concept", () => {
  const parent = task({ id: "parent", parentId: null, estimatedExpenseMinor: 10000 });
  const child = task({ id: "child", parentId: "parent", estimatedExpenseMinor: 10000 });
  const result = deriveTaskForecasts({ tasks: [parent, child], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2026-12" });
  assert.equal(result.totalUnbudgetedMinor, 20000);
  assert.equal(result.forecasts.length, 2);
});

test("scheduling a pending task moves its estimate between months without reducing calendar availability", () => {
  const pending = task({ id: "paint", title: "Comprar pintura", scheduledDate: "2026-12-12", estimatedExpenseMinor: 1_400_000 });
  const december = deriveTaskForecasts({ tasks: [pending], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2026-12" });
  const january = deriveTaskForecasts({ tasks: [{ ...pending, scheduledDate: "2027-01-05" }], taskSpend: {}, taskSpendByMonth: {}, allocations: [], month: "2027-01" });
  assert.equal(december.totalUnbudgetedMinor, 1_400_000);
  assert.equal(january.totalUnbudgetedMinor, 1_400_000);

  const finance = structuredClone(emptyFinance);
  finance.accounts = [{ id: "synthetic-account", name: "Synthetic", type: "bank", bankName: "", currency: "DOP",
    openingBalanceMinor: 5_000_000, openingBalanceDate: "2026-12-01", archived: false, balanceMinor: 5_000_000,
    createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z" }];
  finance.settings = { ...finance.settings, safetyBufferMinor: 300_000, updatedAt: "2026-12-01T10:00:00.000Z" };
  const calendar = calculateFinanceAvailabilityAtDate(finance, "2026-12-12", true, "2026-12-12");
  assert.equal(calendar.status, "available");
  assert.equal(calendar.uncommittedMinor, 4_700_000, "The RD$14,000 estimate stays outside balances and commitments.");
});

test("the shared task finance summary attributes only allocations linked to the task", () => {
  const linked = { id: "link-task", taskId: "task-1", budgetId: "budget-linked", amountMinor: 700_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a", spaceId: null };
  const unrelated = { id: "link-other", taskId: "other-task", budgetId: "budget-same-concept", amountMinor: 250_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a", spaceId: null };
  const result = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 700_000 }), allocations: [linked, unrelated], taskSpendMinor: 0, taskSpendByMonth: { "task-1|2026-12": 0 } });
  assert.equal(result.availability, "available");
  assert.equal(result.period, "2026-12");
  assert.equal(result.estimateMinor, 700_000);
  assert.equal(result.assignedEligibleMinor, 700_000);
  assert.equal(result.effectiveCoveredMinor, 700_000);
  assert.equal(result.executedMinor, 0);
  assert.equal(result.budgetRemainderMinor, 700_000);
  assert.equal(result.uncoveredEstimateMinor, 0);
  assert.equal(result.coverageStatus, "covered");
  assert.equal(result.allocations.length, 1);
});

test("an explicitly linked category-wide base budget covers a task concept without concept-based false mismatch", () => {
  const result = deriveTaskFinancialSummary({
    task: task({ estimatedExpenseMinor: 6000, expenseCategoryId: "cat-a", expenseConceptId: "concept-a" }),
    allocations: [{ id: "base-link", taskId: "task-1", budgetId: "category-base", amountMinor: 6500, month: "2026-12", categoryId: "cat-a", conceptId: null, allocationType: "base" }],
    taskSpendMinor: 6500,
    taskSpendByMonth: { "task-1|2026-12": 6500 },
  });
  assert.equal(result.assignedEligibleMinor, 6500);
  assert.equal(result.deviationMinor, 500, "the confirmed expense exceeded the estimate");
  assert.equal(result.uncoveredExecutedMinor, 0, "the base allocation fully covers the actual expense");
  assert.equal(result.review.status, "clear", "an estimate variance does not imply a coverage shortfall");
  assert.deepEqual(result.allocations, [{ allocationId: "base-link", budgetId: "category-base", month: "2026-12", amountMinor: 6500, allocationType: "base", eligible: true, reason: null }]);
});

test("the shared task finance summary distinguishes unknown, explicit zero, partial, complete and over-estimate cases", () => {
  const link = { id: "link-1", taskId: "task-1", budgetId: "budget-1", amountMinor: 4_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a", spaceId: null };
  const partial = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 10_000 }), allocations: [link], taskSpendMinor: 2_000, taskSpendByMonth: { "task-1|2026-12": 2_000 } });
  assert.equal(partial.assignedEligibleMinor, 4_000);
  assert.equal(partial.budgetRemainderMinor, 2_000);
  assert.equal(partial.estimatedRemainderMinor, 8_000);
  assert.equal(partial.effectiveCoveredMinor, 2_000);
  assert.equal(partial.uncoveredEstimateMinor, 6_000);
  assert.equal(partial.deviationMinor, -8_000);
  assert.equal(partial.coverageStatus, "partial");

  const zero = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 0 }), allocations: [], taskSpendMinor: 0, taskSpendByMonth: {} });
  assert.equal(zero.estimateMinor, 0);
  assert.equal(zero.coverageStatus, "zero_estimate");
  assert.equal(zero.assignedEligibleMinor, 0);
  const unknown = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: null }), allocations: [], taskSpendMinor: 0, taskSpendByMonth: {} });
  assert.equal(unknown.coverageStatus, "not_estimated");
  assert.equal(unknown.uncoveredEstimateMinor, null);

  const over = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 7_000 }), allocations: [link], taskSpendMinor: 8_000, taskSpendByMonth: { "task-1|2026-12": 8_000 } });
  assert.equal(over.deviationMinor, 1_000);
  assert.equal(over.coverageStatus, "over_estimate");
  assert.equal(over.estimatedRemainderMinor, 0);
  assert.equal(over.uncoveredEstimateMinor, 0);
  assert.equal(over.uncoveredExecutedMinor, 4_000, "the positive estimate deviation is separated from the actual 4,000 uncovered spend");
  assert.equal(over.review.status, "pending");

  const overButCovered = deriveTaskFinancialSummary({
    task: task({ estimatedExpenseMinor: 7_000 }),
    allocations: [{ ...link, amountMinor: 8_000 }],
    taskSpendMinor: 8_000,
    taskSpendByMonth: { "task-1|2026-12": 8_000 },
  });
  assert.equal(overButCovered.deviationMinor, 1_000);
  assert.equal(overButCovered.uncoveredExecutedMinor, 0);
  assert.equal(overButCovered.review.status, "clear", "an estimate overrun with full actual coverage does not request more budget");

  const noEstimateWithUncoveredSpend = deriveTaskFinancialSummary({
    task: task({ estimatedExpenseMinor: null }), allocations: [], taskSpendMinor: 3_000,
    taskSpendByMonth: { "task-1|2026-12": 3_000 },
  });
  assert.equal(noEstimateWithUncoveredSpend.estimateMinor, null);
  assert.equal(noEstimateWithUncoveredSpend.uncoveredEstimateMinor, null);
  assert.equal(noEstimateWithUncoveredSpend.uncoveredExecutedMinor, 3_000);
  assert.equal(noEstimateWithUncoveredSpend.review.status, "pending");
});

test("the shared task finance summary excludes mismatched periods and keeps unknown distinct from zero", () => {
  const result = deriveTaskFinancialSummary({
    task: task({ estimatedExpenseMinor: 9_000, scheduledDate: "2027-01-05" }),
    allocations: [{ id: "stale", taskId: "task-1", budgetId: "budget-1", amountMinor: 9_000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a", spaceId: null }],
    taskSpendMinor: 0, taskSpendByMonth: { "task-1|2026-12": 0 },
  });
  assert.equal(result.assignedEligibleMinor, 0);
  assert.equal(result.effectiveCoveredMinor, 0);
  assert.equal(result.uncoveredEstimateMinor, 9_000);
  assert.equal(result.review.status, "pending");
  assert.match(result.review.reason || "", /otro período/);

  const unavailable = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 0 }), allocations: [], taskSpendMinor: 0, taskSpendByMonth: {}, financeAvailable: false });
  assert.equal(unavailable.availability, "unknown");
  assert.equal(unavailable.estimateMinor, 0);
  assert.equal(unavailable.assignedEligibleMinor, null);
  const denied = deriveTaskFinancialSummary({ task: task(), allocations: [], taskSpendMinor: 0, taskSpendByMonth: {}, authorized: false });
  assert.equal(denied.availability, "not_authorized");
  assert.equal(denied.estimateMinor, null);
});

test("execution coverage is historical by month and remains separate from estimate deviation", () => {
  const historical = { id: "history-link", taskId: "task-1", budgetId: "history-budget", amountMinor: 4_000, month: "2026-11", categoryId: "cat-a", conceptId: "concept-a", spaceId: null };
  const result = deriveTaskFinancialSummary({
    task: task({ scheduledDate: "2026-12-10", estimatedExpenseMinor: 7_000 }),
    allocations: [historical], taskSpendMinor: 12_000,
    taskSpendByMonth: { "task-1|2026-11": 5_000, "task-1|2026-12": 7_000 },
  });
  assert.equal(result.deviationMinor, 5_000);
  assert.equal(result.uncoveredExecutedMinor, 8_000);
  assert.deepEqual(result.executionCoverageByMonth, [
    { month: "2026-11", executedMinor: 5_000, assignedMinor: 4_000, uncoveredMinor: 1_000 },
    { month: "2026-12", executedMinor: 7_000, assignedMinor: 0, uncoveredMinor: 7_000 },
  ]);
});

test("a zero estimate keeps its zero meaning when confirmed spend has no coverage", () => {
  const result = deriveTaskFinancialSummary({ task: task({ estimatedExpenseMinor: 0 }), allocations: [], taskSpendMinor: 1_500, taskSpendByMonth: { "task-1|2026-12": 1_500 } });
  assert.equal(result.estimateMinor, 0);
  assert.equal(result.deviationMinor, 1_500);
  assert.equal(result.uncoveredExecutedMinor, 1_500);
  assert.equal(result.review.status, "pending");
});

test("actual-only task coverage appears in its historical budget month, outside forecast totals", () => {
  const result = deriveTaskForecasts({
    tasks: [task({ estimatedExpenseMinor: null, scheduledDate: "2027-01-05" })],
    taskSpend: { "task-1": 3_000 }, taskSpendByMonth: { "task-1|2026-12": 3_000 }, allocations: [], month: "2026-12",
  });
  assert.equal(result.forecasts.length, 1);
  assert.equal(result.forecasts[0]?.month, "2027-01");
  assert.equal(result.forecasts[0]?.estimateMinor, null);
  assert.equal(result.forecasts[0]?.uncoveredExecutedMinor, 3_000);
  assert.equal(result.totalUnbudgetedMinor, 0);
});

test("a closed task with valid unused coverage does not require reconciliation", () => {
  const allocation = { id: "link", taskId: "task-1", budgetId: "budget", amountMinor: 14000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  const result = deriveTaskForecasts({ tasks: [task({ done: true, estimatedExpenseMinor: 14000 })], taskSpend: { "task-1": 13200 }, taskSpendByMonth: { "task-1|2026-12": 13200 }, allocations: [allocation], month: "2026-12" });
  assert.equal(result.forecasts.length, 0);
  const summary = deriveTaskFinancialSummary({ task: task({ done: true, estimatedExpenseMinor: 14000 }), allocations: [allocation], taskSpendMinor: 13200, taskSpendByMonth: { "task-1|2026-12": 13200 } });
  assert.equal(summary.budgetRemainderMinor, 800);
  assert.equal(summary.estimatedRemainderMinor, 0);
  assert.equal(summary.uncoveredEstimateMinor, 0);
  assert.equal(summary.coverageStatus, "covered");
  assert.equal(summary.review.status, "clear");
});
test("closed tasks still flag uncovered execution and explicit or stale reviews", () => {
  const allocation = { id: "link", taskId: "task-1", budgetId: "budget", amountMinor: 14000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  const summary = deriveTaskFinancialSummary({ task: task({ done: true }), allocations: [allocation], taskSpendMinor: 15000, taskSpendByMonth: { "task-1|2026-12": 15000 } });
  assert.equal(summary.uncoveredExecutedMinor, 1000);
  assert.equal(summary.review.status, "pending");
  assert.equal(taskBudgetAdjustmentPending(task({ done: true, expenseAdjustmentPending: true }), [allocation]), true);
  assert.equal(taskBudgetAdjustmentPending(task({ done: true, scheduledDate: "2027-01-02" }), [allocation], { spendByMonth: { "2026-12": 13200 } }), true);
});

test("fully spent linked coverage remains covered in the task summary", () => {
  const allocation = { id: "link", taskId: "task-1", budgetId: "budget", amountMinor: 14000, month: "2026-12", categoryId: "cat-a", conceptId: "concept-a" };
  const summary = deriveTaskFinancialSummary({
    task: task({ done: true, estimatedExpenseMinor: 14000 }),
    allocations: [allocation], taskSpendMinor: 14000, taskSpendByMonth: { "task-1|2026-12": 14000 },
  });
  assert.equal(summary.effectiveCoveredMinor, 0);
  assert.equal(summary.coverageStatus, "covered");
  assert.equal(summary.review.status, "clear");
});
