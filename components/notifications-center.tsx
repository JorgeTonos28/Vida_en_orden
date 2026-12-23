"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AppData } from "@/lib/app-types";
import { eventOccurrences, effectiveRules, localTimeToEpoch } from "@/lib/notifications/schedule";
import type { ReminderRule } from "@/lib/notifications/model";
import { Modal } from "@/components/v2-modules";

export type NotificationModuleKey = "tasks" | "agenda" | "obligations" | "budgets" | "shopping" | "summaries";
export type NotificationRecord = { entityType: string; entityId: string; occurrenceKey?: string; periodKey?: string; conceptId?: string };
export type NotificationTarget = { module: NotificationModuleKey; entityType: string; entityId: string; occurrenceKey: string; periodKey?: string; conceptId?: string; financeProtected?: boolean };
export type NotificationButtonRenderer = (module: NotificationModuleKey, record?: NotificationRecord, context?: "module" | "record") => ReactNode;
type Rule = NotificationRecord & { id: string; scopeType: "module" | "record" | "occurrence" | "period"; module: NotificationModuleKey; noticeType: string; anchor: string; offsetMinutes: number; alertTime: string | null; internalMode: "inherit" | "on" | "off"; enabled: boolean; condition: Record<string, unknown> };
type Notice = NotificationTarget & { id: string; noticeType: string; title: string; body: string; scheduledAt: number; generatedAt: number; readAt: number | null; cancelledAt: number | null };
type Settings = { internalEnabled: boolean; timezone: string; allDayAlertTime: string; quietStart: string | null; quietEnd: string | null; dailySummaryEnabled: boolean; dailySummaryTime: string; weeklySummaryEnabled: boolean; weeklySummaryWeekday: number; weeklySummaryTime: string };
type Center = { settings: Settings; rules: Rule[]; notifications: Notice[]; total: number; unreadCount: number; csrfToken: string;
  generationStatus?: "complete" | "partial" | "skipped"; partialErrors?: Array<{ domain: "finance"; stage: string }> };
type ModuleKey = NotificationModuleKey;
type Scope = "module" | "record" | "occurrence" | "period";
type NotificationFailureStage = "identity" | "privacy" | "settings" | "source_data" | "configuration" | "generation" | "generation_candidate_selection" | "generation_existing_key_lookup" | "generation_notice_materialization" | "generation_budget_thresholds" | "generation_stale_notice_reconciliation" | "history" | "operation";
const failureMessages: Record<NotificationFailureStage, string> = {
  identity: "No se pudo validar la identidad para cargar los avisos.",
  privacy: "No se pudo comprobar el estado de privacidad. Vuelve a comprobar la sesión.",
  settings: "No se pudo leer la configuración del centro interno.",
  source_data: "No se pudieron cargar las tareas y registros que alimentan los avisos.",
  configuration: "No se pudieron leer las reglas guardadas del centro interno.",
  generation: "No se pudieron evaluar o guardar los avisos internos.",
  generation_candidate_selection: "No se pudieron evaluar las reglas de avisos internos.",
  generation_existing_key_lookup: "No se pudo comprobar si los avisos ya existían.",
  generation_notice_materialization: "No se pudieron guardar los avisos internos.",
  generation_budget_thresholds: "No se pudieron evaluar los avisos de presupuesto.",
  generation_stale_notice_reconciliation: "No se pudo reconciliar el historial de avisos.",
  history: "No se pudo recuperar el historial de avisos.",
  operation: "No se pudo completar la operación del centro interno.",
};
const moduleLabels: Record<ModuleKey, string> = { tasks: "Tareas", agenda: "Planificación", obligations: "Obligaciones", budgets: "Presupuestos", shopping: "Compras", summaries: "Resúmenes" };
const noticeTypes: Record<ModuleKey, Array<{ id: string; label: string; anchor: string }>> = {
  tasks: [{ id: "start", label: "Inicio", anchor: "start" }, { id: "scheduled", label: "Fecha programada", anchor: "scheduled" }, { id: "due", label: "Fecha límite y atraso", anchor: "due" }],
  agenda: [{ id: "start", label: "Inicio del evento", anchor: "start" }],
  obligations: [{ id: "due", label: "Cobro o pago", anchor: "payment" }],
  budgets: [{ id: "threshold", label: "Umbral presupuestario", anchor: "period_end" }],
  shopping: [{ id: "pending", label: "Compra prevista", anchor: "due" }],
  summaries: [{ id: "daily", label: "Resumen diario", anchor: "period_end" }, { id: "weekly", label: "Resumen semanal", anchor: "period_end" }],
};
const formatDate = (value: number, timezone = "America/Santo_Domingo") => new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(value));
const formatOffset = (value: number) => value === 0 ? "al momento" : value % 1440 === 0 ? `${value / 1440} día(s) antes` : value % 60 === 0 ? `${value / 60} hora(s) antes` : `${value} minuto(s) antes`;
const csrfCookie = () => typeof document === "undefined" ? "" : document.cookie.split(";").map(part => part.trim()).find(part => part.startsWith("__Host-veo-notification-csrf="))?.slice("__Host-veo-notification-csrf=".length) || "";

