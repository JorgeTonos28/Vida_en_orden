import test from "node:test";
import assert from "node:assert/strict";
import { emptyData, type AppData, type CalendarEvent, type FinanceObligation, type FinanceOccurrence, type Task } from "../lib/app-types.ts";
import type { NotificationSettings, ReminderRule } from "../lib/notifications/model.ts";
import { applyQuietHours, dueNotifications, effectiveRules, eventOccurrences, localTimeToEpoch } from "../lib/notifications/schedule.ts";
import { ensureNotificationSettings, sweepDueNotifications } from "../lib/notifications/store.ts";
import { handleNotificationRequest } from "../lib/notifications/http.ts";
import { testDatabase } from "./helpers/d1.ts";

const origin = "https://vida.example.test";
const owner = { userId: "synthetic-owner", email: "owner@example.test" };
const ownerPolicy = { ownerUserId: owner.userId, ownerEmail: owner.email };
const identity = { "oai-authenticated-user-id": owner.userId, "oai-authenticated-user-email": owner.email };
const DAY = 86_400_000;
const at = (value: string) => Date.parse(value);
function task(overrides: Partial<Task> = {}): Task {
  return { id: "task-1", parentId: null, title: "Synthetic task", description: "", priority: "P", effort: "media", owner: "", areaId: null, projectId: null,
    startDate: "", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: "", createdAt: null, updatedAt: "2026-12-01", completedAt: null,
    done: false, archived: false, estimate: null, estimatedExpenseMinor: null, expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false,
    actual: null, tags: [], risk: "", order: 0, ...overrides };
}
function dataWithTask(value: Task): AppData { return { ...structuredClone(emptyData), tasks: [value] }; }
function budgetConceptData(conceptSpent: number, categorySpent = 0, includeAllocation = true): AppData {
  const base = structuredClone(emptyData), categoryId = "cat-1", conceptId = "concept-1", month = "2026-12";
  return { ...base, finance: { ...base.finance,
    budgets: [{ id: "budget-1", month, categoryId, manualAssignedMinor: 10_000, manualBaseMinor: 10_000, manualAdditionalMinor: 0, obligationPlannedMinor: 0, effectiveAssignedMinor: 10_000, spentMinor: categorySpent, goalAllocatedMinor: 0, remainingMinor: 10_000 - categorySpent }],
    budgetAllocations: includeAllocation ? [{ id: "allocation-1", month, categoryId, assignedMinor: 10_000, concept: "Synthetic concept", conceptId, sourceTaskId: null, allocationType: "base" }] : [],
    concepts: [{ id: conceptId, concept: "Synthetic concept", active: true }] as never,
    conceptCategories: [{ id: "relation-1", categoryId, conceptId, active: true }] as never,
    transactions: (conceptSpent > 0 ? [{ id: "expense-1", type: "expense", amountMinor: conceptSpent, feeMinor: 0, feeCategoryId: null, rechargeTaxMinor: 0, categoryId, conceptId, detail: "synthetic", status: "confirmed", occurredOn: "2026-12-10", obligationOccurrenceId: null }] : []) as never,
  } } as AppData;
}
function settings(now: number): NotificationSettings {
  return { internalEnabled: true, timezone: "America/Santo_Domingo", allDayAlertTime: "09:00", quietStart: null, quietEnd: null,
    dailySummaryEnabled: false, dailySummaryTime: "08:00", weeklySummaryEnabled: false, weeklySummaryWeekday: 1, weeklySummaryTime: "08:00", activatedAt: now - 30 * DAY, updatedAt: now };
}
function trackD1Requests(database: D1Database) {
  let requests = 0;
  const wrapStatement = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
    get(target, property) {
      if (property === "bind") return (...values: unknown[]) => wrapStatement(target.bind(...values));
      if (["first", "all", "run", "raw"].includes(String(property))) return (...args: unknown[]) => {
        requests += 1;
        return (target[property as keyof D1PreparedStatement] as (...values: unknown[]) => unknown)(...args);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1PreparedStatement;
  const tracked = new Proxy(database, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => wrapStatement(target.prepare(sql));
      if (property === "batch") return (statements: D1PreparedStatement[]) => {
        requests += 1;
        return target.batch(statements);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1Database;
  return { database: tracked, requests: () => requests };
}
function reminder(offsetMinutes: number, overrides: Partial<ReminderRule> = {}): ReminderRule {
  const scopeKey = "record:task:task-1:scheduled::";
  return { id: `rule-${offsetMinutes}`, ruleKey: `${scopeKey}:scheduled:${offsetMinutes}:{}`, scopeType: "record", scopeKey, module: "tasks", noticeType: "scheduled",
    entityType: "task", entityId: "task-1", occurrenceKey: null, periodKey: null, anchor: "scheduled", offsetMinutes, alertTime: null,
    internalMode: "inherit", enabled: true, condition: {}, ...overrides };
}
async function persistRule(database: D1Database, rule: ReminderRule) {
  await database.prepare("INSERT INTO notification_rules(id,owner_id,rule_key,scope_type,scope_key,module,notice_type,entity_type,entity_id,occurrence_key,period_key,anchor,offset_minutes,alert_time,internal_mode,enabled,condition_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(rule.id, owner.userId, rule.ruleKey, rule.scopeType, rule.scopeKey, rule.module, rule.noticeType, rule.entityType, rule.entityId, rule.occurrenceKey, rule.periodKey, rule.anchor, rule.offsetMinutes, rule.alertTime, rule.internalMode, Number(rule.enabled), JSON.stringify(rule.condition), 1, 1).run();
}
function obligationData(dueDate = "2026-12-10"): AppData {
  const base = structuredClone(emptyData);
  const obligation: FinanceObligation = { id: "obl-1", title: "Synthetic obligation", concept: "", kind: "expense", expectedAmountMinor: 1000, reservedMinor: 0,
    accountId: null, categoryId: null, frequency: "monthly", coveredByBudget: false, reserveMonth: "", incomePaymentMode: "fixed", expensePaymentMode: "fixed",
    incomeReliable: null, nextDueDate: dueDate, active: true, stoppedFromMonth: null };
  const occurrence: FinanceOccurrence = { id: "occ-1", obligationId: obligation.id, dueDate, expectedMinor: 1000, paidMinor: 0, status: "pending", transactionId: null };
  return { ...base, finance: { ...base.finance, obligations: [obligation], occurrences: [occurrence] } };
}
function cookies(response: Response) { return response.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; "); }
async function body<T>(response: Response) { return await response.json() as T; }
function noticeRequest(dependencies: Parameters<typeof handleNotificationRequest>[1], action: unknown, cookie: string, csrf: string) {
  return handleNotificationRequest(new Request(`${origin}/api/notifications`, { method: "POST", headers: { ...identity, origin, "content-type": "application/json", cookie, "x-veo-notification-csrf": csrf }, body: JSON.stringify(action) }), dependencies);
}

test("coexisting reminders remain idempotent across catch-up evaluations", () => {
  const value = dataWithTask(task({ scheduledDate: "2026-12-10", scheduledStartTime: "15:00" }));
  const rules = [reminder(4320), reminder(2880), reminder(60)];
  const checks = ["2026-12-07T19:00:00Z", "2026-12-08T19:01:00Z", "2026-12-10T18:00:00Z"].map(time => dueNotifications(value, rules, settings(at(time)), at(time)));
  assert.deepEqual(checks.map(rows => rows.length), [1, 2, 3]);
  assert.equal(new Set(checks.flatMap(rows => rows.map(row => row.eventKey))).size, 3);
  const db = testDatabase();
  return (async () => {
    try {
      for (const rule of rules) await persistRule(db.database, rule);
      const start = at("2026-12-07T19:00:00Z"), configured = { ...settings(start), activatedAt: at("2026-12-01T00:00:00Z") };
      await sweepDueNotifications(db.database, owner.userId, value, configured, start);
      await sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-08T19:01:00Z"));
      await sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-10T18:00:00Z"));
      await Promise.all([sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-10T18:01:00Z")), sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-10T18:02:00Z"))]);
      const rows = await db.database.prepare("SELECT event_key,scheduled_at,generated_at FROM notifications WHERE owner_id=?").bind(owner.userId).all<{ event_key: string; scheduled_at: number; generated_at: number }>();
      assert.equal(rows.results.length, 3);
      assert.equal(new Set(rows.results.map(row => row.event_key)).size, 3);
      assert.ok(rows.results.every(row => row.generated_at >= row.scheduled_at));
    } finally { db.close(); }
  })();
});

test("shared default reminder rules materialize one notice per record instead of collapsing same-time tasks", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    const value = { ...structuredClone(emptyData), tasks: [
      task({ id: "task-a", dueDate: "2026-12-10" }),
      task({ id: "task-b", dueDate: "2026-12-10" }),
    ] } as AppData;
    const candidates = dueNotifications(value, [], { ...settings(now), activatedAt: now - DAY }, now);
    assert.equal(candidates.length, 2);
    assert.equal(new Set(candidates.map(item => item.eventKey)).size, 2);
    await sweepDueNotifications(db.database, owner.userId, value, { ...settings(now), activatedAt: now - DAY }, now);
    const rows = await db.database.prepare("SELECT entity_id FROM notifications WHERE owner_id=? ORDER BY entity_id").bind(owner.userId).all<{ entity_id: string }>();
    assert.deepEqual(rows.results.map(row => row.entity_id), ["task-a", "task-b"]);
  } finally { db.close(); }
});

test("a late return preserves the original time and records when the notice was generated", async () => {
  const db = testDatabase(), scheduledAt = at("2026-12-10T13:00:00Z"), generatedAt = at("2026-12-12T16:00:00Z");
  try {
    const value = dataWithTask(task({ scheduledDate: "2026-12-10", scheduledStartTime: "09:00" }));
    await sweepDueNotifications(db.database, owner.userId, value, { ...settings(generatedAt), activatedAt: at("2026-12-01T00:00:00Z") }, generatedAt);
    const row = await db.database.prepare("SELECT scheduled_at,generated_at FROM notifications WHERE owner_id=?").bind(owner.userId).first<{ scheduled_at: number; generated_at: number }>();
    assert.equal(Number(row?.scheduled_at), scheduledAt);
    assert.equal(Number(row?.generated_at), generatedAt);
  } finally { db.close(); }
});

test("return catch-up coalesces missed reminders to the latest one before a future anchor", async () => {
  const db = testDatabase();
  try {
    const value = dataWithTask(task({ scheduledDate: "2026-12-10", scheduledStartTime: "15:00" }));
    const rules = [reminder(4320), reminder(2880), reminder(60)];
    for (const rule of rules) await persistRule(db.database, rule);
    const configured = { ...settings(at("2026-12-09T17:00:00Z")), activatedAt: at("2026-12-01T00:00:00Z") };
    await sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-09T17:00:00Z"));
    let rows = await db.database.prepare("SELECT event_key,scheduled_at,generated_at FROM notifications WHERE owner_id=? ORDER BY scheduled_at").bind(owner.userId).all<{ event_key: string; scheduled_at: number; generated_at: number }>();
    assert.equal(rows.results.length, 1);
    assert.equal(Number(rows.results[0].scheduled_at), at("2026-12-08T19:00:00Z"));
    assert.equal(Number(rows.results[0].generated_at), at("2026-12-09T17:00:00Z"));
    await sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-09T17:05:00Z"));
    rows = await db.database.prepare("SELECT event_key,scheduled_at,generated_at FROM notifications WHERE owner_id=? ORDER BY scheduled_at").bind(owner.userId).all<{ event_key: string; scheduled_at: number; generated_at: number }>();
    assert.equal(rows.results.length, 1);
    await sweepDueNotifications(db.database, owner.userId, value, configured, at("2026-12-10T18:00:00Z"));
    rows = await db.database.prepare("SELECT event_key,scheduled_at,generated_at FROM notifications WHERE owner_id=? ORDER BY scheduled_at").bind(owner.userId).all<{ event_key: string; scheduled_at: number; generated_at: number }>();
    assert.equal(rows.results.length, 2);
    assert.deepEqual(rows.results.map(row => Number(row.scheduled_at)), [at("2026-12-08T19:00:00Z"), at("2026-12-10T18:00:00Z")]);
  } finally { db.close(); }
});

test("pre-anchor reminders are suppressed after their anchor has passed", () => {
  const now = at("2026-12-10T15:00:00Z");
  const value = dataWithTask(task({ scheduledDate: "2026-12-08", scheduledStartTime: "15:00" }));
  const rules = [reminder(4320), reminder(2880), reminder(60), reminder(0)];
  const rows = dueNotifications(value, rules, settings(now), now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].scheduledAt, at("2026-12-08T19:00:00Z"));
});

test("returning after 30 days recovers one pertinent overdue notice but no pre-activation history", () => {
  const now = at("2026-12-10T15:00:00Z"), configured = { ...settings(now), activatedAt: at("2026-09-01T00:00:00Z") };
  const overdue = task({ id: "still-open", dueDate: "2026-10-01" });
  const estimated = task({ id: "estimated-task", title: "Compra hogar RD$1,200", description: "Estimación operativa", estimatedExpenseMinor: 120000, dueDate: "2026-11-01" });
  const preActivation = task({ id: "old-task", dueDate: "2026-08-01" });
  const base = structuredClone(emptyData);
  const data = { ...base, tasks: [overdue, estimated, preActivation], shopping: { ...base.shopping, lists: [{ id: "still-shopping", name: "Pending list", status: "open", isTemplate: false, plannedFor: "2026-10-01" }] } } as AppData;
  const full = dueNotifications(data, [], configured, now);
  assert.deepEqual(full.map(item => `${item.module}:${item.entityId}`).sort(), ["shopping:still-shopping", "tasks:estimated-task", "tasks:still-open"]);
  assert.ok(full.every(item => item.scheduledAt < now));
  const financeLocked = dueNotifications(data, [], configured, now, { financeUnlocked: false });
  assert.deepEqual(financeLocked.map(item => `${item.module}:${item.entityId}`).sort(), ["shopping:still-shopping", "tasks:estimated-task", "tasks:still-open"]);
});

test("date, completion, activation, and master-off checks suppress invalid or obsolete reminders", () => {
  const now = at("2026-12-10T15:00:00Z");
  assert.equal(dueNotifications(dataWithTask(task()), [], settings(now), now).length, 0);
  assert.equal(dueNotifications(dataWithTask(task({ scheduledDate: "2026-02-30" })), [], settings(now), now).length, 0);
  assert.equal(dueNotifications(dataWithTask(task({ scheduledDate: "2026-12-10", done: true })), [], settings(now), now).length, 0);
  assert.equal(dueNotifications(dataWithTask(task({ scheduledDate: "2026-12-10" })), [], { ...settings(now), internalEnabled: false }, now).length, 0);
  assert.equal(dueNotifications(dataWithTask(task({ scheduledDate: "2026-12-10" })), [], { ...settings(now), activatedAt: now + 1 }, now).length, 0);
});

test("changed dates produce a new key and stale active notices are cancelled", async () => {
  const db = testDatabase(), firstNow = at("2026-12-10T15:00:00Z");
  try {
    const configured = { ...settings(firstNow), activatedAt: at("2026-12-01T00:00:00Z") };
    await persistRule(db.database, reminder(1440));
    const original = dataWithTask(task({ scheduledDate: "2026-12-10", scheduledStartTime: "09:00" }));
    await sweepDueNotifications(db.database, owner.userId, original, configured, firstNow);
    const revised = dataWithTask(task({ scheduledDate: "2026-12-11", scheduledStartTime: "09:00" }));
    await sweepDueNotifications(db.database, owner.userId, revised, configured, firstNow + 1000);
    const rows = await db.database.prepare("SELECT event_key,cancelled_at FROM notifications WHERE owner_id=? ORDER BY generated_at").bind(owner.userId).all<{ event_key: string; cancelled_at: number | null }>();
    assert.equal(rows.results.length, 2);
    assert.equal(new Set(rows.results.map(row => row.event_key)).size, 2);
    assert.ok(rows.results[0].cancelled_at);
    assert.equal(rows.results[1].cancelled_at, null);
  } finally { db.close(); }
});

test("recurring events only produce valid weekly occurrences", () => {
  const event: CalendarEvent = { id: "event-1", title: "Synthetic", description: "", location: "", startDate: "2026-12-07", endDate: "2026-12-07", startTime: "15:00", endTime: "16:00", allDay: false, timezone: "America/Santo_Domingo", status: "scheduled", recurrence: "weekly", recurrenceUntil: "2026-12-28", areaId: null, projectId: null, linkedTaskId: null, notes: "" };
  assert.deepEqual(eventOccurrences(event, "2026-12-08", "2027-01-07"), ["2026-12-14", "2026-12-21", "2026-12-28"]);
  assert.deepEqual(eventOccurrences({ ...event, recurrence: "none" }, "2026-12-08", "2026-12-20"), []);
});

test("timezone conversion distinguishes standard and daylight offsets and rejects a DST gap", () => {
  assert.equal(localTimeToEpoch("2026-03-07", "09:00", "America/New_York"), at("2026-03-07T14:00:00Z"));
  assert.equal(localTimeToEpoch("2026-03-09", "09:00", "America/New_York"), at("2026-03-09T13:00:00Z"));
  assert.equal(localTimeToEpoch("2026-03-08", "02:30", "America/New_York"), null);
});

test("all-day records use an explicit alert time and quiet hours defer without changing scheduled time", () => {
  const now = at("2026-12-10T14:00:00Z"), value = dataWithTask(task({ scheduledDate: "2026-12-10" }));
  const due = dueNotifications(value, [reminder(0)], { ...settings(now), allDayAlertTime: "09:00" }, now);
  assert.equal(due[0].scheduledAt, at("2026-12-10T13:00:00Z"));
  const quietNow = at("2026-12-11T02:30:00Z");
  assert.equal(applyQuietHours(quietNow, "America/Santo_Domingo", "22:00", "07:00"), at("2026-12-11T11:00:00Z"));
});

test("an obligation series exception is inherited by its valid occurrences", () => {
  const data = obligationData();
  const seriesRule: ReminderRule = { id: "series", ruleKey: "series", scopeType: "record", scopeKey: "record:obligation:obl-1:due::", module: "obligations", noticeType: "due", entityType: "obligation", entityId: "obl-1", occurrenceKey: null, periodKey: null, anchor: "payment", offsetMinutes: 60, alertTime: null, internalMode: "on", enabled: true, condition: {} };
  const effective = effectiveRules("obligations", "due", "obligation_occurrence", "occ-1", "2026-12-10", [seriesRule], "", [{ entityType: "obligation", entityId: "obl-1" }]);
  assert.equal(effective.some(rule => rule.id === "series"), true);
  const now = at("2026-12-10T13:01:00Z");
  const due = dueNotifications(data, [seriesRule], { ...settings(now), timezone: "America/Santo_Domingo" }, now);
  assert.equal(due.some(item => item.module === "obligations" && item.entityId === "occ-1"), true);
});

test("new feature activation and summaries do not backfill previous periods", () => {
  const now = at("2026-12-10T12:00:00Z"), configured = { ...settings(now), dailySummaryEnabled: true, dailySummaryTime: "08:00", weeklySummaryEnabled: true, weeklySummaryWeekday: 4, weeklySummaryTime: "08:00" };
  const notices = dueNotifications(structuredClone(emptyData), [], configured, now);
  assert.deepEqual(notices.map(item => item.noticeType).sort(), ["daily", "weekly"]);
  assert.ok(notices.every(item => item.scheduledAt === at("2026-12-10T12:00:00Z")));
  assert.equal(dueNotifications(structuredClone(emptyData), [], { ...configured, activatedAt: now + 1 }, now).length, 0);
});

test("budget thresholds bootstrap without history, fire once per crossing, and can fire after a reset", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    const settingsRow = await ensureNotificationSettings(db.database, owner.userId, now);
    const base = { ...structuredClone(emptyData), finance: { ...structuredClone(emptyData.finance), budgets: [{ month: "2026-12", categoryId: "cat-1", effectiveAssignedMinor: 10_000, spentMinor: 5_000 } as never] } } as AppData;
    await sweepDueNotifications(db.database, owner.userId, base, settingsRow, now);
    let rows = await db.database.prepare("SELECT event_key FROM notifications WHERE owner_id=?").bind(owner.userId).all<{ event_key: string }>();
    assert.equal(rows.results.length, 0);
    const cross = (spentMinor: number) => ({ ...base, finance: { ...base.finance, budgets: [{ month: "2026-12", categoryId: "cat-1", effectiveAssignedMinor: 10_000, spentMinor } as never] } });
    await Promise.all([sweepDueNotifications(db.database, owner.userId, cross(8_500), settingsRow, now + 1000), sweepDueNotifications(db.database, owner.userId, cross(8_500), settingsRow, now + 2000)]);
    rows = await db.database.prepare("SELECT event_key FROM notifications WHERE owner_id=? AND cancelled_at IS NULL").bind(owner.userId).all<{ event_key: string }>();
    assert.equal(rows.results.length, 1); assert.match(rows.results[0].event_key, /cat-1:2026-12:80:/);
    await sweepDueNotifications(db.database, owner.userId, cross(6_000), settingsRow, now + 3000);
    await sweepDueNotifications(db.database, owner.userId, cross(9_000), settingsRow, now + 4000);
    const history = await db.database.prepare("SELECT event_key,cancelled_at FROM notifications WHERE owner_id=? ORDER BY generated_at").bind(owner.userId).all<{ event_key: string; cancelled_at: number | null }>();
    assert.equal(history.results.length, 2); assert.ok(history.results[0].cancelled_at); assert.equal(history.results[1].cancelled_at, null);
  } finally { db.close(); }
});

