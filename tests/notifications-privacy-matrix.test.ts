import test from "node:test";
import assert from "node:assert/strict";
import { emptyData } from "../lib/app-types.ts";
import { handleNotificationRequest } from "../lib/notifications/http.ts";
import { ensureNotificationSettings } from "../lib/notifications/store.ts";
import { handlePrivacyRequest, privacyAccess } from "../lib/privacy/privacy-http.ts";
import { credential } from "./helpers/webauthn.ts";
import { testDatabase } from "./helpers/d1.ts";

const origin = "https://vida.example.test";
const owner = { userId: "synthetic-owner", email: "owner@example.test" };
const ownerPolicy = { ownerUserId: owner.userId, ownerEmail: owner.email };
const identity = { "oai-authenticated-user-id": owner.userId, "oai-authenticated-user-email": owner.email };
const initialNow = 1_800_000_000_000;

function cookiePairs(response: Response) {
  return response.headers.getSetCookie().map(value => value.split(";", 1)[0]).filter(Boolean);
}
function mergeCookies(current: string, response: Response) {
  const values = new Map(current.split(";").map(value => value.trim()).filter(Boolean).map(value => {
    const split = value.indexOf("=");
    return [value.slice(0, split), value.slice(split + 1)] as const;
  }));
  for (const pair of cookiePairs(response)) {
    const split = pair.indexOf("=");
    values.set(pair.slice(0, split), pair.slice(split + 1));
  }
  return [...values].map(([name, value]) => `${name}=${value}`).join("; ");
}
async function read<T>(response: Response) { return await response.json() as T; }

