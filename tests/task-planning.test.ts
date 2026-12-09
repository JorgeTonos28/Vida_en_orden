import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "../lib/app-types.ts";
import { buildTaskScheduleTree, effectiveTaskContext, tasksWithPendingExpenseEstimate, validateTaskSchedule } from "../lib/task-planning.ts";

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, parentId: null, title: id, description: "", priority: "P+", effort: "media", owner: "",
  areaId: null, projectId: null, startDate: "", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: "",
  createdAt: null, updatedAt: "2026-12-01", completedAt: null, done: false, archived: false, estimate: null,
  estimatedExpenseMinor: null, expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false,
  actual: null, dependencies: [], tags: [], risk: "", order: 0, ...patch,
});

test("schedule tree preserves three levels and excludes completed and archived candidates", () => {
  const tasks = [
    task("mother", { title: "Reparar cocina", order: 1 }),
    task("daughter", { parentId: "mother", title: "Comprar materiales", order: 2 }),
    task("granddaughter", { parentId: "daughter", title: "Cotizar pintura", order: 3 }),
    task("completed", { parentId: "mother", done: true }),
    task("archived", { parentId: "mother", archived: true }),
  ];
  const tree = buildTaskScheduleTree(tasks);
  assert.equal(tree.length, 1);
  assert.equal(tree[0]?.task.id, "mother");
  assert.equal(tree[0]?.children[0]?.task.id, "daughter");
  assert.equal(tree[0]?.children[0]?.children[0]?.task.id, "granddaughter");
  assert.deepEqual(tree[0]?.children.map((node) => node.task.id), ["daughter"]);
});

test("an open mother remains visible while done children are excluded and pending descendants retain hidden ancestry", () => {
  const tasks = [
    task("mother", { title: "Proyecto pendiente" }),
    task("done-child", { parentId: "mother", title: "Hija completada", done: true }),
    task("open-grandchild", { parentId: "done-child", title: "Tarea reabierta" }),
  ];
  const tree = buildTaskScheduleTree(tasks);
  assert.equal(tree[0]?.task.id, "mother");
  assert.equal(tree[0]?.children[0]?.task.id, "open-grandchild");
  assert.deepEqual(tree[0]?.children[0]?.hiddenAncestorTitles, ["Hija completada"]);
});

test("tree search matches project context and keeps the parent path to the matching task", () => {
  const tasks = [task("mother", { title: "Casa" }), task("child", { parentId: "mother", title: "Pintar pared" })];
  const context = new Map([["child", "Hogar Proyecto Sala"]]);
  const tree = buildTaskScheduleTree(tasks, "proyecto sala", context);
  assert.equal(tree[0]?.task.id, "mother");
  assert.equal(tree[0]?.children[0]?.task.id, "child");
});

test("area and project labels inherit from ancestors without changing task IDs", () => {
  const tasks = [
    task("mother", { areaId: "area", projectId: "project" }),
    task("child", { parentId: "mother", areaId: null, projectId: null }),
  ];
  assert.deepEqual(effectiveTaskContext(tasks, tasks[1]!), { areaId: "area", projectId: "project" });
  assert.equal(tasks[1]?.areaId, null);
  assert.equal(tasks[1]?.projectId, null);
});

test("cost summary contains dated and undated pending estimates but excludes completed and archived tasks", () => {
  const tasks = [
    task("unscheduled", { title: "Pintura", estimatedExpenseMinor: 140_000 }),
    task("scheduled", { title: "Pintor", scheduledDate: "2026-12-12", estimatedExpenseMinor: 90_000 }),
    task("done", { estimatedExpenseMinor: 10_000, done: true }),
    task("archived", { estimatedExpenseMinor: 20_000, archived: true }),
    task("effort-only", { estimate: 12, estimatedExpenseMinor: null }),
  ];
  assert.deepEqual(tasksWithPendingExpenseEstimate(tasks).map((item) => item.id), ["scheduled", "unscheduled"]);
  assert.deepEqual(tasksWithPendingExpenseEstimate(tasks, "pintor").map((item) => item.id), ["scheduled"]);
});

test("reprogramming checks date limits and dependency chronology without changing task data", () => {
  const predecessor = task("predecessor", { scheduledDate: "2026-12-18" });
  const dependent = task("dependent", { title: "Pintar", startDate: "2026-12-01", dueDate: "2026-12-31", dependencies: ["predecessor"] });
  const before = structuredClone(dependent);
  const blocked = validateTaskSchedule([predecessor, dependent], "dependent", "2026-12-10");
  assert.ok(blocked.blockers.some((message) => message.includes("dependencia")));
  const allowed = validateTaskSchedule([predecessor, dependent], "dependent", "2026-12-20");
  assert.equal(allowed.blockers.length, 0);
  assert.deepEqual(dependent, before);
});

test("same-day or undated open dependencies are disclosed as warnings", () => {
  const sameDay = task("same-day", { scheduledDate: "2026-12-12" });
  const undated = task("undated");
  const dependent = task("dependent", { dependencies: ["same-day", "undated"] });
  const result = validateTaskSchedule([sameDay, undated, dependent], "dependent", "2026-12-12");
  assert.equal(result.blockers.length, 0);
  assert.equal(result.warnings.length, 2);
});

test("invalid calendar days are rejected instead of normalized", () => {
  const child = task("child", { title: "Child" });
  const result = validateTaskSchedule([child], child.id, "2026-02-30");
  assert.ok(result.blockers.some((message) => /fecha seleccionada no es válida/i.test(message)));
});