test("budget threshold state reads are bulk loaded and initial baselines are batched for large synthetic portfolios", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    const configured = await ensureNotificationSettings(db.database, owner.userId, now);
    const tracked = trackD1Requests(db.database);
    const portfolio = { ...structuredClone(emptyData), finance: { ...structuredClone(emptyData.finance), budgets: Array.from({ length: 120 }, (_, index) => ({
      id: `budget-${index + 1}`, month: "2026-12", categoryId: `category-${index + 1}`, manualAssignedMinor: 10_000, manualBaseMinor: 10_000,
      manualAdditionalMinor: 0, obligationPlannedMinor: 0, effectiveAssignedMinor: 10_000, spentMinor: 5_000,
      goalAllocatedMinor: 0, remainingMinor: 5_000,
    })) as never } } as AppData;

    await sweepDueNotifications(tracked.database, owner.userId, portfolio, { ...configured, dailySummaryEnabled: false, weeklySummaryEnabled: false }, now);
    const states = await db.database.prepare("SELECT COUNT(*) AS total FROM notification_budget_threshold_states WHERE owner_id=?").bind(owner.userId).first<{ total: number }>();
    assert.equal(Number(states?.total), 240);
    assert.ok(tracked.requests() <= 10, `Expected bulk/batched D1 work, observed ${tracked.requests()} requests.`);
  } finally { db.close(); }
});