test("notification access follows all app/Finance policy combinations through real synthetic privacy sessions", async () => {
  const db = testDatabase();
  let now = initialNow;
  const mainCredential = credential(owner.userId, origin);
  const recoveryCredential = credential(owner.userId, origin);
  try {
    db.sqlite.prepare("INSERT INTO privacy_settings(owner_id,app_lock_enabled,finance_lock_enabled,app_idle_minutes,finance_idle_minutes,app_lock_on_background,finance_lock_on_background,updated_at) VALUES(?,0,0,5,5,0,0,?)")
      .run(owner.userId, now);
    for (const [index, item] of [mainCredential, recoveryCredential].entries()) {
      db.sqlite.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at,revoked_at) VALUES(?,?,?,?,0,?,?,NULL)")
        .run(crypto.randomUUID(), owner.userId, item.pin.id, item.pin.publicKey, `Synthetic passkey ${index + 1}`, now);
    }
    db.sqlite.prepare("INSERT INTO privacy_recovery_codes(id,owner_id,code_hash,created_at,used_at) VALUES(?,?,?,?,NULL)")
      .run(crypto.randomUUID(), owner.userId, "a".repeat(64), now);

    const privacyDependencies = { database: db.database, ownerPolicy, origin, now: () => now };
    const privacyGet = (cookie = "") => handlePrivacyRequest(new Request(`${origin}/api/privacy`, { headers: { ...identity, ...(cookie ? { cookie } : {}) } }), privacyDependencies);
    const privacyPost = (body: unknown, cookie: string, csrf: string) => handlePrivacyRequest(new Request(`${origin}/api/privacy`, {
      method: "POST", headers: { ...identity, origin, "content-type": "application/json", cookie, "x-veo-csrf": csrf }, body: JSON.stringify(body),
    }), privacyDependencies);
    const statusResponse = await privacyGet();
    const statusBody = await read<{ csrfToken: string }>(statusResponse);
    let cookie = mergeCookies("", statusResponse);
    const csrf = statusBody.csrfToken;
    async function challenge(purpose: "settings" | "unlock_app" | "unlock_finance") {
      const response = await privacyPost({ action: "challenge", purpose }, cookie, csrf);
      assert.equal(response.status, 200, await response.clone().text());
      return await read<{ challenge: string }>(response);
    }
    async function unlock(level: "app" | "finance") {
      const next = await challenge(level === "app" ? "unlock_app" : "unlock_finance");
      const response = await privacyPost({ action: "unlock", level, challenge: next.challenge, proof: mainCredential.assertion(next.challenge) }, cookie, csrf);
      assert.equal(response.status, 200, await response.clone().text());
      cookie = mergeCookies(cookie, response);
    }
    async function save(settings: { appLockEnabled: boolean; financeLockEnabled: boolean }) {
      const next = await challenge("settings");
      const response = await privacyPost({ action: "save_settings", challenge: next.challenge, proof: mainCredential.assertion(next.challenge), settings }, cookie, csrf);
      assert.equal(response.status, 200, await response.clone().text());
      cookie = mergeCookies(cookie, response);
      const refreshed = await privacyGet(cookie);
      cookie = mergeCookies(cookie, refreshed);
      return await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(refreshed);
    }

    await ensureNotificationSettings(db.database, owner.userId, now);
    await db.database.prepare("UPDATE notification_settings SET internal_enabled=1,daily_summary_enabled=0,weekly_summary_enabled=0,all_day_alert_time='00:00',activated_at=? WHERE owner_id=?")
      .bind(now - 86_400_000, owner.userId).run();
    const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(now)).map(item => [item.type, item.value]));
    const syntheticDueDate = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    let financeSpentMinor = 5_000;
    const loadSyntheticData = () => {
      const base = structuredClone(emptyData);
      return {
        ...base,
        tasks: [{
          id: "synthetic-task", parentId: null, title: "Synthetic task", description: "", priority: "medium", effort: "medium", owner: "",
          areaId: null, projectId: null, startDate: "", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: syntheticDueDate,
          createdAt: null, updatedAt: "", completedAt: null, done: false, archived: false, estimate: null, estimatedExpenseMinor: null,
          expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false, actual: null, tags: [], risk: "", order: 0,
        }],
        finance: {
          ...base.finance,
          budgets: [{ id: "synthetic-budget-period", month: syntheticDueDate.slice(0, 7), categoryId: "synthetic-budget", manualAssignedMinor: 10_000, manualBaseMinor: 10_000,
            manualAdditionalMinor: 0, obligationPlannedMinor: 0, effectiveAssignedMinor: 10_000, spentMinor: financeSpentMinor,
            goalAllocatedMinor: 0, remainingMinor: 10_000 - financeSpentMinor }],
          obligations: [{ id: "synthetic-obligation", title: "Synthetic obligation", concept: "", kind: "expense", expectedAmountMinor: 10_000,
            reservedMinor: 0, accountId: null, categoryId: null, frequency: "monthly", coveredByBudget: false, reserveMonth: "",
            incomePaymentMode: "fixed" as const, expensePaymentMode: "fixed" as const, incomeReliable: null, nextDueDate: syntheticDueDate, active: true, stoppedFromMonth: null }],
          occurrences: [{ id: "synthetic-occurrence", obligationId: "synthetic-obligation", dueDate: syntheticDueDate, expectedMinor: 10_000,
            paidMinor: 0, status: "pending", transactionId: null }],
        },
      };
    };
    const notificationDependencies = {
      database: db.database, ownerPolicy, origin, now: () => now, loadData: async () => loadSyntheticData(),
      authorize: async (request: Request, ownerId = owner.userId) => {
        const access = await privacyAccess(request, db.database, { ownerPolicy, origin, now, scopeId: ownerId });
        return { appUnlocked: access.appUnlocked, financeUnlocked: access.financeUnlocked };
      },
    };
    const notifications = async (state: "all" = "all") => handleNotificationRequest(new Request(`${origin}/api/notifications?state=${state}`, { headers: { ...identity, cookie } }), notificationDependencies);
    async function check(expectedFinanceVisible: boolean) {
      const response = await notifications();
      const responseText = await response.clone().text();
      const payload = await read<{ notifications: Array<{ id: string; module: string; entityId: string; noticeType: string }>; total: number; unreadCount: number }>(response);
      assert.equal(response.status, 200, responseText);
      assert.equal(payload.notifications.some(value => value.module === "tasks" && value.entityId === "synthetic-task"), true);
      assert.equal(payload.notifications.filter(value => value.module === "obligations").length, expectedFinanceVisible ? 1 : 0);
      const budgetAlerts = payload.notifications.filter(value => value.module === "budgets" && value.noticeType === "threshold");
      assert.equal(budgetAlerts.length, expectedFinanceVisible && financeSpentMinor >= 8_000 ? 1 : 0);
      const expectedTotal = 1 + (expectedFinanceVisible ? 1 : 0) + (expectedFinanceVisible && financeSpentMinor >= 8_000 ? 1 : 0);
      assert.equal(payload.total, expectedTotal);
      assert.equal(payload.unreadCount, expectedTotal);
      assert.equal(payload.notifications.filter(value => value.module === "tasks").length, 1);
      return payload;
    }

    // Both locks off: Finance data is authorized without a Finance WebAuthn session.
    let status = await save({ appLockEnabled: false, financeLockEnabled: false });
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, true]);
    await check(true);

    // App lock on, Finance lock off: an app session is required, but no Finance session is.
    status = await save({ appLockEnabled: true, financeLockEnabled: false });
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [false, false]);
    await unlock("app");
    status = await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(await privacyGet(cookie));
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, true]);
    await check(true);

    // Finance lock on and locked: the center and ordinary notices work, accounting notices stay hidden.
    status = await save({ appLockEnabled: false, financeLockEnabled: true });
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, false]);
    await check(false);
    financeSpentMinor = 9_000;
    await unlock("finance");
    status = await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(await privacyGet(cookie));
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, true]);
    await check(true);

    // Both enabled: general unlock alone leaves financial notices protected.
    status = await save({ appLockEnabled: true, financeLockEnabled: true });
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [false, false]);
    await unlock("app");
    status = await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(await privacyGet(cookie));
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, false]);
    await check(false);
    await unlock("finance");
    status = await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(await privacyGet(cookie));
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, true]);
    await check(true);

    // A configuration change revokes old sessions; a reload reports the new locked state.
    status = await save({ appLockEnabled: false, financeLockEnabled: true });
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, false]);
    await check(false);
    await unlock("finance");
    now += 28_800_001;
    status = await read<{ appUnlocked: boolean; financeUnlocked: boolean }>(await privacyGet(cookie));
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [true, false]);
    await check(false);

    const missingIdentity = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: { cookie } }), notificationDependencies);
    assert.equal(missingIdentity.status, 401);
  } finally {
    db.close();
  }
});

