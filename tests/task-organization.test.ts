import test from "node:test";
import assert from "node:assert/strict";
import { defaultTaskOrganizationConfig, normalizeTaskOrganizationConfig, organizeTaskTree, type OrganizationProfile } from "../lib/task-organization.ts";
import type { Task } from "../lib/app-types.ts";

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, parentId: null, title: id, description: "", priority: "P", effort: "media", owner: "", areaId: null, projectId: null,
  startDate: "2026-12-01", scheduledDate: "2026-12-20", scheduledStartTime: "", scheduledEndTime: "", dueDate: "2026-12-31",
  createdAt: null, updatedAt: "2026-12-01", completedAt: null, done: false, archived: false, estimate: null, estimatedExpenseMinor: null,
  expenseCategoryId: null, expenseConceptId: null, financeSpaceId: null, expenseAdjustmentPending: false, actual: null, dependencies: [], tags: [], risk: "", order: 0,
  ...patch,
});

test("strict mode is lexicographic and keeps unknown placement explicit", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.strict[0]);
  profile.layers = [
    { id: "priority", field: "priority", active: true, direction: "asc", unknown: "last" },
    { id: "cost", field: "estimated_cost", active: true, direction: "desc", unknown: "last" },
    { id: "manual", field: "manual_order", active: true, direction: "asc", unknown: "last" },
  ];
  const tasks = [task("late", { priority: "P", estimatedExpenseMinor: 10_000, order: 0 }), task("cheap", { priority: "P", estimatedExpenseMinor: 20_000, order: 2 }), task("unknown", { priority: "P", estimatedExpenseMinor: null, order: 1 }), task("top", { priority: "P+++", order: 9 })];
  const result = organizeTaskTree({ tasks, profile, mode: "strict", today: "2026-12-20", financialAvailable: true });
  assert.deepEqual(result.map((entry) => entry.task.id), ["top", "cheap", "late", "unknown"]);
  assert.match(result[0].reason, /lexicográfico/);
});

test("the sorter applies at every sibling level without flattening the tree", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.strict[0]);
  profile.layers = [{ id: "priority", field: "priority", active: true, direction: "asc", unknown: "last" }];
  const tasks = [
    task("root-b", { priority: "P+", order: 0 }), task("root-a", { priority: "P+++", order: 1 }),
    task("child-low", { parentId: "root-a", priority: "NP+", order: 0 }), task("child-high", { parentId: "root-a", priority: "P++", order: 1 }),
    task("grandchild", { parentId: "child-low", priority: "P+++", order: 0 }),
  ];
  const tree = organizeTaskTree({ tasks, profile, mode: "strict", today: "2026-12-20" });
  assert.deepEqual(tree.map((entry) => entry.task.id), ["root-a", "root-b"]);
  assert.deepEqual(tree[0].children.map((entry) => entry.task.id), ["child-high", "child-low"]);
  assert.equal(tree[0].children[1].children[0]?.task.id, "grandchild");
  assert.equal(tree[0].metrics.descendantCount, 3);
  assert.equal(tree[0].metrics.directChildCount, 2);
  assert.equal(tree[0].metrics.pendingDescendantCount, 3);
});

test("next actions separates executable, unknown, future and blocked tasks without scoring", () => {
  const profile: OrganizationProfile = { ...structuredClone(defaultTaskOrganizationConfig().profiles.next_actions[0]), layers: [], viabilityOrder: ["executable", "unknown", "deferred", "blocked", "completed"] };
  const tasks = [
    task("blocked", { dependencies: ["unfinished"] }), task("unfinished", { done: false, order: 4 }),
    task("future", { startDate: "2027-01-02", order: 3 }), task("unknown", { scheduledDate: "", startDate: "", order: 2 }),
    task("ready", { order: 1 }), task("done", { done: true, order: 0 }),
  ];
  const result = organizeTaskTree({ tasks, profile, mode: "next_actions", today: "2026-12-20" });
  assert.deepEqual(result.map((entry) => entry.task.id), ["ready", "unfinished", "unknown", "future", "blocked", "done"]);
  assert.equal(result.find((entry) => entry.task.id === "unknown")?.metrics.viability, "unknown");
  assert.equal(result.find((entry) => entry.task.id === "blocked")?.metrics.viability, "blocked");
  assert.match(result.find((entry) => entry.task.id === "blocked")?.reason || "", /dependencia/);
});

test("an unknown estimate is not treated as free, while zero remains a known amount when financial sorting is enabled", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.strict[0]);
  profile.layers = [{ id: "cost", field: "estimated_cost", active: true, direction: "asc", unknown: "last" }];
  const result = organizeTaskTree({ tasks: [task("unknown"), task("zero", { estimatedExpenseMinor: 0 }), task("paid", { estimatedExpenseMinor: 500 })], profile, mode: "strict", today: "2026-12-20", financialAvailable: true });
  assert.deepEqual(result.map((entry) => entry.task.id), ["zero", "paid", "unknown"]);
});