test("budget threshold crossed during quiet hours keeps original scheduled time and appears only after the quiet window", async () => {
  const db = testDatabase(), now = at("2026-12-10T03:00:00Z");
  try {
    const settingsRow = { ...await ensureNotificationSettings(db.database, owner.userId, now), quietStart: "22:00", quietEnd: "07:00" };
    const data = { ...structuredClone(emptyData), finance: { ...structuredClone(emptyData.finance), budgets: [{ month: "2026-12", categoryId: "cat-1", effectiveAssignedMinor: 10_000, spentMinor: 5_000 } as never] } } as AppData;
    await sweepDueNotifications(db.database, owner.userId, data, settingsRow, now);
    const crossed = { ...data, finance: { ...data.finance, budgets: [{ month: "2026-12", categoryId: "cat-1", effectiveAssignedMinor: 10_000, spentMinor: 8_500 } as never] } };
    await sweepDueNotifications(db.database, owner.userId, crossed, settingsRow, now + 1000);
    let row = await db.database.prepare("SELECT scheduled_at FROM notifications WHERE owner_id=?").bind(owner.userId).first<{ scheduled_at: number }>();
    assert.equal(row, null);
    await sweepDueNotifications(db.database, owner.userId, crossed, settingsRow, at("2026-12-10T11:00:00Z"));
    row = await db.database.prepare("SELECT scheduled_at FROM notifications WHERE owner_id=?").bind(owner.userId).first<{ scheduled_at: number }>();
    assert.equal(Number(row?.scheduled_at), now + 1000);
  } finally { db.close(); }
});