export function NotificationsCenterButton({ data, module = "tasks", record, moduleContext = false, financeUnlocked = true, poll = false, onOpen, onPrivacyExpired }:
  { data: AppData; module?: ModuleKey; record?: NotificationRecord; moduleContext?: boolean; financeUnlocked?: boolean; poll?: boolean; onOpen?: (target: NotificationTarget) => void; onPrivacyExpired?: () => void }) {
  const [open, setOpen] = useState(false), [payload, setPayload] = useState<Center | null>(null), [payloadFinanceUnlocked, setPayloadFinanceUnlocked] = useState(false), [lastFinanceLocked, setLastFinanceLocked] = useState(false), [csrf, setCsrf] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [tab, setTab] = useState<"inbox" | "rules" | "settings">(record ? "rules" : "inbox");
  const [filterModule, setFilterModule] = useState("all"), [filterType, setFilterType] = useState("all"), [filterState, setFilterState] = useState("unread"), [offset, setOffset] = useState(0);
  const [editingRuleId, setEditingRuleId] = useState("");
  const [previewNow, setPreviewNow] = useState(0);
  const [form, setForm] = useState({ module, scopeType: (record ? record.occurrenceKey ? "occurrence" : record.periodKey ? "period" : "record" : "module") as Scope,
    entityType: record?.entityType || "", entityId: record?.entityId || "", occurrenceKey: record?.occurrenceKey || "", periodKey: record?.periodKey || "",
    noticeType: noticeTypes[module][0].id, offset: "0", unit: "minutes", alertTime: "09:00", internalMode: "inherit" as Rule["internalMode"], threshold: "80" });
  const [ruleView, setRuleView] = useState<"module" | "record">(record ? "record" : "module");
  const dataFinanceLocked = !financeUnlocked || (data as AppData & { financeLocked?: boolean }).financeLocked === true;
  if (lastFinanceLocked !== dataFinanceLocked) {
    setLastFinanceLocked(dataFinanceLocked);
    setPayload(null);
    setOpen(false);
  }
  const displayPayload = useMemo(() => {
    if (!payload || !dataFinanceLocked || !payloadFinanceUnlocked) return payload;
    const notifications = payload.notifications.filter(item => item.module !== "obligations" && item.module !== "budgets");
    return { ...payload, notifications, rules: payload.rules.filter(rule => rule.module !== "obligations" && rule.module !== "budgets"), total: Math.min(payload.total, notifications.length), unreadCount: 0 };
  }, [payload, payloadFinanceUnlocked, dataFinanceLocked]);
  const choices = useMemo(() => {
    const tasks = data.tasks.filter(item => !item.archived).map(item => ({ id: item.id, label: item.title, kind: "task" }));
    const events = data.events.filter(item => item.status !== "cancelled" && item.status !== "completed").map(item => ({ id: item.id, label: item.title, kind: "event" }));
    const obligations = dataFinanceLocked ? [] : data.finance.obligations.filter(item => item.active).map(item => ({ id: item.id, label: item.title, kind: "obligation" }));
    const budgets = dataFinanceLocked ? [] : [
      ...data.finance.budgets.map(item => ({ id: `${item.categoryId}|${item.month}`, label: `${data.finance.categories.find(c => c.id === item.categoryId)?.name || "Partida"} · ${item.month}`, kind: "budget" })),
      ...[...new Map(data.finance.budgetAllocations.filter(item => item.conceptId).map(item => [`${item.categoryId}|${item.month}|${item.conceptId}`, item])).values()]
        .map(item => ({ id: `${item.categoryId}|${item.month}|${item.conceptId}`, label: `${data.finance.categories.find(c => c.id === item.categoryId)?.name || "Partida"} · ${data.finance.concepts.find(c => c.id === item.conceptId)?.concept || item.concept} · ${item.month}`, kind: "budget_concept" })),
    ];
    const shopping = data.shopping.lists.filter(item => item.status === "open" && !item.isTemplate).map(item => ({ id: String(item.id), label: String(item.name || "Lista"), kind: "shopping_list" }));
    return { tasks, events, obligations, budgets, shopping };
  }, [data, dataFinanceLocked]);
  const type = noticeTypes[form.module].find(item => item.id === form.noticeType) || noticeTypes[form.module][0];
  const refresh = useCallback(async (filters?: { page?: boolean }) => {
    const params = new URLSearchParams({ module: filterModule, type: filterType, state: filterState, limit: "30", offset: String(filters?.page ? offset : 0) });
    const response = await fetch(`/api/notifications?${params.toString()}`, { cache: "no-store", credentials: "same-origin" });
    const result = await response.json() as Center & { message?: string; error?: string; failureStage?: NotificationFailureStage };
    if (!response.ok) { if (response.status === 423) onPrivacyExpired?.(); throw new Error((result.failureStage && failureMessages[result.failureStage]) || result.message || result.error || "No se pudo consultar el centro de notificaciones."); }
    setPayload(result); setPayloadFinanceUnlocked(!dataFinanceLocked); setCsrf(result.csrfToken); setError("");
  }, [dataFinanceLocked, filterModule, filterState, filterType, offset, onPrivacyExpired]);
  useEffect(() => {
    if (!poll) return;
    let active = true;
    const check = () => { if (active && document.visibilityState === "visible") void refresh().catch(reason => setError(reason instanceof Error ? reason.message : "No se pudo actualizar el centro.")); };
    check();
    const interval = window.setInterval(check, 5 * 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("veo:notification-reconcile", check);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); window.removeEventListener("veo:notification-reconcile", check); };
  }, [poll, refresh]);
  const post = async (body: Record<string, unknown>) => {
    const token = csrfCookie() || csrf;
    if (!token) throw new Error("La sesión del centro expiró. Ciérralo y vuelve a abrirlo.");
    const response = await fetch("/api/notifications", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json", "x-veo-notification-csrf": token }, body: JSON.stringify(body) });
    const result = await response.json() as Record<string, unknown> & { message?: string; error?: string };
    if (!response.ok) { if (response.status === 423) onPrivacyExpired?.(); throw new Error(result.message || result.error || "No se pudo guardar."); }
    return result;
  };
  const run = async (work: () => Promise<unknown>) => { setBusy(true); setError(""); try { await work(); await refresh(); } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo completar la operación."); } finally { setBusy(false); } };
  const openCenter = () => { setError(""); setPreviewNow(Date.now()); setTab(record || moduleContext ? "rules" : "inbox"); setRuleView(record ? "record" : "module"); setForm(current => ({ ...current, module, scopeType: record ? record.occurrenceKey ? "occurrence" : record.periodKey ? "period" : "record" : "module", entityType: record?.entityType || "", entityId: record?.conceptId ? `${record.entityId}|${record.periodKey || ""}|${record.conceptId}` : record?.entityId || "", occurrenceKey: record?.occurrenceKey || "", periodKey: record?.periodKey || "", noticeType: noticeTypes[module][0].id })); setOpen(true); void refresh().catch(reason => setError(reason instanceof Error ? reason.message : "No se pudo cargar.")); };
  const changeModule = (next: ModuleKey) => setForm(current => ({ ...current, module: next, entityType: "", entityId: "", occurrenceKey: "", periodKey: "", noticeType: noticeTypes[next][0].id, scopeType: "module" }));
  const currentChoices = form.module === "tasks" ? choices.tasks : form.module === "agenda" ? choices.events : form.module === "obligations" ? choices.obligations : form.module === "budgets" ? choices.budgets : form.module === "shopping" ? choices.shopping : [];
  const budgetParts = form.module === "budgets" ? form.entityId.split("|") : [];
  const normalizedEntityId = form.module === "budgets" && form.entityType === "budget_concept" && budgetParts.length === 3
    ? `${budgetParts[0]}|${budgetParts[2]}` : form.module === "budgets" && form.entityType === "budget" && budgetParts.length >= 2 ? budgetParts[0] : form.entityId;
  const normalizedPeriodKey = form.module === "budgets" && budgetParts.length >= 2 ? budgetParts[1] : form.periodKey;
  const matchingRules = (displayPayload?.rules || []).filter(rule => rule.module === form.module && rule.noticeType === form.noticeType && (rule.scopeType === "module" ? ruleView === "module" : ruleView === "record" && rule.entityType === form.entityType && rule.entityId === normalizedEntityId && (rule.occurrenceKey || "") === (form.occurrenceKey || "") && (rule.periodKey || "") === (normalizedPeriodKey || "")));
  const ruleContextEntityType = record?.entityType || form.entityType || (form.module === "summaries" ? "summary" : form.module === "budgets" ? "budget" : form.module === "shopping" ? "shopping_list" : form.module === "agenda" ? "event" : form.module === "obligations" ? "obligation" : "task");
  const ruleContextEntityId = record?.conceptId ? `${record.entityId}|${record.conceptId}` : record?.entityId || normalizedEntityId || (form.module === "summaries" ? `${form.noticeType}:` : "");
  const ruleContextOccurrence = record?.occurrenceKey || form.occurrenceKey || "";
  const ruleContextPeriod = record?.periodKey || normalizedPeriodKey || "";
  const inheritedContext = form.module === "obligations" && ruleContextEntityType === "obligation_occurrence"
    ? [{ entityType: "obligation", entityId: data.finance.occurrences.find(item => item.id === ruleContextEntityId)?.obligationId || "" }].filter(item => !!item.entityId)
    : form.module === "budgets" && ruleContextEntityType === "budget_concept"
      ? [{ entityType: "budget", entityId: ruleContextEntityId.split("|")[0] }]
    : [];
  const effectiveDisplayRules = effectiveRules(form.module, form.noticeType, ruleContextEntityType, ruleContextEntityId, ruleContextOccurrence,
    (displayPayload?.rules || []) as unknown as ReminderRule[], ruleContextPeriod, inheritedContext);
  const saveRule = () => run(async () => {
    const selected = currentChoices.find(item => item.id === form.entityId);
    const offsetMinutes = Math.max(0, Number(form.offset) || 0) * (form.unit === "days" ? 1440 : form.unit === "hours" ? 60 : 1);
    const condition = form.module === "budgets" ? { thresholdPct: Number(form.threshold) } : {};
    const payloadRule = {
      scopeType: form.scopeType, module: form.module, noticeType: form.noticeType,
      entityType: form.scopeType === "module" ? null : selected?.kind || form.entityType || null,
      entityId: form.scopeType === "module" ? null : selected?.kind === "budget" ? selected.id.split("|")[0]
        : selected?.kind === "budget_concept" ? `${selected.id.split("|")[0]}|${selected.id.split("|")[2]}` : selected?.id || normalizedEntityId || null,
      occurrenceKey: form.scopeType === "occurrence" ? form.occurrenceKey || null : null,
      periodKey: form.module === "budgets" ? selected?.kind === "budget" || selected?.kind === "budget_concept" ? selected.id.split("|")[1] : normalizedPeriodKey || null : null,
      anchor: type.anchor, offsetMinutes, alertTime: form.alertTime, internalMode: form.internalMode, enabled: true, condition,
    };
    await post({ action: "rule.save", ruleId: editingRuleId || undefined, rule: payloadRule });
    setEditingRuleId(""); setForm(current => ({ ...current, offset: "0", internalMode: "inherit" }));
  });
  const editRule = (rule: Rule) => {
    setEditingRuleId(rule.id); setRuleView(rule.scopeType === "module" ? "module" : "record");
    const unit = rule.offsetMinutes % 1440 === 0 ? "days" : rule.offsetMinutes % 60 === 0 ? "hours" : "minutes";
    const value = unit === "days" ? rule.offsetMinutes / 1440 : unit === "hours" ? rule.offsetMinutes / 60 : rule.offsetMinutes;
    const budgetEntity = rule.module === "budgets" && rule.periodKey ? rule.entityType === "budget_concept" ? `${rule.entityId.split("|")[0]}|${rule.periodKey}|${rule.entityId.split("|")[1]}` : `${rule.entityId}|${rule.periodKey}` : rule.entityId || "";
    setForm(current => ({ ...current, module: rule.module, scopeType: rule.scopeType, entityType: rule.entityType || "", entityId: budgetEntity, occurrenceKey: rule.occurrenceKey || "", periodKey: rule.periodKey || "", noticeType: rule.noticeType, offset: String(value), unit, alertTime: rule.alertTime || "09:00", internalMode: rule.internalMode, threshold: String(rule.condition.thresholdPct || 80) }));
  };
  const effectiveOrigin = matchingRules.length ? "Configuración individual" : (displayPayload?.rules || []).some(rule => rule.module === form.module && rule.noticeType === form.noticeType && rule.scopeType === "module") ? "Regla general del módulo" : "Regla predeterminada del módulo";
  const showFinanceModule = !dataFinanceLocked;
  const visibleTypes = filterModule === "all"
    ? [...new Set(Object.values(noticeTypes).flatMap(items => items.map(item => item.id)))]
    : noticeTypes[filterModule as ModuleKey].map(item => item.id);
  const rulePreview = (() => {
    if (!displayPayload || form.module === "budgets") return [] as Array<{ at: number; label: string }>;
    const timezone = displayPayload.settings.timezone;
    const localDate = (epoch: number) => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(epoch)).map(part => [part.type, part.value]));
      return `${parts.year}-${parts.month}-${parts.day}`;
    };
    if (!previewNow) return [];
    const today = localDate(previewNow);
    const selectedTask = data.tasks.find(item => item.id === ruleContextEntityId);
    const selectedEvent = data.events.find(item => item.id === ruleContextEntityId);
    const selectedOccurrence = data.finance.occurrences.find(item => item.id === ruleContextEntityId);
    const selectedObligation = data.finance.obligations.find(item => item.id === ruleContextEntityId);
    const selectedList = data.shopping.lists.find(item => String(item.id) === ruleContextEntityId);
    let dates: string[] = [];
    let sourceTime = "";
    if (form.module === "tasks" && selectedTask) {
      const date = form.noticeType === "start" ? selectedTask.startDate : form.noticeType === "scheduled" ? selectedTask.scheduledDate : selectedTask.dueDate;
      dates = date ? [date] : [];
      sourceTime = form.noticeType === "scheduled" ? selectedTask.scheduledStartTime : "";
    } else if (form.module === "agenda" && selectedEvent) {
      dates = ruleContextOccurrence ? [ruleContextOccurrence] : eventOccurrences(selectedEvent, today, `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`).slice(0, 2);
      sourceTime = selectedEvent.startTime;
    } else if (form.module === "obligations") {
      if (selectedOccurrence) dates = [selectedOccurrence.dueDate];
      else if (selectedObligation) dates = data.finance.occurrences.filter(item => item.obligationId === selectedObligation.id && !["paid", "cancelled"].includes(item.status)).map(item => item.dueDate).sort().slice(0, 2);
    } else if (form.module === "shopping" && selectedList?.plannedFor) dates = [String(selectedList.plannedFor)];
    else if (form.module === "summaries") dates = [today];
    return effectiveDisplayRules.flatMap(rule => dates.flatMap(date => {
      const anchorAt = localTimeToEpoch(date, sourceTime || rule.alertTime || displayPayload.settings.allDayAlertTime, timezone);
      if (anchorAt === null) return [];
      const at = anchorAt - rule.offsetMinutes * 60_000;
      return at >= previewNow ? [{ at, label: formatOffset(rule.offsetMinutes) }] : [];
    })).sort((a, b) => a.at - b.at).slice(0, 3);
  })();
  const targetOpen = (item: Notice) => run(async () => {
    const result = await post({ action: "open", notificationId: item.id }) as { target?: NotificationTarget };
    if (!result.target) throw new Error("No se pudo validar el destino del aviso.");
    onOpen?.(result.target); setOpen(false);
  });
  const resetContext = () => run(() => post({ action: "rule.reset", scope: { scopeType: form.scopeType, module: form.module, noticeType: form.noticeType, entityType: form.entityType || null, entityId: normalizedEntityId || null, occurrenceKey: form.occurrenceKey || null, periodKey: normalizedPeriodKey || null } }));
  const updateSetting = (settings: Partial<Settings>) => run(() => post({ action: "settings.update", settings }));
  return <>
    <button type="button" className="notificationBell" aria-label={`Notificaciones, ${displayPayload?.unreadCount || 0} sin leer`} title={record ? "Configurar recordatorios de este registro" : "Centro de notificaciones"} onClick={openCenter}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <b>{record ? "Recordatorios" : "Notificaciones"}</b>{!!displayPayload?.unreadCount && !record && <i>{displayPayload.unreadCount > 99 ? "99+" : displayPayload.unreadCount}</i>}
    </button>
    {open && typeof document !== "undefined" && createPortal(<Modal title={record ? "Recordatorios de este registro" : "Centro de notificaciones"} onClose={() => setOpen(false)} wide>
      <div className="notificationCenter">
        <div className="notificationTabs" role="tablist" aria-label="Secciones de notificaciones">{([ ["inbox", "Avisos"], ["rules", "Recordatorios"], ["settings", "Preferencias"] ] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}{id === "inbox" && displayPayload?.unreadCount ? ` · ${displayPayload.unreadCount}` : ""}</button>)}</div>
        {error && <div className="notificationError" role="alert">{error}</div>}
        {!displayPayload && !error && <div className="empty compactEmpty">Cargando avisos internos…</div>}
        {displayPayload && tab === "inbox" && <section className="notificationPanel">
          {displayPayload.generationStatus === "partial" && <div className="infoBox" role="alert">El historial y los avisos no financieros se cargaron. Algunos avisos de Finanzas no se pudieron actualizar; vuelve a abrir el centro para reintentarlo.</div>}
          <div className="notificationFilters"><label>Módulo<select value={filterModule} onChange={event => { setFilterModule(event.target.value); setFilterType("all"); setOffset(0); }}><option value="all">Todos</option>{Object.entries(moduleLabels).filter(([id]) => showFinanceModule || !["obligations", "budgets"].includes(id)).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label>Tipo<select value={filterType} onChange={event => { setFilterType(event.target.value); setOffset(0); }}><option value="all">Todos</option>{visibleTypes.map(value => <option key={value}>{value}</option>)}</select></label>
            <label>Estado<select value={filterState} onChange={event => { setFilterState(event.target.value); setOffset(0); }}><option value="unread">Sin leer</option><option value="read">Leídos</option><option value="cancelled">Cancelados</option><option value="all">Todos</option></select></label>
            <button type="button" disabled={busy || !displayPayload.unreadCount} onClick={() => run(() => post({ action: "read_all" }))}>Marcar todo como leído</button>
          </div>
          {displayPayload.notifications.length ? displayPayload.notifications.map(item => <article className={`notificationItem ${item.readAt ? "read" : "unread"} ${item.cancelledAt ? "cancelled" : ""}`} key={item.id}><div><span>{moduleLabels[item.module]} · {item.noticeType}{item.cancelledAt ? " · Cancelado" : ""}</span><b>{item.title}</b><p>{item.body}</p><small>Programado {formatDate(item.scheduledAt)}{item.generatedAt > item.scheduledAt ? ` · registrado ${formatDate(item.generatedAt)}` : ""}</small></div><div className="notificationItemActions">{!item.cancelledAt && <button type="button" disabled={busy} onClick={() => void targetOpen(item)}>Abrir registro</button>}{!item.readAt && <button type="button" disabled={busy} onClick={() => run(() => post({ action: "read", notificationId: item.id }))}>Marcar leído</button>}</div></article>) : <div className="empty compactEmpty">{filterState === "unread" ? "No hay avisos sin leer." : "No hay avisos para estos filtros."}</div>}
          <div className="notificationPagination"><span>{displayPayload.total ? `${offset + 1}–${Math.min(offset + displayPayload.notifications.length, displayPayload.total)} de ${displayPayload.total}` : "Sin avisos"}</span><div><button disabled={busy || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 30))}>Anterior</button><button disabled={busy || offset + displayPayload.notifications.length >= displayPayload.total} onClick={() => setOffset(value => value + 30)}>Siguiente</button></div></div>
        </section>}
        {displayPayload && tab === "rules" && <section className="notificationPanel">
          <p className="notificationIntro">Los avisos internos se crean cuando una fecha o condición válida llega a su momento. Se recalculan al abrir o reanudar la app y se conservan en este centro. Finanzas requiere su segundo desbloqueo.</p>
          {!record && <div className="notificationRuleScopes"><button type="button" className={ruleView === "module" ? "active" : ""} onClick={() => { setRuleView("module"); setEditingRuleId(""); setForm(current => ({ ...current, scopeType: "module", entityType: "", entityId: "", occurrenceKey: "", periodKey: "" })); }}>Reglas generales</button><button type="button" className={ruleView === "record" ? "active" : ""} onClick={() => { setRuleView("record"); setEditingRuleId(""); setForm(current => ({ ...current, scopeType: current.module === "agenda" ? "occurrence" : current.module === "budgets" ? "period" : "record" })); }}>Registro individual</button></div>}
          <form className="notificationRuleForm" onSubmit={event => { event.preventDefault(); saveRule(); }}>
            <h3>{editingRuleId ? "Editar recordatorio" : ruleView === "record" ? "Añadir excepción o recordatorio" : "Añadir regla general"}</h3>
            <div className="notificationFormGrid">
              {!record && <label>Módulo<select value={form.module} disabled={!!editingRuleId} onChange={event => changeModule(event.target.value as ModuleKey)}>{Object.entries(moduleLabels).filter(([id]) => showFinanceModule || !["obligations", "budgets"].includes(id)).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
              <label>Tipo de aviso<select value={form.noticeType} onChange={event => setForm(current => ({ ...current, noticeType: event.target.value }))}>{noticeTypes[form.module].map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              {ruleView === "record" && !record && !editingRuleId && form.module !== "summaries" && <label>{form.module === "budgets" ? "Partida o concepto" : "Registro"}<select required value={form.entityId} onChange={event => { const selected = currentChoices.find(item => item.id === event.target.value); setForm(current => ({ ...current, entityId: event.target.value, entityType: selected?.kind || "", periodKey: selected?.kind === "budget" || selected?.kind === "budget_concept" ? event.target.value.split("|")[1] : "" })); }}><option value="">Selecciona un registro</option>{currentChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
              {ruleView === "record" && form.module === "agenda" && !record && !editingRuleId && <label>Ocurrencia específica<input type="date" value={form.occurrenceKey} onChange={event => setForm(current => ({ ...current, occurrenceKey: event.target.value, scopeType: event.target.value ? "occurrence" : "record" }))} /><small>Déjala vacía para aplicar a todas las ocurrencias del evento.</small></label>}
              {record && <div className="infoBox"><b>Configuración contextual</b><span>Este cambio se limita al registro seleccionado y conserva las reglas generales.</span></div>}
              <label>Anticipación<div className="notificationOffset"><input aria-label="Cantidad de anticipación" type="number" min="0" max="525600" required value={form.offset} onChange={event => setForm(current => ({ ...current, offset: event.target.value }))} /><select aria-label="Unidad de anticipación" value={form.unit} onChange={event => setForm(current => ({ ...current, unit: event.target.value }))}><option value="minutes">Minutos</option><option value="hours">Horas</option><option value="days">Días</option></select></div></label>
              <label>Hora del aviso si la fecha no tiene hora<input type="time" value={form.alertTime} onChange={event => setForm(current => ({ ...current, alertTime: event.target.value }))} /></label>
              {form.module === "budgets" && <label>Umbral<input type="number" min="1" max="300" value={form.threshold} onChange={event => setForm(current => ({ ...current, threshold: event.target.value }))} /><small>Porcentaje del monto asignado. Puedes agregar varios umbrales.</small></label>}
              <label>Recordatorio interno<select value={form.internalMode} onChange={event => setForm(current => ({ ...current, internalMode: event.target.value as Rule["internalMode"] }))}><option value="inherit">Heredar</option><option value="on">Activar</option><option value="off">Desactivar este recordatorio</option></select></label>
            </div>
            <p className="notificationHint">Las fechas sin hora usan la hora de aviso elegida. No se cambia la hora del registro. Al regresar, se recuperan hasta 30 días de recordatorios vencidos; tareas, obligaciones y listas que sigan pendientes conservan un aviso de atraso, sin reconstruir recordatorios antiguos ni registros resueltos.</p>
            <div className="formActions"><button className="primary" disabled={busy || form.module === "obligations" && !showFinanceModule || form.module === "budgets" && !showFinanceModule || ruleView === "record" && !record && !form.entityId}>{editingRuleId ? "Guardar cambios" : "Agregar recordatorio"}</button>{editingRuleId && <button type="button" disabled={busy} onClick={() => setEditingRuleId("")}>Cancelar</button>}</div>
          </form>
          <div className="notificationEffective"><b>Configuración efectiva · {effectiveOrigin}</b>{!displayPayload.settings.internalEnabled && <span>El centro interno está desactivado; no se materializarán nuevos avisos.</span>}{effectiveDisplayRules.length ? effectiveDisplayRules.map(rule => <span key={rule.id}>{formatOffset(rule.offsetMinutes)} · {rule.alertTime || displayPayload.settings.allDayAlertTime} si no hay hora · {rule.scopeType === "module" && rule.id.startsWith("baseline-") ? "valor predeterminado" : rule.scopeType === "module" ? "regla general" : "excepción individual"}</span>) : <span>{matchingRules.some(rule => rule.internalMode === "off" || !rule.enabled) ? "Desactivado explícitamente en este alcance." : "No hay avisos efectivos configurados para este tipo."}</span>}{form.module === "budgets" ? <span>Se materializa cuando el gasto confirmado cruza el umbral configurado durante una evaluación autorizada.</span> : rulePreview.length ? <span>Próximos avisos previstos: {rulePreview.map(item => `${formatDate(item.at, displayPayload.settings.timezone)} (${item.label})`).join(" · ")}</span> : <span>Sin próxima fecha válida para este registro; no se inventará una.</span>}<span>Los cambios generales no sustituyen excepciones guardadas por registro.</span></div>
          {ruleView === "record" && (record || form.entityId) && <button className="notificationReset" type="button" disabled={busy || !matchingRules.length} onClick={() => void resetContext()}>Restablecer este registro a la regla heredada</button>}
          <h3>Recordatorios configurados</h3>
          {matchingRules.length ? matchingRules.map(rule => <article className="notificationRuleRow" key={rule.id}><div><b>{moduleLabels[rule.module]} · {rule.noticeType}</b><span>{rule.scopeType === "module" ? "Regla general" : "Excepción de este registro"}{rule.periodKey ? ` · ${rule.periodKey}` : ""}{rule.occurrenceKey ? ` · ${rule.occurrenceKey}` : ""}</span><small>{formatOffset(rule.offsetMinutes)} · aviso {rule.internalMode === "off" ? "apagado" : rule.internalMode === "on" ? "activado" : "heredado"}{rule.alertTime ? ` · ${rule.alertTime}` : ""}{rule.condition.thresholdPct ? ` · umbral ${rule.condition.thresholdPct}%` : ""}</small></div><div className="notificationItemActions"><button type="button" disabled={busy} onClick={() => editRule(rule)}>Editar</button><button type="button" disabled={busy} onClick={() => void run(() => post({ action: "rule.delete", ruleId: rule.id }))}>Eliminar</button></div></article>) : <div className="empty compactEmpty">No hay excepciones guardadas en este alcance. Se aplican los recordatorios habilitados por defecto.</div>}
        </section>}
        {displayPayload && tab === "settings" && <section className="notificationPanel"><div className="notificationSettingsGrid">
          <label className="notificationToggle"><input type="checkbox" checked={displayPayload.settings.internalEnabled} disabled={busy} onChange={event => void updateSetting({ internalEnabled: event.target.checked })} /> Centro interno habilitado</label>
          <label>Zona horaria<select value={displayPayload.settings.timezone} disabled={busy} onChange={event => void updateSetting({ timezone: event.target.value })}><option value="America/Santo_Domingo">Santo Domingo</option><option value="America/New_York">Nueva York</option><option value="UTC">UTC</option></select></label>
          <label>Hora para avisos sin hora<input type="time" value={displayPayload.settings.allDayAlertTime} disabled={busy} onChange={event => void updateSetting({ allDayAlertTime: event.target.value })} /></label>
          <label>Inicio de horario silencioso<input type="time" value={displayPayload.settings.quietStart || ""} disabled={busy} onChange={event => void updateSetting({ quietStart: event.target.value || null })} /></label>
          <label>Fin de horario silencioso<input type="time" value={displayPayload.settings.quietEnd || ""} disabled={busy} onChange={event => void updateSetting({ quietEnd: event.target.value || null })} /></label>
          <label className="notificationToggle"><input type="checkbox" checked={displayPayload.settings.dailySummaryEnabled} disabled={busy || !displayPayload.settings.internalEnabled} onChange={event => void updateSetting({ dailySummaryEnabled: event.target.checked })} /> Resumen diario</label>
          <label>Hora del resumen diario<input type="time" value={displayPayload.settings.dailySummaryTime} disabled={busy || !displayPayload.settings.dailySummaryEnabled} onChange={event => void updateSetting({ dailySummaryTime: event.target.value })} /></label>
          <label className="notificationToggle"><input type="checkbox" checked={displayPayload.settings.weeklySummaryEnabled} disabled={busy || !displayPayload.settings.internalEnabled} onChange={event => void updateSetting({ weeklySummaryEnabled: event.target.checked })} /> Resumen semanal</label>
          <label>Día del resumen semanal<select value={displayPayload.settings.weeklySummaryWeekday} disabled={busy || !displayPayload.settings.weeklySummaryEnabled} onChange={event => void updateSetting({ weeklySummaryWeekday: Number(event.target.value) })}>{[[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [7, "Domingo"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Hora del resumen semanal<input type="time" value={displayPayload.settings.weeklySummaryTime} disabled={busy || !displayPayload.settings.weeklySummaryEnabled} onChange={event => void updateSetting({ weeklySummaryTime: event.target.value })} /></label>
        </div><p className="notificationHint">El centro evalúa reglas al abrir o volver a la aplicación y mientras está activa. No genera notificaciones cuando Vida en Orden está cerrada.</p></section>}
      </div>
    </Modal>, document.body)}
  </>;
}
