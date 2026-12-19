import test from "node:test";
import assert from "node:assert/strict";
import { deriveTaskForecasts, taskBudgetAdjustmentPending } from "../lib/task-financial-planning.ts";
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