test("concept budget thresholds use the budget's ID attribution, deduplicate and open the exact concept", async () => {
  const db = testDatabase(); let now = at("2026-12-10T15:00:00Z");
  const settingsRow = { ...await ensureNotificationSettings(db.database, owner.userId, now), dailySummaryEnabled: false, weeklySummaryEnabled: false, activatedAt: at("2026-12-01T00:00:00Z") };
  await db.database.prepare("UPDATE notification_settings SET daily_summary_enabled=0,weekly_summary_enabled=0 WHERE owner_id=?").bind(owner.userId).run();
  let current = budgetConceptData(7_900, 7_900);
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => current, authorize: async () => ({ appUnlocked: true, financeUnlocked: true }) };
  const get = (cookie = "") => handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { ...identity, ...(cookie ? { cookie } : {}) } }), dependencies);
  try {
    await sweepDueNotifications(db.database, owner.userId, current, settingsRow, now);
    current = budgetConceptData(8_500, 8_500);
    now += 1000;
    await sweepDueNotifications(db.database, owner.userId, current, settingsRow, now);
    const notices = await db.database.prepare("SELECT entity_type,entity_id,event_key FROM notifications WHERE owner_id=? AND cancelled_at IS NULL ORDER BY entity_type").bind(owner.userId).all<{ entity_type: string; entity_id: string; event_key: string }>();
    assert.deepEqual(notices.results.map(row => [row.entity_type, row.entity_id]), [["budget", "cat-1"], ["budget_concept", "cat-1|concept-1"]]);
    await sweepDueNotifications(db.database, owner.userId, current, settingsRow, now + 1);
    const count = await db.database.prepare("SELECT COUNT(*) AS total FROM notifications WHERE owner_id=? AND cancelled_at IS NULL").bind(owner.userId).first<{ total: number }>();
    assert.equal(Number(count?.total), 2);

    const first = await get(), initial = await body<{ csrfToken: string; notifications: Array<{ id: string; entityType: string }> }>(first), cookie = cookies(first);
    const conceptNotice = initial.notifications.find(item => item.entityType === "budget_concept"); assert.ok(conceptNotice);
    const opened = await noticeRequest(dependencies, { action: "open", notificationId: conceptNotice!.id }, cookie, initial.csrfToken);
    assert.equal(opened.status, 200);
    assert.deepEqual((await body<{ target: unknown }>(opened)).target, { module: "budgets", entityType: "budget_concept", entityId: "cat-1", conceptId: "concept-1", occurrenceKey: "2026-12", periodKey: "2026-12", financeProtected: true });

    current = budgetConceptData(5_000, 5_000);
    await sweepDueNotifications(db.database, owner.userId, current, settingsRow, now + 2);
    const active = await db.database.prepare("SELECT COUNT(*) AS total FROM notifications WHERE owner_id=? AND entity_type='budget_concept' AND cancelled_at IS NULL").bind(owner.userId).first<{ total: number }>();
    assert.equal(Number(active?.total), 0);
  } finally { db.close(); }
});