test("next actions keeps missing or inaccessible configured cost as unknown, never zero or executable", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.next_actions[0]);
  profile.layers = [{ id: "cost", field: "estimated_cost", active: true, direction: "asc", unknown: "last" }];
  const tasks = [task("unknown"), task("zero", { estimatedExpenseMinor: 0 })];
  const available = organizeTaskTree({ tasks, profile, mode: "next_actions", today: "2026-12-20", financialAvailable: true });
  assert.equal(available.find((entry) => entry.task.id === "unknown")?.metrics.viability, "unknown");
  assert.equal(available.find((entry) => entry.task.id === "zero")?.metrics.viability, "executable");
  const inaccessible = organizeTaskTree({ tasks, profile, mode: "next_actions", today: "2026-12-20", financialAvailable: false });
  assert.ok(inaccessible.every((entry) => entry.metrics.viability === "unknown"));
});

test("profiles and favorites normalize safely and remain independent by mode", () => {
  const config = defaultTaskOrganizationConfig();
  config.profiles.strict[0].name = "Mi prioridad";
  config.profiles.next_actions[0].filter.areaIds = ["area-a"];
  config.favorites.projectIds = ["project-a", "project-a", ""];
  const normalized = normalizeTaskOrganizationConfig(config);
  assert.equal(normalized.profiles.strict[0].name, "Mi prioridad");
  assert.deepEqual(normalized.profiles.next_actions[0].filter.areaIds, ["area-a"]);
  assert.deepEqual(normalized.favorites.projectIds, ["project-a"]);
  assert.notEqual(normalized.profiles.strict[0].id, normalized.profiles.next_actions[0].id);
  assert.equal(normalizeTaskOrganizationConfig({ activeMode: "not-a-mode" }).activeMode, "strict");
});

test("default profiles use stable, non-random layer IDs safe during Worker module initialization", () => {
  const first = defaultTaskOrganizationConfig();
  const second = defaultTaskOrganizationConfig();
  assert.deepEqual(first.profiles, second.profiles);
  for (const profiles of Object.values(first.profiles)) {
    for (const profile of profiles) assert.equal(new Set(profile.layers.map((item) => item.id)).size, profile.layers.length);
  }
});

test("counts direct children and every descendant by pending, executable, blocked, deferred, unknown and completed state", () => {
  const profile: OrganizationProfile = { ...structuredClone(defaultTaskOrganizationConfig().profiles.next_actions[0]), layers: [], viabilityOrder: ["executable", "unknown", "deferred", "blocked", "completed"] };
  const tasks = [
    task("parent"),
    task("ready-child", { parentId: "parent" }),
    task("blocked-child", { parentId: "parent", dependencies: ["ready-child"] }),
    task("deferred-child", { parentId: "parent", startDate: "2027-01-02" }),
    task("unknown-grandchild", { parentId: "ready-child", effort: "", scheduledDate: "" }),
    task("done-child", { parentId: "parent", done: true }),
  ];
  const root = organizeTaskTree({ tasks, profile, mode: "next_actions", today: "2026-12-20" })[0];
  assert.equal(root.metrics.directChildCount, 4);
  assert.equal(root.metrics.descendantCount, 5);
  assert.equal(root.metrics.pendingDescendantCount, 4);
  assert.equal(root.metrics.completedDescendantCount, 1);
  assert.equal(root.metrics.executableDescendantCount, 1);
  assert.equal(root.metrics.blockedDescendantCount, 1);
  assert.equal(root.metrics.deferredDescendantCount, 1);
  assert.equal(root.metrics.unknownDescendantCount, 1);
  assert.equal(root.metrics.pendingWorkload, 4);
});

test("keeps active children visible if the UI omits an archived parent and rejects cycles", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.strict[0]);
  const tree = organizeTaskTree({ tasks: [task("orphan", { parentId: "archived-parent" }), task("grandchild", { parentId: "orphan" })], profile, mode: "strict", today: "2026-12-20" });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].task.id, "orphan");
  assert.equal(tree[0].children[0]?.task.id, "grandchild");
  assert.throws(() => organizeTaskTree({ tasks: [task("cycle-a", { parentId: "cycle-b" }), task("cycle-b", { parentId: "cycle-a" })], profile, mode: "strict", today: "2026-12-20" }), /ciclo/);
});

test("separate unknown values remain grouped at the end and continue to later layers", () => {
  const profile = structuredClone(defaultTaskOrganizationConfig().profiles.strict[0]);
  profile.layers = [
    { id: "cost", field: "estimated_cost", active: true, direction: "asc", unknown: "separate" },
    { id: "priority", field: "priority", active: true, direction: "asc", unknown: "last" },
  ];
  const tasks = [task("unknown-low", { estimatedExpenseMinor: null, priority: "P+" }), task("unknown-high", { estimatedExpenseMinor: null, priority: "P+++" }), task("known", { estimatedExpenseMinor: 0 })];
  const tree = organizeTaskTree({ tasks, profile, mode: "strict", today: "2026-12-20", financialAvailable: true });
  assert.deepEqual(tree.map((entry) => entry.task.id), ["known", "unknown-high", "unknown-low"]);
});