test("generation failures identify a fixed substage without returning private diagnostics", async () => {
  const db = testDatabase();
  const privateSentinel = "synthetic-private-generation-detail";
  const database = new Proxy(db.database, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => {
        if (sql.startsWith("SELECT period_key,category_id,concept_id,threshold_pct,last_percent,triggered_at")) throw new Error(privateSentinel);
        return target.prepare(sql);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1Database;
  try {
    const response = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { headers: identity }), {
      database, ownerPolicy, origin, now: () => initialNow,
      loadData: async () => structuredClone(emptyData),
      authorize: async () => ({ appUnlocked: true, financeUnlocked: true }),
    });
    const payload = await read<{ total: number; generationStatus: string; partialErrors: Array<{ domain: string; stage: string }> }>(response);
    assert.equal(response.status, 200);
    assert.equal(payload.generationStatus, "partial");
    assert.deepEqual(payload.partialErrors, [{ domain: "finance", stage: "budget_thresholds" }]);
    assert.equal(payload.total, 0);
    assert.doesNotMatch(JSON.stringify(payload), new RegExp(privateSentinel));
  } finally {
    db.close();
  }
});

function syntheticDateDaysAgo(now: number, days: number) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(now)).map(item => [item.type, item.value]));
  const today = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - days, 12));
  return today.toISOString().slice(0, 10);
}

function syntheticFinanceData(now: number, occurrenceCount: number, withTask = false) {
  const base = structuredClone(emptyData);
  const obligationId = "synthetic-obligation-volume";
  return {
    ...base,
    tasks: withTask ? [{
      id: "synthetic-task-volume", parentId: null, title: "Synthetic task", description: "", priority: "medium" as const, effort: "medium" as const, owner: "",
      areaId: null, projectId: null, startDate: "", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: syntheticDateDaysAgo(now, 1),
      createdAt: null, updatedAt: "", completedAt: null, done: false, archived: false, estimate: null, estimatedExpenseMinor: null,
      expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false, actual: null, tags: [], risk: "", order: 0,
    }] : [],
    finance: {
      ...base.finance,
      obligations: occurrenceCount ? [{ id: obligationId, title: "Synthetic obligation", concept: "", kind: "expense", expectedAmountMinor: 10_000,
        reservedMinor: 0, accountId: null, categoryId: null, frequency: "monthly", coveredByBudget: false, reserveMonth: "", incomePaymentMode: "fixed" as const,
        expensePaymentMode: "fixed" as const, incomeReliable: null, nextDueDate: syntheticDateDaysAgo(now, 1), active: true, stoppedFromMonth: null }] : [],
      occurrences: Array.from({ length: occurrenceCount }, (_, index) => ({ id: `synthetic-occurrence-${index + 1}`, obligationId,
        dueDate: syntheticDateDaysAgo(now, index + 1), expectedMinor: 10_000, paidMinor: 0, status: "pending", transactionId: null })),
    },
  };
}