test("concept budget reminders can be configured only for an assigned concept in its period", async () => {
  const db = testDatabase(), now = at("2026-12-09T15:00:00Z");
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => budgetConceptData(0), authorize: async () => ({ appUnlocked: true, financeUnlocked: true }) };
  const get = new Request(`${origin}/api/notifications`, { headers: identity });
  try {
    const first = await handleNotificationRequest(get, dependencies), initial = await body<{ csrfToken: string }>(first), cookie = cookies(first);
    const save = (entityId: string) => noticeRequest(dependencies, { action: "rule.save", rule: { scopeType: "period", module: "budgets", noticeType: "threshold", entityType: "budget_concept", entityId, periodKey: "2026-12", anchor: "period_end", offsetMinutes: 0, internalMode: "on", enabled: true, condition: { thresholdPct: 65 } } }, cookie, initial.csrfToken);
    assert.equal((await save("cat-1|concept-1")).status, 200);
    assert.equal((await save("cat-1|not-assigned")).status, 404);
  } finally { db.close(); }
});

test("shopping lists need a planned date, and templates never trigger", () => {
  const now = at("2026-12-10T15:00:00Z"), base = structuredClone(emptyData);
  const withList = { ...base, shopping: { ...base.shopping, lists: [{ id: "list-1", name: "Synthetic list", status: "open", isTemplate: false, plannedFor: "2026-12-10" }] } } as AppData;
  assert.equal(dueNotifications(withList, [], settings(now), now).length, 1);
  const noDate = { ...withList, shopping: { ...withList.shopping, lists: [{ id: "list-1", name: "Synthetic list", status: "open", isTemplate: false, plannedFor: null }] } } as AppData;
  assert.equal(dueNotifications(noDate, [], settings(now), now).length, 0);
  const template = { ...withList, shopping: { ...withList.shopping, lists: [{ id: "list-1", name: "Synthetic list", status: "open", isTemplate: true, plannedFor: "2026-12-10" }] } } as AppData;
  assert.equal(dueNotifications(template, [], settings(now), now).length, 0);
});

