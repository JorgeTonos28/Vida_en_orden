import type { AppData, CalendarEvent, Task } from "../app-types.ts";
import { obligationActiveForMonth } from "../finance-math.ts";
import { baselineReminders, reminderSlot, type NotificationModule, type NoticeCandidate, type NotificationSettings, type ReminderRule } from "./model.ts";

const CATCH_UP_MS = 30 * 86_400_000;
const MAX_OCCURRENCES = 400;
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function datePlusDays(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
function sameRecurrenceDate(event: CalendarEvent, date: string) {
  if (event.status === "cancelled" || date < event.startDate) return false;
  const until = event.recurrenceUntil || event.endDate;
  if (event.recurrence === "none") return date >= event.startDate && date <= event.endDate;
  if (until && date > until) return false;
  const start = new Date(`${event.startDate}T12:00:00Z`), current = new Date(`${date}T12:00:00Z`);
  const diff = Math.floor((current.getTime() - start.getTime()) / 86_400_000);
  if (event.recurrence === "daily") return diff >= 0;
  if (event.recurrence === "weekly") return diff >= 0 && diff % 7 === 0;
  if (event.recurrence === "monthly") return current.getUTCDate() === start.getUTCDate();
  if (event.recurrence === "yearly") return current.getUTCDate() === start.getUTCDate() && current.getUTCMonth() === start.getUTCMonth();
  return false;
}
export function eventOccurrences(event: CalendarEvent, fromDate: string, throughDate: string) {
  if (!validDate(fromDate) || !validDate(throughDate) || throughDate < fromDate || !validDate(event.startDate)) return [];
  const start = event.startDate > fromDate ? event.startDate : fromDate;
  const dates: string[] = [];
  for (let date = start, steps = 0; date <= throughDate && steps < MAX_OCCURRENCES; date = datePlusDays(date, 1), steps++) {
    if (sameRecurrenceDate(event, date)) dates.push(date);
  }
  return dates;
}

export function localTimeToEpoch(date: string, time: string, timezone: string): number | null {
  if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = desired;
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    for (let i = 0; i < 5; i++) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(item => [item.type, item.value]));
      const rendered = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
      const correction = desired - rendered;
      if (correction === 0) return candidate;
      candidate += correction;
    }
  } catch { return null; }
  return null;
}

