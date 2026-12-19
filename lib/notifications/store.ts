import type { AppData } from "../app-types.ts";
import { applyQuietHours, dueNotifications, effectiveRules } from "./schedule.ts";
import { notificationIsFinancial } from "./privacy.ts";
import type { NotificationSettings, ReminderRule } from "./model.ts";
import { assignedConceptMinor, conceptSpentMinor } from "./budget.ts";

export async function ensureNotificationSettings(database: D1Database, ownerId: string, now: number): Promise<NotificationSettings> {
  await database.prepare("INSERT INTO notification_settings(owner_id,internal_enabled,timezone,all_day_alert_time,daily_summary_enabled,daily_summary_time,weekly_summary_enabled,weekly_summary_weekday,weekly_summary_time,activated_at,updated_at) VALUES(?,1,'America/Santo_Domingo','09:00',1,'08:00',1,1,'08:00',?,?) ON CONFLICT(owner_id) DO NOTHING").bind(ownerId, now, now).run();
  const row = await database.prepare("SELECT * FROM notification_settings WHERE owner_id=?").bind(ownerId).first<Record<string, unknown>>();
  if (!row) throw new Error("No se pudo iniciar la configuración de notificaciones.");
  return {
    internalEnabled: Number(row.internal_enabled) !== 0,
    timezone: String(row.timezone || "America/Santo_Domingo"),
    allDayAlertTime: String(row.all_day_alert_time || "09:00"),
    quietStart: row.quiet_start ? String(row.quiet_start) : null,
    quietEnd: row.quiet_end ? String(row.quiet_end) : null,
    dailySummaryEnabled: Number(row.daily_summary_enabled) === 1,
    dailySummaryTime: String(row.daily_summary_time || "08:00"),
    weeklySummaryEnabled: Number(row.weekly_summary_enabled) === 1,
    weeklySummaryWeekday: Number(row.weekly_summary_weekday || 1),
    weeklySummaryTime: String(row.weekly_summary_time || "08:00"),
    activatedAt: Number(row.activated_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function listNotificationRules(database: D1Database, ownerId: string): Promise<ReminderRule[]> {
  const result = await database.prepare("SELECT * FROM notification_rules WHERE owner_id=? ORDER BY module,notice_type,scope_type,scope_key,offset_minutes,id").bind(ownerId).all<Record<string, unknown>>();
  return result.results.map(row => {
    let condition: Record<string, unknown> = {};
    try { condition = JSON.parse(String(row.condition_json || "{}")) as Record<string, unknown>; } catch { /* Invalid stored rules are inert. */ }
    return {
      id: String(row.id), ruleKey: String(row.rule_key), scopeType: String(row.scope_type) as ReminderRule["scopeType"], scopeKey: String(row.scope_key),
      module: String(row.module) as ReminderRule["module"], noticeType: String(row.notice_type), entityType: row.entity_type ? String(row.entity_type) : null,
      entityId: row.entity_id ? String(row.entity_id) : null, occurrenceKey: row.occurrence_key ? String(row.occurrence_key) : null,
      periodKey: row.period_key ? String(row.period_key) : null, anchor: String(row.anchor), offsetMinutes: Number(row.offset_minutes),
      alertTime: row.alert_time ? String(row.alert_time) : null, internalMode: String(row.internal_mode) as ReminderRule["internalMode"],
      enabled: Number(row.enabled) === 1, condition,
    };
  });
}

function boundedPercent(spent: number, assigned: number) {
  if (assigned <= 0) return 0;
  return Math.max(0, Math.min(10_000, Math.floor(spent * 100 / assigned)));
}
function thresholdValue(rule: ReminderRule) {
  const value = Number(rule.condition?.thresholdPct);
  return Number.isInteger(value) && value >= 1 && value <= 300 ? value : null;
}
function budgetTargetId(categoryId: string, conceptId: string) { return `${categoryId}|${conceptId}`; }
function budgetNotice(data: AppData, categoryId: string, conceptId: string, period: string, spent: number, assigned: number, threshold: number) {
  const category = data.finance.categories.find(item => item.id === categoryId)?.name || "Presupuesto";
  const concept = conceptId ? data.finance.concepts.find(item => item.id === conceptId)?.concept : "";
  const label = concept ? `${category} · ${concept}` : category;
  const currency = data.finance.settings.currency || "DOP";
  const money = (amountMinor: number) => {
    try { return new Intl.NumberFormat("es-DO", { style: "currency", currency }).format(amountMinor / 100); }
    catch { return `${currency} ${(amountMinor / 100).toFixed(2)}`; }
  };
  return {
    title: `${label}: umbral del ${threshold}%`,
    body: `Período ${period} · consumido ${money(spent)} de ${money(assigned)}.`,
  };
}
function budgetThresholds(rules: ReminderRule[], categoryId: string, month: string, conceptId = "") {
  const entityType = conceptId ? "budget_concept" : "budget";
  const entityId = conceptId ? budgetTargetId(categoryId, conceptId) : categoryId;
  return effectiveRules("budgets", "threshold", entityType, entityId, "", rules, month,
    conceptId ? [{ entityType: "budget", entityId: categoryId }] : [])
    .filter(rule => rule.anchor === "period_end")
    .map(rule => ({ rule, threshold: thresholdValue(rule) }))
    .filter((value): value is { rule: ReminderRule; threshold: number } => value.threshold !== null);
}
async function cancelBudgetNotice(database: D1Database, ownerId: string, period: string, entityId: string, threshold: number, now: number) {
  await database.prepare("UPDATE notifications SET cancelled_at=? WHERE owner_id=? AND module='budgets' AND notice_type='threshold' AND entity_id=? AND occurrence_key=? AND event_key LIKE ? AND cancelled_at IS NULL")
    .bind(now, ownerId, entityId, period, `budgets:threshold:${entityId}:${period}:${threshold}:%`).run();
}

/** Budget threshold state is advanced with a compare-and-set update so concurrent tabs create one notice. */
async function sweepBudgetThresholds(database: D1Database, ownerId: string, data: AppData, rules: ReminderRule[], settings: NotificationSettings, now: number) {
  const targets = data.finance.budgets.filter(budget => Number(budget.effectiveAssignedMinor || 0) > 0).map(budget => ({
    period: budget.month, categoryId: budget.categoryId, conceptId: "", entityType: "budget", entityId: budget.categoryId,
    assigned: Number(budget.effectiveAssignedMinor || 0), spent: Number(budget.spentMinor || 0),
  }));
  const conceptPeriods = new Set(data.finance.budgetAllocations.filter(item => item.conceptId).map(item => `${item.month}\u0000${item.categoryId}\u0000${item.conceptId}`));
  for (const entry of conceptPeriods) {
    const [period, categoryId, conceptId] = entry.split("\u0000");
    const assigned = assignedConceptMinor(data, categoryId, conceptId, period);
    if (assigned > 0) targets.push({ period, categoryId, conceptId, entityType: "budget_concept", entityId: budgetTargetId(categoryId, conceptId), assigned, spent: conceptSpentMinor(data, categoryId, conceptId, period) });
  }
  const activeTargets = new Set(targets.map(item => `${item.period}\u0000${item.categoryId}\u0000${item.conceptId}`));
  const states = await database.prepare("SELECT period_key,category_id,concept_id,threshold_pct,last_percent,triggered_at FROM notification_budget_threshold_states WHERE owner_id=?").bind(ownerId).all<Record<string, unknown>>();
  for (const state of states.results) {
    const period = String(state.period_key), categoryId = String(state.category_id), conceptId = String(state.concept_id || ""), threshold = Number(state.threshold_pct);
    const entityId = conceptId ? budgetTargetId(categoryId, conceptId) : categoryId;
    const stillConfigured = activeTargets.has(`${period}\u0000${categoryId}\u0000${conceptId}`)
      && budgetThresholds(rules, categoryId, period, conceptId).some(item => item.threshold === threshold);
    if (!stillConfigured) {
      await cancelBudgetNotice(database, ownerId, period, entityId, threshold, now);
      await database.prepare("DELETE FROM notification_budget_threshold_states WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=?")
        .bind(ownerId, period, categoryId, conceptId, threshold).run();
    }
  }

  for (const target of targets) {
    if (target.assigned <= 0) continue;
    const percent = boundedPercent(target.spent, target.assigned);
    for (const { rule, threshold } of budgetThresholds(rules, target.categoryId, target.period, target.conceptId)) {
      const existing = await database.prepare("SELECT last_percent,triggered_at FROM notification_budget_threshold_states WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=?")
        .bind(ownerId, target.period, target.categoryId, target.conceptId, threshold).first<{ last_percent: number; triggered_at: number | null }>();
      if (!existing) {
        // First observation establishes a baseline and never backfills an old threshold crossing.
        await database.prepare("INSERT INTO notification_budget_threshold_states(owner_id,period_key,category_id,concept_id,threshold_pct,last_percent,triggered_at,updated_at) VALUES(?,?,?,?,?,?,NULL,?) ON CONFLICT(owner_id,period_key,category_id,concept_id,threshold_pct) DO NOTHING")
          .bind(ownerId, target.period, target.categoryId, target.conceptId, threshold, percent, now).run();
        continue;
      }
      if (percent < threshold) {
        await database.prepare("UPDATE notification_budget_threshold_states SET last_percent=?,triggered_at=NULL,updated_at=? WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=?")
          .bind(percent, now, ownerId, target.period, target.categoryId, target.conceptId, threshold).run();
        await cancelBudgetNotice(database, ownerId, target.period, target.entityId, threshold, now);
        continue;
      }
      if (existing.triggered_at !== null) {
        const crossedAt = Number(existing.triggered_at);
        const eventKey = `budgets:threshold:${target.entityId}:${target.period}:${threshold}:${crossedAt}`;
        const alreadyCreated = await database.prepare("SELECT id FROM notifications WHERE owner_id=? AND event_key=?").bind(ownerId, eventKey).first<{ id: string }>();
        if (!alreadyCreated && applyQuietHours(crossedAt, settings.timezone, settings.quietStart, settings.quietEnd) <= now) {
          if (rule) {
            const notice = budgetNotice(data, target.categoryId, target.conceptId, target.period, target.spent, target.assigned, threshold);
            await database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at) VALUES(?,?,?,'budgets','threshold',?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,event_key) DO NOTHING")
              .bind(crypto.randomUUID(), ownerId, eventKey, target.entityType, target.entityId, target.period, rule.ruleKey, notice.title, notice.body, crossedAt, now).run();
          }
        }
        await database.prepare("UPDATE notification_budget_threshold_states SET last_percent=?,updated_at=? WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=?")
          .bind(percent, now, ownerId, target.period, target.categoryId, target.conceptId, threshold).run();
        continue;
      }
      if (Number(existing.last_percent) >= threshold) {
        await database.prepare("UPDATE notification_budget_threshold_states SET last_percent=?,updated_at=? WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=?")
          .bind(percent, now, ownerId, target.period, target.categoryId, target.conceptId, threshold).run();
        continue;
      }
      const crossedAt = now;
      const eventKey = `budgets:threshold:${target.entityId}:${target.period}:${threshold}:${crossedAt}`;
      const eligibleAt = applyQuietHours(now, settings.timezone, settings.quietStart, settings.quietEnd);
      const id = crypto.randomUUID();
      const notice = budgetNotice(data, target.categoryId, target.conceptId, target.period, target.spent, target.assigned, threshold);
      const results = await database.batch([
        database.prepare("UPDATE notification_budget_threshold_states SET last_percent=?,triggered_at=?,updated_at=? WHERE owner_id=? AND period_key=? AND category_id=? AND concept_id=? AND threshold_pct=? AND triggered_at IS NULL AND last_percent<? AND ?>=?")
          .bind(percent, crossedAt, now, ownerId, target.period, target.categoryId, target.conceptId, threshold, threshold, percent, threshold),
        database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at) SELECT ?,?,?,'budgets','threshold',?,?,?,?,?,?,?,? WHERE changes()=1 AND ?>=? ON CONFLICT(owner_id,event_key) DO NOTHING")
          .bind(id, ownerId, eventKey, target.entityType, target.entityId, target.period, rule.ruleKey, notice.title, notice.body, crossedAt, now, now, eligibleAt),
      ]);
      void results;
    }
  }
}

async function reconcileObsolete(database: D1Database, ownerId: string, candidates: { eventKey: string; module: string; entityType: string; entityId: string }[], financeUnlocked: boolean, now: number) {
  const rows = financeUnlocked
    ? await database.prepare("SELECT id,event_key,module,entity_type,entity_id FROM notifications WHERE owner_id=? AND cancelled_at IS NULL AND module<>'budgets'").bind(ownerId).all<Record<string, unknown>>()
    : await database.prepare("SELECT id,event_key,module,entity_type,entity_id FROM notifications WHERE owner_id=? AND cancelled_at IS NULL AND module NOT IN ('obligations','budgets')").bind(ownerId).all<Record<string, unknown>>();
  const liveKeys = new Set(candidates.map(item => item.eventKey));
  const stale = rows.results.filter(row => {
    const moduleName = String(row.module);
    if (!financeUnlocked && notificationIsFinancial(moduleName)) return false;
    return !liveKeys.has(String(row.event_key));
  });
  for (let index = 0; index < stale.length; index += 100) {
    await database.batch(stale.slice(index, index + 100).map(row => database.prepare("UPDATE notifications SET cancelled_at=? WHERE owner_id=? AND id=? AND cancelled_at IS NULL")
      .bind(now, ownerId, String(row.id))));
  }
}

export async function sweepDueNotifications(database: D1Database, ownerId: string, data: AppData, settings: NotificationSettings, now: number, options: { financeUnlocked?: boolean } = {}) {
  if (!settings.internalEnabled) return;
  const financeUnlocked = options.financeUnlocked !== false;
  const rules = await listNotificationRules(database, ownerId);
  const candidates = dueNotifications(data, rules, settings, now, { financeUnlocked });
  const materialized = new Set<string>();
  for (let index = 0; index < candidates.length; index += 100) {
    const chunk = candidates.slice(index, index + 100);
    if (!chunk.length) continue;
    const placeholders = chunk.map(() => "?").join(",");
    const rows = await database.prepare(`SELECT event_key FROM notifications WHERE owner_id=? AND event_key IN (${placeholders})`)
      .bind(ownerId, ...chunk.map(item => item.eventKey)).all<{ event_key: string }>();
    for (const row of rows.results) materialized.add(String(row.event_key));
  }
  const latestPending = new Map<string, typeof candidates[number]>();
  for (const item of candidates) {
    const key = [item.module, item.noticeType, item.entityType, item.entityId, item.occurrenceKey].join("\u0000");
    const previous = latestPending.get(key);
    if (!previous || item.scheduledAt > previous.scheduledAt || item.scheduledAt === previous.scheduledAt && item.eventKey > previous.eventKey)
      latestPending.set(key, item);
  }
  const toMaterialize = [...latestPending.values()].filter(item => !materialized.has(item.eventKey))
    .sort((a, b) => a.scheduledAt - b.scheduledAt || a.eventKey.localeCompare(b.eventKey));
  for (let index = 0; index < toMaterialize.length; index += 100) {
    await database.batch(toMaterialize.slice(index, index + 100).map(item => database.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,event_key) DO NOTHING")
      .bind(crypto.randomUUID(), ownerId, item.eventKey, item.module, item.noticeType, item.entityType, item.entityId, item.occurrenceKey, item.ruleKey, item.title, item.body, item.scheduledAt, now)));
  }
  if (financeUnlocked) await sweepBudgetThresholds(database, ownerId, data, rules, settings, now);
  await reconcileObsolete(database, ownerId, candidates, financeUnlocked, now);
}