test("ordinary task alerts remain useful under the Finance lock, including expense estimates", () => {
  const data = dataWithTask(task({ id: "linked-task", title: "RD$4,063 compra", description: "Estimación de gasto", scheduledDate: "2026-12-10", estimatedExpenseMinor: 406300 }));
  const now = at("2026-12-10T15:00:00Z");
  const notices = dueNotifications(data, [], settings(now), now, { financeUnlocked: false });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].entityId, "linked-task");
  assert.equal(notices[0].title, "RD$4,063 compra");
  assert.ok(notices[0].body.includes("Estimación de gasto") && /RD\$\s*4,063\.00/.test(notices[0].body));
  const regular = dataWithTask(task({ id: "regular-task", title: "RD$4,063 Banreservas deuda", scheduledDate: "2026-12-10", description: "Read chapter 4" }));
  const regularNotice = dueNotifications(regular, [], settings(now), now, { financeUnlocked: false })[0];
  assert.equal(regularNotice.title, "RD$4,063 Banreservas deuda");
  assert.ok(regularNotice.body.includes("Read chapter 4"));
});

test("Finance lock filters only accounting notices and preserves ordinary notification text and rules", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  const regular = task({ id: "regular", title: "RD$4,063 Banreservas deuda", description: "Tarjeta 1234", dueDate: "2026-12-10" });
  const linked = task({ id: "linked", title: "Gasto supermercado", description: "Estimación de gasto", dueDate: "2026-12-10", estimatedExpenseMinor: 406300 });
  const data = { ...structuredClone(emptyData), tasks: [regular, linked], finance: obligationData().finance, shopping: { ...structuredClone(emptyData.shopping), lists: [{ id: "shopping", name: "Lista Nacional RD$500", status: "open", isTemplate: false, plannedFor: "2026-12-10" }] } } as AppData;
  let financeUnlocked = false;
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => data, authorize: async () => ({ appUnlocked: true, financeUnlocked }) };
  const get = (cookie = "") => handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { ...identity, ...(cookie ? { cookie } : {}) } }), dependencies);
  try {
    const storedSettings = await ensureNotificationSettings(db.database, owner.userId, now - 2 * DAY);
    await db.database.prepare("UPDATE notification_settings SET daily_summary_enabled=0,weekly_summary_enabled=0 WHERE owner_id=?").bind(owner.userId).run();
    await sweepDueNotifications(db.database, owner.userId, data, { ...storedSettings, activatedAt: now - 2 * DAY, dailySummaryEnabled: false, weeklySummaryEnabled: false }, now, { financeUnlocked: true });
    const hiddenNotice = await db.database.prepare("SELECT id FROM notifications WHERE owner_id=? AND module='obligations' ORDER BY scheduled_at DESC LIMIT 1").bind(owner.userId).first<{ id: string }>();
    assert.ok(hiddenNotice, "la obligación válida genera un aviso al realizar el barrido desbloqueado");
    await db.database.prepare("UPDATE notifications SET title=?,body=? WHERE owner_id=? AND id=?").bind("Obligación RD$4,063", "Cuenta Banreservas", owner.userId, hiddenNotice!.id).run();
    await persistRule(db.database, reminder(0, { id: "ordinary-rule", ruleKey: "record:task:regular:RD$4,063", scopeKey: "record:regular:Cuenta privada", enabled: false, condition: { memo: "Banreservas tarjeta 1234" } }));
    const response = await get(), initial = await body<{ csrfToken: string; notifications: Array<{ id: string; entityId: string; module: string; title: string; body: string }>; unreadCount: number; rules: Array<{ id: string; ruleKey: string; scopeKey: string; condition: Record<string, unknown> }> }>(response), cookie = cookies(response);
    assert.equal(response.status, 200);
    assert.equal(initial.notifications.length, 3);
    assert.equal(initial.unreadCount, 3);
    assert.ok(initial.notifications.some(item => item.title === "RD$4,063 Banreservas deuda" && item.body.includes("Tarjeta 1234") && item.body.includes("Vence: 2026-12-10")));
    assert.ok(initial.notifications.some(item => item.title === "Gasto supermercado" && item.body.includes("Estimación de gasto") && /RD\$\s*4,063\.00/.test(item.body) && item.body.includes("Vence: 2026-12-10")));
    assert.ok(initial.notifications.some(item => item.module === "shopping" && item.entityId === "shopping" && item.title === "Lista Nacional RD$500" && item.body.includes("Fecha prevista: 2026-12-10")));
    assert.equal(JSON.stringify(initial).includes("Obligación RD$4,063"), false);
    assert.equal(initial.rules.find(rule => rule.id === "ordinary-rule")?.ruleKey, "record:task:regular:RD$4,063");
    assert.equal(initial.rules.find(rule => rule.id === "ordinary-rule")?.condition.memo, "Banreservas tarjeta 1234");

    const hidden = await noticeRequest(dependencies, { action: "open", notificationId: hiddenNotice!.id }, cookie, initial.csrfToken);
    assert.equal(hidden.status, 404, "abrir una notificación financiera no confirma que su ID exista");
    const hiddenRead = await noticeRequest(dependencies, { action: "read", notificationId: hiddenNotice!.id }, cookie, initial.csrfToken);
    assert.equal(hiddenRead.status, 404, "marcar una notificación financiera como leída tampoco confirma su existencia");
    financeUnlocked = true;
    const unlocked = await get(cookie), unlockedBody = await body<{ notifications: Array<{ title: string; body: string }> }>(unlocked);
    assert.ok(unlockedBody.notifications.some(item => item.title.includes("Obligación") && item.body.includes("Banreservas")), "el contenido financiero vuelve a estar disponible tras el desbloqueo");
  } finally { db.close(); }
});

