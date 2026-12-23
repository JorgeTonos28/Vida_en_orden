import { z } from "zod";
import { authenticateMcpRequest, McpAuthenticationError, type McpOwnerPolicy } from "../mcp/auth.ts";
import { readBoundedJson } from "../mcp/plans/limits.ts";
import { PlanError } from "../mcp/plans/types.ts";
import type { AppData } from "../app-types.ts";
import { notificationModules, recordScopeKey, ruleInputSchema, settingsPatchSchema, type NotificationModule, type ReminderRule } from "./model.ts";
import { eventOccurrences } from "./schedule.ts";
import { notificationIsFinancial } from "./privacy.ts";
import { ensureNotificationSettings, listNotificationRules, sweepDueNotifications } from "./store.ts";
import { siteAccessErrorResponse, type AppAccessContext } from "../access/site-access.ts";
import { HOUSEHOLD_SCOPE } from "../data-scopes.ts";

const csrfCookie = "__Host-veo-notification-csrf";
const csrfTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const scopeSchema = z.object({
  scopeType: z.enum(["module", "record", "occurrence", "period"]), module: z.enum(notificationModules), noticeType: z.string().min(1).max(40),
  entityType: z.string().max(40).nullable().optional(), entityId: z.string().max(160).nullable().optional(),
  occurrenceKey: z.string().max(40).nullable().optional(), periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional(),
}).strict();
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("settings.update"), settings: settingsPatchSchema }).strict(),
  z.object({ action: z.literal("rule.save"), ruleId: z.string().min(1).max(160).optional(), rule: ruleInputSchema }).strict(),
  z.object({ action: z.literal("rule.delete"), ruleId: z.string().min(1).max(160) }).strict(),
  z.object({ action: z.literal("rule.reset"), scope: scopeSchema }).strict(),
  z.object({ action: z.literal("read"), notificationId: z.string().min(1).max(160) }).strict(),
  z.object({ action: z.literal("read_all") }).strict(),
  z.object({ action: z.literal("open"), notificationId: z.string().min(1).max(160) }).strict(),
]);
export type NotificationDependencies = {
  database: D1Database; ownerPolicy: McpOwnerPolicy; origin: string; now?: () => number;
  loadData: (ownerId: string, homeScopeId?: string) => Promise<AppData>;
  authorize: (request: Request, scopeId?: string) => Promise<{ appUnlocked: boolean; financeUnlocked: boolean }>;
  resolveAccess?: (request: Request) => Promise<AppAccessContext>;
};