export function applyQuietHours(epoch: number, timezone: string, quietStart: string | null, quietEnd: string | null): number {
  if (!quietStart || !quietEnd || quietStart === quietEnd) return epoch;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(epoch)).map(item => [item.type, item.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`, time = `${parts.hour}:${parts.minute}`;
    const inside = quietStart < quietEnd ? time >= quietStart && time < quietEnd : time >= quietStart || time < quietEnd;
    if (!inside) return epoch;
    const nextDate = quietStart > quietEnd && time >= quietStart ? datePlusDays(date, 1) : date;
    return localTimeToEpoch(nextDate, quietEnd, timezone) ?? epoch;
  } catch { return epoch; }
}

function recordsForRules(module: string, noticeType: string, rows: ReminderRule[]) {
  const key = `${module}:${noticeType}`;
  const baseline: ReminderRule[] = (baselineReminders[key] || []).map((rule, index) => ({
    id: `baseline-${module}-${noticeType}-${index}`,
    ruleKey: `baseline:${module}:${noticeType}:${rule.anchor}:${rule.offsetMinutes}:${JSON.stringify(rule.condition || {})}`,
    scopeType: "module", scopeKey: `module:${module}:${noticeType}`, module: module as NotificationModule, noticeType,
    entityType: null, entityId: null, occurrenceKey: null, periodKey: null, anchor: rule.anchor,
    offsetMinutes: rule.offsetMinutes, alertTime: null, internalMode: rule.internalMode, enabled: rule.enabled, condition: rule.condition || {},
  }));
  const moduleRules = rows.filter(rule => rule.scopeType === "module" && rule.module === module && rule.noticeType === noticeType);
  const result = [...baseline];
  for (const rule of moduleRules) {
    const slot = reminderSlot(rule), index = result.findIndex(item => reminderSlot(item) === slot);
    if (index >= 0) result[index] = { ...result[index], ...rule, condition: rule.condition || {} };
    else result.push({ ...rule, condition: rule.condition || {} });
  }
  return result;
}

export function effectiveRules(module: string, noticeType: string, entityType: string, entityId: string, occurrenceKey: string, rows: ReminderRule[], periodKey = "", inherited: Array<{ entityType: string; entityId: string }> = []) {
  const result = recordsForRules(module, noticeType, rows);
  const eligibleScopes = new Set([`${entityType}:${entityId}`, ...inherited.map(item => `${item.entityType}:${item.entityId}`)]);
  const scoped = rows.filter(rule => rule.module === module && rule.noticeType === noticeType
    && eligibleScopes.has(`${rule.entityType}:${rule.entityId}`)
    && (!rule.occurrenceKey || rule.occurrenceKey === occurrenceKey)
    && (!rule.periodKey || rule.periodKey === periodKey))
    .sort((a, b) => Number(a.scopeType === "occurrence" || a.scopeType === "period") - Number(b.scopeType === "occurrence" || b.scopeType === "period"));
  for (const rule of scoped) {
    const slot = reminderSlot(rule), index = result.findIndex(item => reminderSlot(item) === slot);
    if (index >= 0) result[index] = { ...result[index], ...rule, condition: rule.condition || {} };
    else result.push(rule);
  }
  return result.filter(rule => rule.enabled && rule.internalMode !== "off");
}

function moneyLabel(amountMinor: number, currency = "DOP") {
  try { return new Intl.NumberFormat("es-DO", { style: "currency", currency }).format(amountMinor / 100); }
  catch { return `${currency} ${(amountMinor / 100).toFixed(2)}`; }
}

function taskNotice(task: Task, noticeType: string, date: string) {
  const label = noticeType === "start" ? "Inicio" : noticeType === "scheduled" ? "Programada" : "Vence";
  const time = noticeType === "scheduled" && task.scheduledStartTime ? ` · ${task.scheduledStartTime}` : "";
  const details = [task.description.trim(), `${label}: ${date}${time}`];
  if (task.estimatedExpenseMinor !== null) details.push(`Estimado de gasto: ${moneyLabel(task.estimatedExpenseMinor)}`);
  return { title: task.title || "Tarea", body: details.join(" · ") };
}

function eventNotice(event: CalendarEvent, date: string) {
  const details = [`Fecha: ${date}${event.startTime ? ` · ${event.startTime}` : ""}`];
  const description = String(event.description || "").trim(), location = String(event.location || "").trim();
  if (description) details.unshift(description);
  if (location) details.push(`Lugar: ${location}`);
  return { title: event.title || "Actividad", body: details.join(" · ") };
}

function obligationNotice(data: AppData, occurrence: AppData["finance"]["occurrences"][number], obligation: AppData["finance"]["obligations"][number]) {
  const kind = obligation.kind === "income" ? "Ingreso" : "Pago";
  const currency = data.finance.settings.currency || "DOP";
  return {
    title: `${kind}: ${obligation.title}`,
    body: [obligation.concept, `Vence: ${occurrence.dueDate}`, `Esperado: ${moneyLabel(occurrence.expectedMinor, currency)}`].filter(Boolean).join(" · "),
  };
}

function shoppingNotice(data: AppData, listId: string, date: string) {
  const list = data.shopping.lists.find(item => String(item.id) === listId);
  if (!list) return { title: "Compra pendiente", body: `Fecha prevista: ${date}` };
  const count = data.shopping.listItems.filter(item => String(item.listId) === listId && ["pending", "partial"].includes(String(item.status))).length;
  return { title: String(list.name || "Lista de compras"), body: `Fecha prevista: ${date} · ${count} ${count === 1 ? "artículo pendiente" : "artículos pendientes"}` };
}

function makeCandidate(module: NotificationModule, noticeType: string, entityType: string, entityId: string, occurrenceKey: string, scheduledAt: number, rule: ReminderRule, anchorDate: string, display?: { title: string; body: string }): NoticeCandidate {
  return {
    // Include the entity and occurrence: module defaults are shared across records and cannot deduplicate by ruleKey alone.
    // The computed trigger time also makes an edited date/time a new, auditable occurrence.
    eventKey: JSON.stringify([rule.ruleKey, entityType, entityId, occurrenceKey, anchorDate, scheduledAt]), module, noticeType, entityType, entityId, occurrenceKey,
    ruleKey: rule.ruleKey, title: display?.title || "Tienes un recordatorio pendiente", body: display?.body || "Abre Vida en Orden para revisar el detalle.", scheduledAt,
  };
}

function localDateAt(epoch: number, timezone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(epoch)).map(item => [item.type, item.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function dueNotifications(data: AppData, rules: ReminderRule[], settings: NotificationSettings, now: number, options: { financeUnlocked?: boolean; candidateScope?: "all" | "non_financial" | "financial" } = {}) {
  if (!settings.internalEnabled) return [];
  const financeUnlocked = options.financeUnlocked !== false;
  const candidateScope = options.candidateScope || "all";
  const startLimit = Math.max(settings.activatedAt, now - CATCH_UP_MS);
  const due: NoticeCandidate[] = [];
  const add = (module: NotificationModule, noticeType: string, entityType: string, entityId: string, occurrenceKey: string, date: string, sourceTime: string, anchor: string, periodKey = "", inherited: Array<{ entityType: string; entityId: string }> = [], displayOverride?: { title: string; body: string }) => {
    if (!validDate(date)) return;
    const candidates = effectiveRules(module, noticeType, entityType, entityId, occurrenceKey, rules, periodKey, inherited).filter(rule => rule.anchor === anchor);
    for (const rule of candidates) {
      const anchorAt = localTimeToEpoch(date, sourceTime || rule.alertTime || settings.allDayAlertTime, settings.timezone);
      if (anchorAt === null) continue;
      // A pre-anchor warning only remains useful while its underlying date/time is still ahead.
      // A zero-offset due/scheduled reminder can still be relevant when the record remains open.
      if (Number(rule.offsetMinutes) > 0 && anchorAt <= now) continue;
      const scheduledAt = anchorAt - Math.max(0, Number(rule.offsetMinutes) || 0) * 60_000;
      const eligibleAt = applyQuietHours(scheduledAt, settings.timezone, settings.quietStart, settings.quietEnd);
      const persistentOverdue = scheduledAt < startLimit && scheduledAt >= settings.activatedAt && date < today && Number(rule.offsetMinutes) === 0
        && (module === "tasks" && noticeType === "due" && anchor === "due"
          || module === "obligations" && noticeType === "due" && anchor === "payment"
          || module === "shopping" && noticeType === "pending" && anchor === "due");
      if (scheduledAt < startLimit && !persistentOverdue || eligibleAt > now) continue;
      const task = module === "tasks" ? data.tasks.find(item => item.id === entityId) : undefined;
      const event = module === "agenda" ? data.events.find(item => item.id === entityId) : undefined;
      const display = task ? taskNotice(task, noticeType, date)
        : event ? eventNotice(event, date)
      : module === "obligations" ? undefined
            : module === "shopping" ? shoppingNotice(data, entityId, date)
              : undefined;
      due.push(makeCandidate(module, noticeType, entityType, entityId, occurrenceKey, scheduledAt, rule, date, displayOverride || display));
    }
  };
  const today = localDateAt(now, settings.timezone);
  const addSummary = (kind: "daily" | "weekly", date: string, time: string) => {
    const entityId = `${kind}:${date}`;
    for (const rule of effectiveRules("summaries", kind, "summary", entityId, date, rules).filter(item => item.anchor === "period_end")) {
      const anchorAt = localTimeToEpoch(date, rule.alertTime || time, settings.timezone);
      if (anchorAt === null) continue;
      const scheduledAt = anchorAt - Math.max(0, Number(rule.offsetMinutes) || 0) * 60_000;
      const eligibleAt = applyQuietHours(scheduledAt, settings.timezone, settings.quietStart, settings.quietEnd);
      if (scheduledAt >= startLimit && eligibleAt <= now) due.push(makeCandidate("summaries", kind, "summary", entityId, date, scheduledAt, rule, date, { title: kind === "daily" ? "Resumen diario" : "Resumen semanal", body: "Abre Vida en Orden para revisar tu actividad." }));
    }
  };
  if (candidateScope !== "financial" && settings.dailySummaryEnabled) addSummary("daily", today, settings.dailySummaryTime);
  if (candidateScope !== "financial" && settings.weeklySummaryEnabled) {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
    if (weekday === settings.weeklySummaryWeekday) addSummary("weekly", today, settings.weeklySummaryTime);
  }

  if (candidateScope !== "financial") for (const task of data.tasks) {
    if (task.done || task.archived) continue;
    const addTask = (noticeType: string, date: string, sourceTime: string, anchor: string) => {
      add("tasks", noticeType, "task", task.id, "", date, sourceTime, anchor);
    };
    if (task.startDate) addTask("start", task.startDate, "", "start");
    if (task.scheduledDate) addTask("scheduled", task.scheduledDate, task.scheduledStartTime, "scheduled");
    if (task.dueDate) addTask("due", task.dueDate, "", "due");
  }
  const horizon = datePlusDays(today, 370);
  if (candidateScope !== "financial") for (const event of data.events) {
    if (["cancelled", "completed"].includes(event.status)) continue;
    for (const date of eventOccurrences(event, today, horizon)) {
      add("agenda", "start", "event", event.id, date, date, event.startTime, "start");
    }
  }
  if (financeUnlocked && candidateScope !== "non_financial") {
    const obligations = new Map(data.finance.obligations.map(item => [item.id, item]));
    for (const occurrence of data.finance.occurrences) {
      if (["paid", "cancelled"].includes(occurrence.status)) continue;
      const obligation = obligations.get(occurrence.obligationId);
      if (!obligation || !obligationActiveForMonth(obligation, occurrence.dueDate.slice(0, 7))) continue;
      add("obligations", "due", "obligation_occurrence", occurrence.id, occurrence.dueDate, occurrence.dueDate, "", "payment", "", [
        { entityType: "obligation", entityId: occurrence.obligationId },
      ], obligationNotice(data, occurrence, obligation));
    }
  }
  if (candidateScope !== "financial") for (const list of data.shopping.lists) {
    const plannedFor = String(list.plannedFor || "");
    if (list.status !== "open" || Number(list.isTemplate) === 1 || !plannedFor) continue;
    add("shopping", "pending", "shopping_list", String(list.id), "", plannedFor, "", "due");
  }
  return [...new Map(due.map(item => [item.eventKey, item])).values()].sort((a, b) => a.scheduledAt - b.scheduledAt || a.eventKey.localeCompare(b.eventKey));
}

export function defaultRulesFor(module: string, noticeType: string) {
  return (baselineReminders[`${module}:${noticeType}`] || []).map((rule, index) => ({
    ...rule, id: `baseline-${module}-${noticeType}-${index}`, ruleKey: `baseline:${module}:${noticeType}:${rule.anchor}:${rule.offsetMinutes}:${JSON.stringify(rule.condition || {})}`,
    scopeType: "module", module, noticeType, entityType: null, entityId: null, occurrenceKey: null, periodKey: null,
    alertTime: null, internalMode: "on", condition: "condition" in rule ? rule.condition : {},
  }));
}