test("the internal center enforces app privacy, owner access, origin and CSRF without exposing financial records", async () => {
  const db = testDatabase(); let now = at("2026-12-09T15:00:00Z"), financeUnlocked = false, appUnlocked = true;
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => obligationData(), authorize: async () => ({ appUnlocked, financeUnlocked }) };
  const get = (cookie = "", headers: Record<string, string> = {}) => handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { ...identity, ...headers, ...(cookie ? { cookie } : {}) } }), dependencies);
  try {
    appUnlocked = false;
    const locked = await get(); assert.equal(locked.status, 423);
    const emptySettings = await db.database.prepare("SELECT COUNT(*) AS total FROM notification_settings").first<{ total: number }>(); assert.equal(Number(emptySettings?.total), 0);
    appUnlocked = true;
    const first = await get(); assert.equal(first.status, 200); assert.match(first.headers.get("cache-control") || "", /no-store/);
    const initial = await body<{ csrfToken: string; notifications: Array<{ module: string; entityId: string }>; unreadCount: number; settings: NotificationSettings }>(first), cookie = cookies(first);
    assert.equal(initial.settings.internalEnabled, true); assert.equal(initial.settings.dailySummaryEnabled, true); assert.equal(initial.settings.weeklySummaryEnabled, true);
    assert.ok(initial.notifications.every(item => item.module !== "obligations" && item.module !== "budgets"));
    assert.equal(initial.unreadCount, 0);
    await db.database.prepare("UPDATE notification_settings SET daily_summary_enabled=0,weekly_summary_enabled=0 WHERE owner_id=?").bind(owner.userId).run();
    now = at("2026-12-10T15:00:00Z");
    const stillLocked = await get(cookie), lockedBody = await body<{ notifications: Array<{ module: string }>; unreadCount: number }>(stillLocked);
    assert.ok(lockedBody.notifications.every(item => item.module !== "obligations" && item.module !== "budgets"));
    assert.equal(lockedBody.unreadCount, 0);
    financeUnlocked = true;
    const visible = await get(cookie), visibleBody = await body<{ notifications: Array<{ module: string; title: string }>; unreadCount: number }>(visible);
    assert.ok(visibleBody.notifications.some(item => item.module === "obligations"));
    assert.equal(visibleBody.unreadCount, 1);
    const badOrigin = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { method: "POST", headers: { ...identity, origin: "https://attacker.example", "content-type": "application/json", cookie, "x-veo-notification-csrf": initial.csrfToken }, body: JSON.stringify({ action: "read_all" }) }), dependencies);
    assert.equal(badOrigin.status, 403);
    const missingCsrf = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { method: "POST", headers: { ...identity, origin, "content-type": "application/json" }, body: JSON.stringify({ action: "read_all" }) }), dependencies);
    assert.equal(missingCsrf.status, 403);
    const wrongOwner = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { "oai-authenticated-user-id": "other-owner", "oai-authenticated-user-email": "other@example.test" } }), dependencies);
    assert.equal(wrongOwner.status, 403);
  } finally { db.close(); }
});

test("the center paginates synthetic history in D1 and applies the Finance filter before reading rows", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    await ensureNotificationSettings(db.database, owner.userId, now);
    await db.database.prepare("UPDATE notification_settings SET internal_enabled=0 WHERE owner_id=?").bind(owner.userId).run();
    const inserts = Array.from({ length: 120 }, (_, index) => {
      const financial = index % 4 === 0, cancelled = index % 5 === 0, read = index % 3 === 0;
      return db.database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at,read_at,cancelled_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(`notice-${index}`, owner.userId, `event-${index}`, financial ? "budgets" : "tasks", financial ? "threshold" : "due", financial ? "budget" : "task", `entity-${index}`, "", `rule-${index}`, `Synthetic ${index}`, "synthetic body", now - index, now - index, read ? now : null, cancelled ? now : null);
    });
    await db.database.batch(inserts);
    let loadCount = 0;
    const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => { loadCount++; return structuredClone(emptyData); }, authorize: async () => ({ appUnlocked: true, financeUnlocked: false }) };
    const get = (query: string, financeUnlocked = false) => handleNotificationRequest(new Request(`${origin}/api/notifications?${query}`, { headers: identity }), { ...dependencies, authorize: async () => ({ appUnlocked: true, financeUnlocked }) });
    const locked = await get("state=all&limit=10&offset=50");
    const lockedBody = await body<{ notifications: Array<{ module: string }>; total: number; unreadCount: number }>(locked);
    assert.equal(locked.status, 200);
    assert.equal(lockedBody.total, 90);
    assert.equal(lockedBody.notifications.length, 10);
    assert.ok(lockedBody.notifications.every(item => item.module === "tasks"));
    assert.equal(lockedBody.unreadCount, 48);
    const visible = await get("state=cancelled&limit=3&offset=4", true);
    const visibleBody = await body<{ notifications: Array<{ module: string }>; total: number }>(visible);
    assert.equal(visible.status, 200);
    assert.equal(visibleBody.total, 24);
    assert.equal(visibleBody.notifications.length, 3);
    assert.ok(visibleBody.notifications.some(item => item.module === "budgets"));
    assert.equal(loadCount, 0, "disabled internal notices do not load application data or reconcile existing history");
  } finally { db.close(); }
});

test("an internal load failure reports a sanitized stage instead of a false empty inbox", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => { throw new Error("synthetic-private-diagnostic"); }, authorize: async () => ({ appUnlocked: true, financeUnlocked: false }) };
    const response = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: identity }), dependencies);
    const result = await body<{ error: string; failureStage: string; message: string }>(response);
    assert.equal(response.status, 503);
    assert.equal(result.error, "notifications_unavailable");
    assert.equal(result.failureStage, "source_data");
    assert.doesNotMatch(JSON.stringify(result), /synthetic-private-diagnostic/);
  } finally { db.close(); }
});

test("mark-all-read updates only currently visible notices while Finance remains locked", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    await ensureNotificationSettings(db.database, owner.userId, now);
    await db.database.prepare("UPDATE notification_settings SET internal_enabled=0 WHERE owner_id=?").bind(owner.userId).run();
    for (const [id, module] of [["ordinary", "tasks"], ["protected", "budgets"]]) {
      await db.database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,rule_key,title,body,scheduled_at,generated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(id, owner.userId, `event-${id}`, module, module === "budgets" ? "threshold" : "due", module === "budgets" ? "budget" : "task", id, `rule-${id}`, "Synthetic", "synthetic", now - 1, now - 1).run();
    }
    const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => structuredClone(emptyData), authorize: async () => ({ appUnlocked: true, financeUnlocked: false }) };
    const initial = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: identity }), dependencies);
    const initialBody = await body<{ csrfToken: string }>(initial), cookie = cookies(initial);
    const response = await noticeRequest(dependencies, { action: "read_all" }, cookie, initialBody.csrfToken);
    assert.equal(response.status, 200);
    const rows = await db.database.prepare("SELECT id,read_at FROM notifications WHERE owner_id=? ORDER BY id").bind(owner.userId).all<{ id: string; read_at: number | null }>();
    assert.deepEqual(rows.results.map(row => [row.id, row.read_at !== null]), [["ordinary", true], ["protected", false]]);
  } finally { db.close(); }
});