function guardD1BindParameters(database: D1Database, observe: (sql: string, count: number) => void) {
  return new Proxy(database, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => new Proxy(target.prepare(sql), {
        get(statement, statementProperty) {
          if (statementProperty === "bind") return (...values: unknown[]) => {
            observe(sql, values.length);
            if (values.length > 100) throw new Error("Synthetic D1 parameter limit exceeded");
            return statement.bind(...values);
          };
          const value = Reflect.get(statement, statementProperty, statement);
          return typeof value === "function" ? value.bind(statement) : value;
        },
      });
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1Database;
}

test("finance notification generation handles historical volume within D1's 100-bind limit and deduplicates retries", async () => {
  const db = testDatabase();
  const now = initialNow;
  let maxBindCount = 0;
  let maxExistingKeyLookupBindCount = 0;
  let existingKeyLookupCount = 0;
  const database = guardD1BindParameters(db.database, (sql, count) => {
    maxBindCount = Math.max(maxBindCount, count);
    if (sql.startsWith("SELECT event_key FROM notifications")) {
      existingKeyLookupCount += 1;
      maxExistingKeyLookupBindCount = Math.max(maxExistingKeyLookupBindCount, count);
    }
  });
  try {
    await ensureNotificationSettings(db.database, owner.userId, now);
    await db.database.prepare("UPDATE notification_settings SET internal_enabled=1,daily_summary_enabled=0,weekly_summary_enabled=0,activated_at=? WHERE owner_id=?")
      .bind(now - 400 * 86_400_000, owner.userId).run();
    const data = syntheticFinanceData(now, 120);
    const dependencies = {
      database, ownerPolicy, origin, now: () => now, loadData: async () => data,
      authorize: async () => ({ appUnlocked: true, financeUnlocked: true }),
    };
    const load = (offset = 0) => handleNotificationRequest(new Request(`${origin}/api/notifications?state=all&limit=100&offset=${offset}`, { headers: identity }), dependencies);

    const first = await read<{ notifications: Array<{ module: string }>; total: number; unreadCount: number; generationStatus: string }>(await load());
    assert.equal(first.generationStatus, "complete");
    assert.equal(first.total, 120);
    assert.equal(first.unreadCount, 120);
    assert.equal(first.notifications.filter(item => item.module === "obligations").length, 100);
    assert.equal(existingKeyLookupCount, 1);
    const secondPage = await read<{ notifications: Array<{ module: string }>; total: number }>(await load(100));
    assert.equal(secondPage.total, 120);
    assert.equal(secondPage.notifications.length, 20);
    assert.ok(maxBindCount <= 100);
    assert.equal(maxExistingKeyLookupBindCount, 2);
    assert.equal(existingKeyLookupCount, 2);

    const retry = await read<{ total: number; generationStatus: string }>(await load());
    assert.equal(retry.generationStatus, "complete");
    assert.equal(retry.total, 120);
    assert.equal(existingKeyLookupCount, 3);
  } finally {
    db.close();
  }
});

test("a finance-only generation failure leaves history and ordinary notices available with an explicit partial status", async () => {
  const db = testDatabase();
  const now = initialNow;
  const lookupCounts = new Map<string, number>();
  const database = new Proxy(db.database, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => {
        const statement = target.prepare(sql);
        if (!sql.startsWith("SELECT event_key FROM notifications")) return statement;
        const key = "existing-key-lookup";
        const count = (lookupCounts.get(key) || 0) + 1;
        lookupCounts.set(key, count);
        if (count === 2) throw new Error("Synthetic finance-only lookup failure");
        return statement;
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1Database;
  try {
    await ensureNotificationSettings(db.database, owner.userId, now);
    await db.database.prepare("UPDATE notification_settings SET internal_enabled=1,daily_summary_enabled=0,weekly_summary_enabled=0,activated_at=? WHERE owner_id=?")
      .bind(now - 400 * 86_400_000, owner.userId).run();
    await db.database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind("synthetic-old-finance", owner.userId, "synthetic-old-finance-key", "obligations", "due", "obligation_occurrence", "old-occurrence", "2026-01-01", "synthetic-rule", "Synthetic history", "Synthetic body", now - 1, now - 1).run();
    const data = syntheticFinanceData(now, 1, true);
    const dependencies = {
      database, ownerPolicy, origin, now: () => now, loadData: async () => data,
      authorize: async () => ({ appUnlocked: true, financeUnlocked: true }),
    };
    const load = () => handleNotificationRequest(new Request(`${origin}/api/notifications?state=all`, { headers: identity }), dependencies);

    const partial = await read<{ notifications: Array<{ module: string }>; total: number; generationStatus: string; partialErrors: Array<{ domain: string; stage: string }> }>(await load());
    assert.equal(partial.generationStatus, "partial");
    assert.deepEqual(partial.partialErrors, [{ domain: "finance", stage: "existing_key_lookup" }]);
    assert.equal(partial.total, 2);
    assert.ok(partial.notifications.some(item => item.module === "tasks"));
    assert.ok(partial.notifications.some(item => item.module === "obligations"));

    const retry = await read<{ total: number; generationStatus: string }>(await load());
    assert.equal(retry.generationStatus, "complete");
    assert.equal(retry.total, 3);
    const repeat = await read<{ total: number }>(await load());
    assert.equal(repeat.total, 3);
  } finally {
    db.close();
  }
});