const headers = { "cache-control": "private, no-store, max-age=0", pragma: "no-cache", vary: "Cookie", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const randomToken = () => { const bytes = crypto.getRandomValues(new Uint8Array(32)); let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); };
function json(value: unknown, status = 200, cookies: string[] = []) {
  const responseHeaders = new Headers(headers); responseHeaders.set("content-type", "application/json; charset=utf-8");
  for (const cookie of cookies) responseHeaders.append("set-cookie", cookie);
  return new Response(JSON.stringify(value), { status, headers: responseHeaders });
}
function cookieValue(request: Request, name: string) {
  const entries = (request.headers.get("cookie") || "").split(";").map(item => item.trim()).filter(item => item.startsWith(`${name}=`));
  return entries.length === 1 ? entries[0].slice(name.length + 1) : "";
}
function requireOrigin(request: Request, expectedOrigin: string, post: boolean) {
  let expected: URL;
  try { expected = new URL(expectedOrigin); } catch { throw new PlanError("notifications_unavailable", "El origen de notificaciones no está configurado.", 503); }
  if (expected.protocol !== "https:" || expected.origin !== expectedOrigin || new URL(request.url).origin !== expectedOrigin || post && request.headers.get("origin") !== expectedOrigin)
    throw new PlanError("origin_mismatch", "Origen no autorizado.", 403);
}
function requireCsrf(request: Request) {
  const token = cookieValue(request, csrfCookie);
  if (!csrfTokenSchema.safeParse(token).success || request.headers.get("x-veo-notification-csrf") !== token || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new PlanError("csrf_failed", "Inicia el centro de notificaciones desde Vida en Orden.", 403);
}
function validTimezone(value: string) { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }
function noticeAllowed(module: string, noticeType: string, anchor: string) {
  const choices: Record<string, Record<string, string>> = {
    tasks: { start: "start", scheduled: "scheduled", due: "due" }, agenda: { start: "start" },
    obligations: { due: "payment" }, budgets: { threshold: "period_end" }, shopping: { pending: "due" },
    summaries: { daily: "period_end", weekly: "period_end" },
  };
  return choices[module]?.[noticeType] === anchor;
}
function anchorForNotice(module: string, noticeType: string) {
  const choices: Record<string, Record<string, string>> = {
    tasks: { start: "start", scheduled: "scheduled", due: "due" }, agenda: { start: "start" }, obligations: { due: "payment" },
    budgets: { threshold: "period_end" }, shopping: { pending: "due" }, summaries: { daily: "period_end", weekly: "period_end" },
  };
  return choices[module]?.[noticeType] || "";
}
function moduleEntity(value: ReminderRule) {
  const { scopeType, module, noticeType, anchor, entityType, entityId, occurrenceKey, periodKey } = value;
  if (!noticeAllowed(module, noticeType, anchor)) return false;
  if (scopeType === "module") return !entityType && !entityId && !occurrenceKey && !periodKey;
  if (module === "tasks") return scopeType === "record" && entityType === "task" && !!entityId && !occurrenceKey && !periodKey;
  if (module === "agenda") return entityType === "event" && !!entityId && (scopeType === "record" && !occurrenceKey && !periodKey || scopeType === "occurrence" && !!occurrenceKey && !periodKey);
  if (module === "obligations") return entityType === "obligation" && !!entityId && scopeType === "record" && !occurrenceKey && !periodKey
    || entityType === "obligation_occurrence" && !!entityId && !!occurrenceKey && scopeType === "occurrence" && !periodKey;
  if (module === "budgets") return scopeType === "period" && !!periodKey && !occurrenceKey
    && (entityType === "budget" && !!entityId && !entityId.includes("|")
      || entityType === "budget_concept" && !!entityId && entityId.split("|").length === 2 && entityId.split("|").every(Boolean));
  if (module === "shopping") return entityType === "shopping_list" && !!entityId && scopeType === "record" && !occurrenceKey && !periodKey;
  return false;
}
async function assertReference(rule: ReminderRule, data: AppData) {
  const entityId = rule.entityId || "";
  if (rule.scopeType === "module") return;
  if (rule.entityType === "task") {
    const task = data.tasks.find(value => value.id === entityId);
    if (!task) throw new PlanError("record_not_found", "La tarea no existe o no pertenece al propietario.", 404);
    if (rule.anchor === "start" && !task.startDate || rule.anchor === "scheduled" && !task.scheduledDate || rule.anchor === "due" && !task.dueDate)
      throw new PlanError("notification_anchor_unavailable", "El registro no tiene esa fecha para usarla como disparador.", 409);
  }
  if (rule.entityType === "event") {
    const event = data.events.find(value => value.id === entityId);
    if (!event || !event.startDate) throw new PlanError("record_not_found", "El evento no existe o no tiene una fecha válida.", 404);
    if (rule.occurrenceKey && !eventOccurrences(event, rule.occurrenceKey, rule.occurrenceKey).includes(rule.occurrenceKey))
      throw new PlanError("occurrence_not_found", "La fecha no corresponde a una ocurrencia válida del evento.", 404);
  }
  if (rule.entityType === "obligation") {
    const obligation = data.finance.obligations.find(value => value.id === entityId);
    if (!obligation || !obligation.nextDueDate) throw new PlanError("record_not_found", "La obligación no existe o no tiene un vencimiento válido.", 404);
  }
  if (rule.entityType === "obligation_occurrence") {
    const occurrence = data.finance.occurrences.find(value => value.id === entityId && value.dueDate === rule.occurrenceKey);
    if (!occurrence) throw new PlanError("occurrence_not_found", "La ocurrencia no pertenece a la obligación.", 404);
  }
  if (rule.entityType === "budget") {
    const budget = data.finance.budgets.find(item => item.categoryId === entityId && item.month === rule.periodKey);
    if (!budget) throw new PlanError("period_not_found", "Ese período presupuestario no existe.", 404);
    const threshold = Number(rule.condition.thresholdPct);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 300) throw new PlanError("invalid_threshold", "El umbral debe estar entre 1 % y 300 %.", 400);
  }
  if (rule.entityType === "budget_concept") {
    const [categoryId, conceptId] = entityId.split("|");
    const budget = data.finance.budgets.find(item => item.categoryId === categoryId && item.month === rule.periodKey);
    const allocation = data.finance.budgetAllocations.some(item => item.categoryId === categoryId && item.conceptId === conceptId && item.month === rule.periodKey);
    if (!budget || !allocation) throw new PlanError("period_not_found", "Ese concepto no tiene una asignación en la partida y período seleccionados.", 404);
    const threshold = Number(rule.condition.thresholdPct);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 300) throw new PlanError("invalid_threshold", "El umbral debe estar entre 1 % y 300 %.", 400);
  }
  if (rule.entityType === "shopping_list") {
    const list = data.shopping.lists.find(value => String(value.id) === entityId);
    if (!list || list.status !== "open" || Number(list.isTemplate) === 1) throw new PlanError("record_not_found", "La lista no existe, está cerrada o es una plantilla.", 404);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(list.plannedFor || ""))) throw new PlanError("notification_anchor_unavailable", "Añade una fecha prevista válida a la lista antes de configurar avisos.", 409);
  }
}
function isFinancialRule(rule: ReminderRule) { return notificationIsFinancial(rule.module); }
function isFinancialRow(row: Record<string, unknown>) { return notificationIsFinancial(String(row.module)); }
function publicRule(rule: ReminderRule) {
  return rule;
}
function publicNotice(row: Record<string, unknown>) {
  const moduleName = String(row.module), noticeType = String(row.notice_type);
  return {
    id: String(row.id), module: moduleName, noticeType, entityType: String(row.entity_type),
    entityId: String(row.entity_id), occurrenceKey: String(row.occurrence_key || ""),
    title: String(row.title), body: String(row.body || ""),
    scheduledAt: Number(row.scheduled_at), generatedAt: Number(row.generated_at), readAt: row.read_at === null ? null : Number(row.read_at),
    cancelledAt: row.cancelled_at === null ? null : Number(row.cancelled_at),
  };
}
async function filteredHistory(database: D1Database, ownerId: string, financeUnlocked: boolean, now: number, filters: { module: string; type: string; state: string; limit: number; offset: number }) {
  const clauses = ["owner_id=?", "scheduled_at<=?"];
  const values: unknown[] = [ownerId, now];
  if (!financeUnlocked) clauses.push("module NOT IN ('obligations','budgets')");
  if (filters.module !== "all") { clauses.push("module=?"); values.push(filters.module); }
  if (filters.type !== "all") { clauses.push("notice_type=?"); values.push(filters.type); }
  if (filters.state === "unread") clauses.push("read_at IS NULL AND cancelled_at IS NULL");
  else if (filters.state === "read") clauses.push("read_at IS NOT NULL AND cancelled_at IS NULL");
  else if (filters.state === "cancelled") clauses.push("cancelled_at IS NOT NULL");
  const where = clauses.join(" AND ");
  const [rows, total] = await Promise.all([
    database.prepare(`SELECT * FROM notifications WHERE ${where} ORDER BY scheduled_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(...values, filters.limit, filters.offset).all<Record<string, unknown>>(),
    database.prepare(`SELECT COUNT(*) AS total FROM notifications WHERE ${where}`).bind(...values).first<{ total: number }>(),
  ]);
  return { total: Number(total?.total || 0), notifications: rows.results.map(publicNotice) };
}
async function unreadCount(database: D1Database, ownerId: string, financeUnlocked: boolean, now: number) {
  const financialVisibility = financeUnlocked ? "" : " AND module NOT IN ('obligations','budgets')";
  const result = await database.prepare(`SELECT COUNT(*) AS total FROM notifications WHERE owner_id=? AND read_at IS NULL AND cancelled_at IS NULL AND scheduled_at<=?${financialVisibility}`)
    .bind(ownerId, now).first<{ total: number }>();
  return Number(result?.total || 0);
}
function validateTarget(row: Record<string, unknown>, data: AppData) {
  const moduleName = String(row.module), entityType = String(row.entity_type), entityId = String(row.entity_id), occurrenceKey = String(row.occurrence_key || "");
  if (moduleName === "tasks") {
    const value = data.tasks.find(item => item.id === entityId);
    if (!value || value.done || value.archived) throw new PlanError("notification_target_stale", "La tarea ya no está disponible.", 409);
  } else if (moduleName === "agenda") {
    const value = data.events.find(item => item.id === entityId);
    if (!value || ["cancelled", "completed"].includes(value.status) || !eventOccurrences(value, occurrenceKey, occurrenceKey).includes(occurrenceKey))
      throw new PlanError("notification_target_stale", "El evento ya no tiene esa ocurrencia disponible.", 409);
  } else if (moduleName === "obligations") {
    const value = data.finance.occurrences.find(item => item.id === entityId && item.dueDate === occurrenceKey);
    if (!value || ["paid", "cancelled"].includes(value.status)) throw new PlanError("notification_target_stale", "La obligación ya fue resuelta o dejó de estar disponible.", 409);
  } else if (moduleName === "budgets") {
    if (entityType === "budget_concept") {
      const [categoryId, conceptId] = entityId.split("|");
      if (!categoryId || !conceptId || !data.finance.budgets.some(item => item.categoryId === categoryId && item.month === occurrenceKey)
        || !data.finance.budgetAllocations.some(item => item.categoryId === categoryId && item.conceptId === conceptId && item.month === occurrenceKey))
        throw new PlanError("notification_target_stale", "El concepto presupuestario ya no está disponible.", 409);
      return { module: moduleName, entityType, entityId: categoryId, conceptId, occurrenceKey, periodKey: occurrenceKey, financeProtected: true };
    }
    if (!data.finance.budgets.some(item => item.categoryId === entityId && item.month === occurrenceKey)) throw new PlanError("notification_target_stale", "El período presupuestario ya no está disponible.", 409);
  } else if (moduleName === "shopping") {
    const value = data.shopping.lists.find(item => String(item.id) === entityId);
    if (!value || value.status !== "open" || Number(value.isTemplate) === 1) throw new PlanError("notification_target_stale", "La lista ya no está pendiente.", 409);
  } else if (moduleName !== "summaries" || entityType !== "summary") throw new PlanError("notification_target_stale", "El destino ya no está disponible.", 409);
  return { module: moduleName, entityType, entityId, occurrenceKey, periodKey: moduleName === "budgets" ? occurrenceKey : "", financeProtected: notificationIsFinancial(moduleName) };
}
async function markAllVisible(database: D1Database, ownerId: string, financeUnlocked: boolean, now: number) {
  const financialVisibility = financeUnlocked ? "" : " AND module NOT IN ('obligations','budgets')";
  await database.prepare(`UPDATE notifications SET read_at=? WHERE owner_id=? AND read_at IS NULL AND cancelled_at IS NULL AND scheduled_at<=?${financialVisibility}`)
    .bind(now, ownerId, now).run();
}
function scopedRuleKey(scope: z.infer<typeof scopeSchema>) {
  if (scope.scopeType === "module") return `module:${scope.module}:${scope.noticeType}`;
  if (scope.scopeType === "period") return `period:${scope.entityType}:${scope.entityId}:${scope.noticeType}:${scope.periodKey}`;
  if (scope.scopeType === "occurrence") return `occurrence:${scope.entityType}:${scope.entityId}:${scope.noticeType}:${scope.occurrenceKey}`;
  return recordScopeKey(scope.entityType || "", scope.entityId || "", scope.noticeType, scope.occurrenceKey || "", scope.periodKey || "");
}

export async function handleNotificationRequest(request: Request, dependencies: NotificationDependencies) {
  let failureStage = "request";
  try {
    if (request.method !== "GET" && request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    requireOrigin(request, dependencies.origin, request.method === "POST");
    failureStage = "identity";
    const access = dependencies.resolveAccess
      ? await dependencies.resolveAccess(request)
      : (() => { const actor = authenticateMcpRequest(request, dependencies.ownerPolicy); return { ...actor, tenantId: actor.userId, homeScopeId: HOUSEHOLD_SCOPE, role: "owner" as const }; })();
    const ownerId = access.tenantId, now = dependencies.now?.() ?? Date.now();
    failureStage = "privacy";
    const privacy = await dependencies.authorize(request, ownerId);
    if (!privacy.appUnlocked) throw new PlanError("app_locked", "Desbloquea la aplicación para consultar notificaciones.", 423);

    if (request.method === "GET") {
      failureStage = "settings";
      const settings = await ensureNotificationSettings(dependencies.database, ownerId, now);
      const [data, rules] = await Promise.all([
        settings.internalEnabled
          ? dependencies.loadData(ownerId, access.homeScopeId).catch(error => { failureStage = "source_data"; throw error; })
          : Promise.resolve(null),
        listNotificationRules(dependencies.database, ownerId).catch(error => { failureStage = "configuration"; throw error; }),
      ]);
      let generationStatus: "complete" | "partial" | "skipped" = settings.internalEnabled ? "complete" : "skipped";
      let partialErrors: Array<{ domain: "finance"; stage: string }> = [];
      if (data) {
        failureStage = "generation";
        const generation = await sweepDueNotifications(dependencies.database, ownerId, data, settings, now, {
          financeUnlocked: privacy.financeUnlocked,
          rules,
          onStage: stage => { failureStage = `generation_${stage}`; },
        });
        generationStatus = generation.status;
        partialErrors = generation.partialErrors;
      }
      const params = new URL(request.url).searchParams;
      const moduleFilter = params.get("module") || "all", type = params.get("type") || "all", state = params.get("state") || "unread";
      const rawLimit = params.get("limit"), rawOffset = params.get("offset");
      const parsedLimit = rawLimit === null ? 30 : Number(rawLimit), parsedOffset = rawOffset === null ? 0 : Number(rawOffset);
      if (!Number.isSafeInteger(parsedLimit) || !Number.isSafeInteger(parsedOffset)) throw new PlanError("invalid_filter", "La página solicitada no es válida.", 400);
      const limit = Math.min(100, Math.max(1, parsedLimit));
      const offset = Math.min(100_000, Math.max(0, parsedOffset));
      if (moduleFilter !== "all" && !notificationModules.includes(moduleFilter as NotificationModule)) throw new PlanError("invalid_filter", "El filtro de módulo no es válido.", 400);
      if (!["all", "unread", "read", "cancelled"].includes(state)) throw new PlanError("invalid_filter", "El filtro de estado no es válido.", 400);
      failureStage = "history";
      const [history, unread] = await Promise.all([
        filteredHistory(dependencies.database, ownerId, privacy.financeUnlocked, now, { module: moduleFilter, type, state, limit, offset }),
        unreadCount(dependencies.database, ownerId, privacy.financeUnlocked, now),
      ]);
      const visibleRules = rules.filter(rule => privacy.financeUnlocked || !isFinancialRule(rule)).map(publicRule);
      const csrf = cookieValue(request, csrfCookie), csrfToken = csrfTokenSchema.safeParse(csrf).success ? csrf : randomToken();
      const defaults = { modules: notificationModules, timeZone: settings.timezone, internalEnabledByDefault: true };
      return json({ settings, rules: visibleRules, defaults, notifications: history.notifications, total: history.total, unreadCount: unread, csrfToken, generationStatus, partialErrors }, 200,
        [`${csrfCookie}=${csrfToken}; Path=/; Secure; SameSite=Strict; Max-Age=600`]);
    }

    failureStage = "operation";
    requireCsrf(request);
    const parsed = actionSchema.safeParse(await readBoundedJson(request));
    if (!parsed.success) throw new PlanError("invalid_input", "La configuración de notificaciones no es válida.", 400);
    const action = parsed.data;
    if (action.action === "settings.update") {
      if (action.settings.timezone && !validTimezone(action.settings.timezone)) throw new PlanError("invalid_timezone", "Selecciona una zona horaria IANA válida.", 400);
      const columns: Record<string, string> = {
        internalEnabled: "internal_enabled", timezone: "timezone", allDayAlertTime: "all_day_alert_time", quietStart: "quiet_start", quietEnd: "quiet_end",
        dailySummaryEnabled: "daily_summary_enabled", dailySummaryTime: "daily_summary_time", weeklySummaryEnabled: "weekly_summary_enabled",
        weeklySummaryWeekday: "weekly_summary_weekday", weeklySummaryTime: "weekly_summary_time",
      };
      const pairs = Object.entries(action.settings).map(([key, value]) => [columns[key], typeof value === "boolean" ? Number(value) : value] as const).filter(([column]) => !!column);
      if (!pairs.length) throw new PlanError("invalid_input", "No se recibió una preferencia válida.", 400);
      const sql = pairs.map(([column]) => `${column}=?`).join(",");
      await dependencies.database.prepare(`UPDATE notification_settings SET ${sql},updated_at=? WHERE owner_id=?`).bind(...pairs.map(([, value]) => value), now, ownerId).run();
      return json({ saved: true });
    }

    if (action.action === "rule.save") {
      const raw = action.rule;
      const rule: ReminderRule = {
        id: action.ruleId || crypto.randomUUID(), ruleKey: "", scopeType: raw.scopeType, scopeKey: "", module: raw.module, noticeType: raw.noticeType,
        entityType: raw.entityType || null, entityId: raw.entityId || null, occurrenceKey: raw.occurrenceKey || null, periodKey: raw.periodKey || null,
        anchor: raw.anchor, offsetMinutes: raw.offsetMinutes, alertTime: raw.alertTime || null, internalMode: raw.internalMode, enabled: raw.enabled, condition: raw.condition,
      };
      if (!moduleEntity(rule)) throw new PlanError("invalid_reference", "El alcance y el disparador no corresponden al módulo seleccionado.", 400);
      const data = await dependencies.loadData(ownerId, access.homeScopeId);
      if (isFinancialRule(rule) && !privacy.financeUnlocked) throw new PlanError("finance_locked", "Desbloquea Finanzas para configurar estos recordatorios.", 423);
      await assertReference(rule, data);
      rule.scopeKey = scopedRuleKey(rule);
      rule.ruleKey = `${rule.scopeKey}:${rule.anchor}:${rule.offsetMinutes}:${JSON.stringify(Object.fromEntries(Object.entries(rule.condition).sort(([a], [b]) => a.localeCompare(b))))}`;
      const duplicate = await dependencies.database.prepare("SELECT id FROM notification_rules WHERE owner_id=? AND rule_key=? AND id<>?").bind(ownerId, rule.ruleKey, rule.id).first<{ id: string }>();
      if (duplicate) throw new PlanError("duplicate_rule", "Ya existe un recordatorio con esa misma anticipación y condición en este alcance.", 409);
      if (action.ruleId) {
        const existing = await dependencies.database.prepare("SELECT module,entity_type,entity_id FROM notification_rules WHERE owner_id=? AND id=?").bind(ownerId, action.ruleId).first<Record<string, unknown>>();
        if (!existing) throw new PlanError("rule_not_found", "No se encontró esa regla para editarla.", 404);
        if (!privacy.financeUnlocked && notificationIsFinancial(String(existing.module)))
          throw new PlanError("rule_not_found", "No se encontró esa regla para editarla.", 404);
        await dependencies.database.prepare("UPDATE notification_rules SET rule_key=?,scope_type=?,scope_key=?,module=?,notice_type=?,entity_type=?,entity_id=?,occurrence_key=?,period_key=?,anchor=?,offset_minutes=?,alert_time=?,internal_mode=?,enabled=?,condition_json=?,updated_at=? WHERE owner_id=? AND id=?")
          .bind(rule.ruleKey, rule.scopeType, rule.scopeKey, rule.module, rule.noticeType, rule.entityType, rule.entityId, rule.occurrenceKey, rule.periodKey, rule.anchor, rule.offsetMinutes, rule.alertTime, rule.internalMode, Number(rule.enabled), JSON.stringify(rule.condition), now, ownerId, rule.id).run();
      } else {
        await dependencies.database.prepare("INSERT INTO notification_rules(id,owner_id,rule_key,scope_type,scope_key,module,notice_type,entity_type,entity_id,occurrence_key,period_key,anchor,offset_minutes,alert_time,internal_mode,enabled,condition_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,rule_key) DO UPDATE SET enabled=excluded.enabled,internal_mode=excluded.internal_mode,alert_time=excluded.alert_time,condition_json=excluded.condition_json,updated_at=excluded.updated_at")
          .bind(rule.id, ownerId, rule.ruleKey, rule.scopeType, rule.scopeKey, rule.module, rule.noticeType, rule.entityType, rule.entityId, rule.occurrenceKey, rule.periodKey, rule.anchor, rule.offsetMinutes, rule.alertTime, rule.internalMode, Number(rule.enabled), JSON.stringify(rule.condition), now, now).run();
      }
      return json({ saved: true, rule });
    }

    if (action.action === "rule.delete") {
      const existing = await dependencies.database.prepare("SELECT module,entity_type,entity_id FROM notification_rules WHERE owner_id=? AND id=?").bind(ownerId, action.ruleId).first<Record<string, unknown>>();
      if (!existing) throw new PlanError("rule_not_found", "No se encontró esa regla.", 404);
      if (!privacy.financeUnlocked && notificationIsFinancial(String(existing.module)))
        throw new PlanError("rule_not_found", "No se encontró esa regla.", 404);
      await dependencies.database.prepare("DELETE FROM notification_rules WHERE owner_id=? AND id=?").bind(ownerId, action.ruleId).run();
      return json({ deleted: true });
    }

    if (action.action === "rule.reset") {
      const scope = action.scope;
      const probe = { ...scope, anchor: anchorForNotice(scope.module, scope.noticeType), offsetMinutes: 0, internalMode: "inherit", enabled: true, condition: scope.module === "budgets" ? { thresholdPct: 80 } : {} } as ReminderRule;
      if (!moduleEntity(probe)) throw new PlanError("invalid_reference", "El alcance no es válido.", 400);
      const data = await dependencies.loadData(ownerId, access.homeScopeId);
      if (isFinancialRule(probe) && !privacy.financeUnlocked) throw new PlanError("finance_locked", "Desbloquea Finanzas para restaurar estas preferencias.", 423);
      await assertReference(probe, data);
      const scopeKey = scopedRuleKey(probe);
      await dependencies.database.prepare("DELETE FROM notification_rules WHERE owner_id=? AND scope_key=? AND module=? AND notice_type=?").bind(ownerId, scopeKey, scope.module, scope.noticeType).run();
      return json({ reset: true });
    }

    if (action.action === "read_all") {
      await markAllVisible(dependencies.database, ownerId, privacy.financeUnlocked, now);
      return json({ read: true });
    }

    const row = await dependencies.database.prepare("SELECT * FROM notifications WHERE owner_id=? AND id=?").bind(ownerId, action.notificationId).first<Record<string, unknown>>();
    if (!row) throw new PlanError("notification_not_found", "No se encontró esa notificación.", 404);
    if (Number(row.scheduled_at) > now) throw new PlanError("notification_not_found", "No se encontró esa notificación.", 404);
    // Use the same not-found response for hidden records so a caller cannot probe finance-linked IDs.
    if (isFinancialRow(row) && !privacy.financeUnlocked) throw new PlanError("notification_not_found", "No se encontró esa notificación.", 404);
    if (action.action === "open") {
      if (row.cancelled_at !== null) throw new PlanError("notification_target_stale", "Este aviso fue cancelado porque el registro cambió.", 409);
      const data = await dependencies.loadData(ownerId, access.homeScopeId);
      const target = validateTarget(row, data);
      await dependencies.database.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE owner_id=? AND id=? AND cancelled_at IS NULL").bind(now, ownerId, action.notificationId).run();
      return json({ opened: true, target });
    }
    await dependencies.database.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE owner_id=? AND id=?").bind(now, ownerId, action.notificationId).run();
    return json({ read: true });
  } catch (error) {
    const accessError = siteAccessErrorResponse(error);
    if (accessError) return accessError;
    if (error instanceof PlanError) return json({ error: error.code, message: error.message }, error.status);
    if (error instanceof McpAuthenticationError) return json({ error: error.code, message: error.message }, error.status);
    return json({ error: "notifications_unavailable", failureStage, message: "No se pudo consultar o guardar la configuración de notificaciones." }, 503);
  }
}