test("context rules support multiple reminders, finance restrictions, reset to inheritance, and scoped filters", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z"), financeUnlocked = false;
  const data = { ...dataWithTask(task({ scheduledDate: "2026-12-12" })), ...obligationData().finance } as unknown as AppData;
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => data, authorize: async () => ({ appUnlocked: true, financeUnlocked }) };
  try {
    const first = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: identity }), dependencies);
    const initial = await body<{ csrfToken: string }>(first), cookie = cookies(first);
    const save = (offsetMinutes: number, ruleId?: string) => noticeRequest(dependencies, { action: "rule.save", ruleId, rule: { scopeType: "record", module: "tasks", noticeType: "scheduled", entityType: "task", entityId: "task-1", anchor: "scheduled", offsetMinutes, alertTime: "09:00", internalMode: "inherit", enabled: true, condition: {} } }, cookie, initial.csrfToken);
    const one = await save(4320); assert.equal(one.status, 200, await one.clone().text());
    const two = await save(60); assert.equal(two.status, 200, await two.clone().text());
    const rules = await db.database.prepare("SELECT COUNT(*) AS total FROM notification_rules WHERE owner_id=?").bind(owner.userId).first<{ total: number }>(); assert.equal(Number(rules?.total), 2);
    const lockedFinanceRule = await noticeRequest(dependencies, { action: "rule.save", rule: { scopeType: "record", module: "obligations", noticeType: "due", entityType: "obligation", entityId: "obl-1", anchor: "payment", offsetMinutes: 0, internalMode: "on", enabled: true, condition: {} } }, cookie, initial.csrfToken);
    assert.equal(lockedFinanceRule.status, 423);
    const reset = await noticeRequest(dependencies, { action: "rule.reset", scope: { scopeType: "record", module: "tasks", noticeType: "scheduled", entityType: "task", entityId: "task-1" } }, cookie, initial.csrfToken);
    assert.equal(reset.status, 200, await reset.clone().text());
    const remaining = await db.database.prepare("SELECT COUNT(*) AS total FROM notification_rules WHERE owner_id=?").bind(owner.userId).first<{ total: number }>(); assert.equal(Number(remaining?.total), 0);
    const badReference = await noticeRequest(dependencies, { action: "rule.save", rule: { scopeType: "record", module: "tasks", noticeType: "scheduled", entityType: "task", entityId: "not-owned", anchor: "scheduled", offsetMinutes: 0, internalMode: "on", enabled: true, condition: {} } }, cookie, initial.csrfToken);
    assert.equal(badReference.status, 404);
  } finally { db.close(); }
});

test("opening a notice revalidates ownership and existence and returns a private in-app destination", async () => {
  const db = testDatabase(); let now = at("2026-12-09T15:00:00Z"), taskExists = true;
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => taskExists ? dataWithTask(task({ scheduledDate: "2026-12-10" })) : structuredClone(emptyData), authorize: async () => ({ appUnlocked: true, financeUnlocked: false }) };
  const get = (cookie = "") => handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { ...identity, ...(cookie ? { cookie } : {}) } }), dependencies);
  try {
    const first = await get(), initial = await body<{ csrfToken: string }>(first), cookie = cookies(first);
    now = at("2026-12-10T15:00:00Z");
    const current = await get(cookie), currentBody = await body<{ notifications: Array<{ id: string; module: string }> }>(current);
    const notice = currentBody.notifications.find(item => item.module === "tasks"); assert.ok(notice);
    const opened = await noticeRequest(dependencies, { action: "open", notificationId: notice!.id }, cookie, initial.csrfToken);
    assert.equal(opened.status, 200);
    assert.deepEqual((await body<{ target: unknown }>(opened)).target, { module: "tasks", entityType: "task", entityId: "task-1", occurrenceKey: "", periodKey: "", financeProtected: false });
    taskExists = false;
    const stale = await noticeRequest(dependencies, { action: "open", notificationId: notice!.id }, cookie, initial.csrfToken);
    assert.equal(stale.status, 409);
  } finally { db.close(); }
});

test("record completion cancels stale notices but read history remains available", async () => {
  const db = testDatabase(), now = at("2026-12-10T15:00:00Z");
  try {
    const value = dataWithTask(task({ scheduledDate: "2026-12-10" })), configured = { ...settings(now), activatedAt: at("2026-12-01T00:00:00Z") };
    await sweepDueNotifications(db.database, owner.userId, value, configured, now);
    await sweepDueNotifications(db.database, owner.userId, dataWithTask(task({ scheduledDate: "2026-12-10", done: true })), configured, now + 1);
    const row = await db.database.prepare("SELECT cancelled_at FROM notifications WHERE owner_id=?").bind(owner.userId).first<{ cancelled_at: number | null }>();
    assert.ok(row?.cancelled_at);
  } finally { db.close(); }
});

test("the notification schema and candidate contain no external transport or secret columns", async () => {
  const db = testDatabase();
  try {
    const tables = await db.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'notification_%'").all<{ name: string }>();
    assert.deepEqual(new Set(tables.results.map(row => row.name)), new Set(["notification_budget_threshold_states", "notification_rules", "notification_settings", "notifications"]));
    const settingsColumns = await db.database.prepare("PRAGMA table_info(notification_settings)").all<{ name: string }>();
    assert.ok(!settingsColumns.results.some(row => /push|device|subscription|vapid|telegram/i.test(row.name)));
  } finally { db.close(); }
});
