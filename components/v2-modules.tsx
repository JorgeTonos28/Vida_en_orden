"use client";

import { FundFlowPanel } from "./fund-flow-panel";
import { financeSpaceScopeLabel } from "@/lib/finance-space-scope";
import { economicMovementAmounts, unassignedEconomicExpenseMinor } from "@/lib/finance-economic-movements";

import { FormEvent, ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  ActionFn, AppData, CalendarEvent, FinanceAccount, FinanceBank, FinanceBudget, FinanceCategory, FinanceSpace,
  FinanceObligation, FinanceOccurrence, FinanceTransaction, Project, Task,
} from "@/lib/app-types";
import type { NotificationButtonRenderer, NotificationTarget } from "@/components/notifications-center";
import { Icon } from "@/components/icons";
import { AuthorizationShortcut } from "@/components/authorization-shortcut";
import { calculateRateMinor, decimalToMinor, normalizeBankName, obligationActiveForMonth, percentToBasisPoints, transferFeeFor } from "@/lib/finance-math";
import { calculateAfterIncomeAvailabilityMinor, calculateProjectionScenario, type ProjectionScenario } from "@/lib/finance-projection";
import { calculateFinanceAvailabilityAtDate } from "@/lib/finance-availability";
import { buildTaskScheduleTree, effectiveTaskContext, tasksWithPendingExpenseEstimate, validateTaskSchedule } from "@/lib/task-planning";
import { normalizeTaskOrganizationConfig } from "@/lib/task-organization";
import { matchesMovementFilters, movementMatchedAmountMinor, type MovementFilters } from "@/lib/finance-filters";
import { inspectTransactionDistribution } from "@/lib/domain/transaction-distribution";
import { TransferTransactionForm } from "@/components/transfer-transaction-form";
import { ConceptInput } from "@/components/concept-input";
import { BudgetAssignmentModal, BudgetPanel, ConceptManager, GoalFormModal, GoalsPanel } from "@/components/finance-goals-budget";
import { FinanceSpaceSelect } from "@/components/finance-space-select";

export const localToday = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
export const money = (minor: number | null | undefined) => ((minor || 0) / 100).toLocaleString("es-DO", { style: "currency", currency: "DOP", maximumFractionDigits: 2 });
export const legacyMoney = (amount: number | null | undefined) => amount == null ? "—" : amount.toLocaleString("es-DO", { style: "currency", currency: "DOP", maximumFractionDigits: 2 });
const projectionScenarioStorageKey = "vida-en-orden:finance-projection-include-uncertain:v1";
const projectionScenarioChangedEvent = "vida-en-orden:finance-projection-include-uncertain:changed";
let inMemoryProjectionPreference = true;
function getProjectionPreference() {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(projectionScenarioStorageKey);
    if (stored !== null) inMemoryProjectionPreference = stored !== "conservative";
  } catch { /* Keep the in-memory preference when browser storage is unavailable. */ }
  return inMemoryProjectionPreference;
}
function subscribeProjectionPreference(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(projectionScenarioChangedEvent, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(projectionScenarioChangedEvent, onStoreChange);
  };
}
function setProjectionPreference(value: boolean) {
  inMemoryProjectionPreference = value;
  try { window.localStorage.setItem(projectionScenarioStorageKey, value ? "complete" : "conservative"); } catch { /* The in-memory preference still works for this visit. */ }
  window.dispatchEvent(new Event(projectionScenarioChangedEvent));
}
export function useProjectionPreference() {
  return useSyncExternalStore(subscribeProjectionPreference, getProjectionPreference, () => true);
}
export const dateLabel = (value: string | null | undefined) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("es-DO", { day: "2-digit", month: "short", year: "numeric" }) : "Sin fecha";
const minor = decimalToMinor;
const pad = (value: number) => String(value).padStart(2, "0");
const monthKey = () => localToday().slice(0, 7);
const names = { income: "Ingreso", expense: "Gasto", transfer: "Transferencia", adjustment: "Ajuste" } as Record<string, string>;

export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return <div className="overlay v2overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <section className={`dialog ${wide ? "wideDialog" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="dialogHead"><h2>{title}</h2><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      <div className="dialogBody">{children}</div>
    </section>
  </div>;
}

function Empty({ children }: { children: ReactNode }) { return <div className="empty compactEmpty">{children}</div>; }
function MiniProgress({ value, tone = "blue" }: { value: number; tone?: string }) { return <div className="progress"><span className={tone} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>; }
function Metric({ label, value, help, detail, tone, comparison }: { label: string; value: ReactNode; help: string; detail?: ReactNode; tone?: string; comparison?: ReactNode }) { return <div className={`metric ${tone || ""}`}><span>{label}</span><div className="metricValueRow"><b>{value}</b>{comparison}</div><small>{help}</small>{detail && <div className="metricDetail">{detail}</div>}</div>; }
function CalendarFinanceAvailability({ finance, financeLocked, date, today, includeUncertain, onIncludeUncertain }: {
  finance: AppData["finance"]; financeLocked: boolean; date: string; today: string; includeUncertain: boolean; onIncludeUncertain: (value: boolean) => void;
}) {
  const snapshot = useMemo(() => calculateFinanceAvailabilityAtDate(finance, date, includeUncertain, today), [finance, date, includeUncertain, today]);
  return <section className="metric calendarAvailability" aria-label={`Disponibilidad financiera para ${dateLabel(date)}`} aria-live="polite">
    <div className="calendarAvailabilityHead"><div><span>Disponibilidad del día</span><b>{dateLabel(date)}</b>{!financeLocked && <small>Espacio: {financeSpaceScopeLabel(finance)}</small>}</div></div>
    {financeLocked ? <div className="privacyLockedHint">Desbloquea Finanzas para consultar los indicadores de disponibilidad.</div> : snapshot.status === "available" ? <>
      <div className="calendarAvailabilityValues">
        <div className="calendarAvailabilityValue"><span>Disponible sin comprometer</span><strong>{money(snapshot.uncommittedMinor)}</strong><small>Compromisos protegidos para todo {snapshot.budgetMonth}.</small></div>
        <div className="calendarAvailabilityValue secondary"><span>Después de ingresos</span><strong>{money(snapshot.afterIncomeMinor)}</strong><small>Incluye cobros pendientes hasta la fecha seleccionada.</small></div>
      </div>
      <details className="calendarAvailabilityHelp"><summary>Cómo leer estos importes</summary><p>Los cobros ya realizados forman parte del saldo confirmado. Esta cifra no es el flujo de caja diario: ese sigue las fechas previstas de cobro y pago{snapshot.cashflowMode !== "projected" ? "; en esta fecha histórica se conserva el corte confirmado" : ""}.</p></details>
    </> : <div className="calendarAvailabilityUnavailable"><b>Historial insuficiente</b><small>{snapshot.reason || "No se puede reconstruir el importe con los datos disponibles."}</small></div>}
    {!financeLocked && <div className="calendarAvailabilityFoot"><div><span className={`calendarAvailabilityScenarioBadge ${includeUncertain ? "complete" : "conservative"}`}>{includeUncertain ? "Escenario completo" : "Escenario conservador"}</span>{snapshot.status === "available" && !includeUncertain && snapshot.excludedIncomeMinor > 0 && <small>{money(snapshot.excludedIncomeMinor)} excluidos</small>}</div><label><input type="checkbox" checked={includeUncertain} onChange={(event) => onIncludeUncertain(event.target.checked)} />Ingresos inciertos</label></div>}
  </section>;
}
function PercentChange({ current, previous, title = "Cambio frente al mismo día del mes anterior", invert = false, available = true }: { current: number; previous: number; title?: string; invert?: boolean; available?: boolean }) {
  if (!available || (previous === 0 && current !== 0)) return <span className="percentChange new">Nuevo</span>;
  if (previous === 0) return <span className="percentChange flat" title={title}>0%</span>;
  const change = (current - previous) / Math.abs(previous) * 100;
  const rounded = Math.round(Math.abs(change) * 10) / 10;
  const trend = change === 0 ? "flat" : (change > 0) !== invert ? "up" : "down";
  return <span className={`percentChange ${trend}`} title={`${title} · ${money(previous)}`}>{change > 0 ? "↑" : change < 0 ? "↓" : "→"} {rounded.toLocaleString("es-DO", { maximumFractionDigits: 1 })}%</span>;
}

function ProjectionScenarioPanel({ scenario, includeUncertain, onIncludeUncertainChange, onClassify }: {
  scenario: ProjectionScenario;
  includeUncertain: boolean;
  onIncludeUncertainChange: (value: boolean) => void;
  onClassify: () => void;
}) {
  return <section className="panel projectionScenarioPanel" aria-label="Escenario de proyección financiera">
    <div className="panelHead"><h2>Escenario de proyección</h2><span className={`projectionScenarioBadge ${includeUncertain ? "complete" : "conservative"}`} aria-live="polite">{includeUncertain ? "Proyección completa" : "Escenario conservador"}</span></div>
    <label className="checkLabel projectionScenarioToggle"><input type="checkbox" checked={includeUncertain} onChange={(event) => onIncludeUncertainChange(event.target.checked)} />Incluir ingresos inciertos</label>
    <div className="projectionScenarioTotals" role="status" aria-live="polite">
      <div><span>Ingresos pendientes excluidos</span><b>{money(includeUncertain ? 0 : scenario.excludedIncomeMinor)}</b></div>
      <div><span>Saldo final proyectado</span><b>{money(scenario.projectedBalanceMinor)}</b></div>
    </div>
    <p className="soft">Solo cambia la proyección de pantalla. Los cobros confirmados, los gastos, el presupuesto y las reservas se conservan.</p>
    {scenario.projectedOwnBalanceMinor != null && <p className="soft">Saldo propio proyectado · {money(scenario.projectedOwnBalanceMinor)}</p>}
    {scenario.unclassifiedObligationCount > 0 && <div className="projectionUnclassified"><span>{scenario.unclassifiedObligationCount} ingreso{scenario.unclassifiedObligationCount === 1 ? "" : "s"} pendiente{scenario.unclassifiedObligationCount === 1 ? "" : "s"} por clasificar.</span><button type="button" onClick={onClassify}>Clasificarlos en Obligaciones</button></div>}
  </section>;
}

function monthEarlierDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const previousMonthLastDay = new Date(year, month - 1, 0).getDate();
  const d = new Date(year, month - 2, Math.min(day, previousMonthLastDay));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function eventOccursOn(event: CalendarEvent, date: string) {
  if (event.status === "cancelled" || date < event.startDate) return false;
  const until = event.recurrenceUntil || event.endDate;
  if (event.recurrence === "none") return date >= event.startDate && date <= event.endDate;
  if (until && date > until) return false;
  const start = new Date(`${event.startDate}T12:00:00`);
  const current = new Date(`${date}T12:00:00`);
  const diff = Math.floor((current.getTime() - start.getTime()) / 86400000);
  if (event.recurrence === "daily") return diff >= 0;
  if (event.recurrence === "weekly") return diff >= 0 && diff % 7 === 0;
  if (event.recurrence === "monthly") return current.getDate() === start.getDate();
  if (event.recurrence === "yearly") return current.getDate() === start.getDate() && current.getMonth() === start.getMonth();
  return false;
}

type CalendarItem = { id: string; kind: "task" | "event" | "obligation"; title: string; date: string; start: string; end: string; done?: boolean; areaName?: string; projectName?: string; contextColor?: string; amountMinor?: number; obligation?: FinanceObligation; source: Task | CalendarEvent | FinanceOccurrence };

export function CalendarModule({ data, act, openTask, newTask, renderReminder, notificationTarget }: { data: AppData; act: ActionFn; openTask: (task: Task) => void; newTask: (date: string) => void; renderReminder: NotificationButtonRenderer; notificationTarget?: NotificationTarget | null }) {
  const [mode, setMode] = useState<"month" | "week" | "day" | "agenda">("month");
  const [month, setMonth] = useState(monthKey());
  const [selected, setSelected] = useState(localToday());
  const [eventModal, setEventModal] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const includeUncertainIncome = useProjectionPreference();
  const [form, setForm] = useState({ title: "", description: "", location: "", startDate: selected, endDate: selected, startTime: "", endTime: "", allDay: true, recurrence: "none", recurrenceUntil: "", areaId: "", projectId: "", linkedTaskId: "", notes: "" });
  const changeForm = (field: keyof typeof form, next: string | boolean) => setForm((current) => ({ ...current, [field]: next }));
  const activeTasks = data.tasks.filter((t) => !t.archived);
  const contextFor = (areaId: string | null, projectId: string | null) => { const area = data.areas.find((x) => x.id === areaId), project = data.projects.find((x) => x.id === projectId); return { areaName: area?.name, projectName: project?.name, contextColor: area?.color }; };
  const selectDate = (date: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return; setSelected(date); setMonth(date.slice(0, 7)); };
  const itemsFor = (date: string): CalendarItem[] => [
    ...activeTasks.filter((t) => t.scheduledDate === date).map((t) => ({ id: t.id, kind: "task" as const, title: t.title, date, start: t.scheduledStartTime, end: t.scheduledEndTime, done: t.done, ...contextFor(t.areaId, t.projectId), source: t })),
    ...data.events.filter((e) => eventOccursOn(e, date)).map((e) => ({ id: e.id, kind: "event" as const, title: e.title, date, start: e.startTime, end: e.endTime, done: e.status === "completed" || date < localToday(), ...contextFor(e.areaId, e.projectId), source: e })),
    ...data.finance.occurrences.flatMap((occurrence) => {
      if (occurrence.dueDate !== date) return [];
      const obligation = data.finance.obligations.find((item) => item.id === occurrence.obligationId);
      if (!obligation || occurrence.status === "cancelled" || !obligationActiveForMonth(obligation, occurrence.dueDate.slice(0, 7))) return [];
      const action = obligation.kind === "income" ? "Cobrar" : "Pagar";
      return [{ id: occurrence.id, kind: "obligation" as const, title: `${action}: ${obligation.title}`, date, start: "", end: "", done: occurrence.status === "paid", amountMinor: occurrence.status === "paid" ? occurrence.paidMinor : Math.max(0, occurrence.expectedMinor - occurrence.paidMinor), obligation, source: occurrence }];
    }),
  ].sort((a, b) => (a.start || "99:99").localeCompare(b.start || "99:99"));
  const selectedItems = itemsFor(selected);
  const unscheduled = activeTasks.filter((t) => !t.done && !t.scheduledDate);
  const collisions = useMemo(() => {
    if (form.allDay || !form.startTime || !form.endTime) return [] as CalendarItem[];
    return itemsFor(form.startDate).filter((x) => x.start && x.end && form.startTime < x.end && form.endTime > x.start);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.startDate, form.startTime, form.endTime, form.allDay, data.events, data.tasks]);
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  const dateAt = (d: number) => `${y}-${pad(m)}-${pad(d)}`;
  const shiftMonth = (n: number) => { const target = new Date(y, m - 1 + n, 1); const targetMonth = `${target.getFullYear()}-${pad(target.getMonth() + 1)}`; const targetDay = Math.min(Number(selected.slice(8, 10)) || 1, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()); setMonth(targetMonth); setSelected(`${targetMonth}-${pad(targetDay)}`); };
  const openNewEvent = (date = selected) => { setEditingEventId(null); setForm({ title: "", description: "", location: "", startDate: date, endDate: date, startTime: "", endTime: "", allDay: true, recurrence: "none", recurrenceUntil: "", areaId: "", projectId: "", linkedTaskId: "", notes: "" }); setEventModal(true); };
  const openExistingEvent = (event: CalendarEvent) => { setEditingEventId(event.id); setForm({ title:event.title,description:event.description,location:event.location,startDate:event.startDate,endDate:event.endDate,startTime:event.startTime,endTime:event.endTime,allDay:event.allDay,recurrence:event.recurrence,recurrenceUntil:event.recurrenceUntil,areaId:event.areaId||"",projectId:event.projectId||"",linkedTaskId:event.linkedTaskId||"",notes:event.notes }); setEventModal(true); };
  const lastNotificationTarget = useRef("");
  /* eslint-disable react-hooks/set-state-in-effect -- Abre el registro solo después de validar destino y privacidad en el endpoint. */
  useEffect(() => {
    if (notificationTarget?.module !== "agenda" || notificationTarget.entityType !== "event") return;
    const key = `${notificationTarget.entityId}:${notificationTarget.occurrenceKey}`;
    if (!notificationTarget.occurrenceKey || key === lastNotificationTarget.current) return;
    lastNotificationTarget.current = key;
    selectDate(notificationTarget.occurrenceKey);
    const event = data.events.find(item => item.id === notificationTarget.entityId);
    if (event) openExistingEvent(event);
  }, [notificationTarget, data.events]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const submitEvent = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget).entries()); await act(editingEventId ? "event.update" : "event.create", { ...fields, id:editingEventId, status:"scheduled", allDay: fields.allDay === "on", timezone: data.finance.settings.timezone }); setEventModal(false); setEditingEventId(null); };
  const horizon = Array.from({ length: mode === "day" ? 1 : mode === "week" ? 7 : 45 }, (_, i) => {
    const base = new Date(`${mode === "day" ? selected : mode === "week" ? selected : localToday()}T12:00:00`);
    if (mode === "week") base.setDate(base.getDate() - ((base.getDay() + 6) % 7) + i);
    else base.setDate(base.getDate() + i);
    return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
  });
  const conflictCount = horizon.reduce((n, d) => {
    const timed = itemsFor(d).filter((x) => x.start && x.end);
    return n + timed.filter((x, i) => timed.slice(i + 1).some((z) => x.start < z.end && x.end > z.start)).length;
  }, 0);

  return <>
    <div className="metrics calendarMetrics">
      <Metric label="Programadas hoy" value={itemsFor(localToday()).length} help={data.financeLocked ? "Tareas y eventos" : "Tareas, eventos y obligaciones"} />
      <Metric label="Tareas sin día" value={unscheduled.length} help="Disponibles para planificar" />
      <Metric label="Eventos activos" value={data.events.filter((e) => e.status !== "cancelled").length} help="Incluye recurrencias" />
      <Metric label="Posibles solapamientos" value={conflictCount} help="En el horizonte visible" tone={conflictCount ? "warningMetric" : ""} />
      <CalendarFinanceAvailability finance={data.finance} financeLocked={data.financeLocked === true} date={selected} today={localToday()} includeUncertain={includeUncertainIncome} onIncludeUncertain={setProjectionPreference} />
    </div>
    <div className="subnav planningNav">
      {(["month", "week", "day", "agenda"] as const).map((x) => <button className={mode === x ? "active" : ""} onClick={() => setMode(x)} key={x}>{x === "month" ? "Mes" : x === "week" ? "Semana" : x === "day" ? "Día" : "Agenda"}</button>)}
      {renderReminder("agenda", undefined, "module")}
      <span />
      <button className="primary" onClick={() => openNewEvent()}>＋ Evento</button>
    </div>
    {mode === "month" ? <>
      <div className="twocol planningGrid">
        <section className="panel">
          <div className="calendarHead"><button onClick={() => shiftMonth(-1)}>←</button><h2>{first.toLocaleDateString("es-DO", { month: "long", year: "numeric" })}</h2><button onClick={() => shiftMonth(1)}>→</button></div>
          <div className="calendar"><div className="calendarWeek">{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((x) => <span key={x}>{x}</span>)}</div><div className="calendarDays">
            {Array.from({ length: offset }, (_, i) => <span className="emptyDay" key={`blank-${i}`} />)}
            {Array.from({ length: days }, (_, i) => { const date = dateAt(i + 1); const pendingItems = itemsFor(date).filter((x) => !x.done); return <button key={date} className={`calendarDay ${selected === date ? "selected" : ""} ${date === localToday() ? "today" : ""}`} onClick={() => selectDate(date)}><b>{i + 1}</b>{pendingItems.length > 0 && <span className="calendarDots" aria-label={`${pendingItems.length} actividades pendientes`}>{pendingItems.map((x) => <i className={`calendarDot ${x.kind}`} title={x.title} aria-label={x.title} style={{ background: x.kind === "event" ? "var(--purple)" : x.kind === "obligation" ? (x.obligation?.kind === "income" ? "var(--green)" : "var(--red)") : x.contextColor || "var(--blue)" }} key={`${x.kind}-${x.id}`} />)}</span>}</button>; })}
          </div></div>
        </section>
        <DayPanel date={selected} items={selectedItems} openTask={openTask} editEvent={openExistingEvent} onEvent={() => openNewEvent(selected)} onNewTask={() => newTask(selected)} cancelEvent={(id) => act("event.cancel", { id })} renderReminder={renderReminder} />
      </div>
      <TaskSchedulePanel date={selected} items={selectedItems} tasks={activeTasks} data={data} assign={async (id) => { await act("updateTask", { id, scheduledDate: selected }); }} />
    </> : <section className="panel agendaPanel">
      <div className="panelHead"><div><h2>{mode === "day" ? dateLabel(selected) : mode === "week" ? "Semana seleccionada" : "Próximos 45 días"}</h2><p className="soft">La agenda distingue acciones y eventos; los eventos recurrentes se proyectan sin duplicar registros.</p></div>{mode !== "agenda" && <input type="date" value={selected} onChange={(e) => selectDate(e.target.value)} />}</div>
      {horizon.map((date) => { const items = itemsFor(date); if (mode === "agenda" && !items.length) return null; return <div className="agendaDay" key={date}><div className="agendaDate"><b>{new Date(`${date}T12:00:00`).toLocaleDateString("es-DO", { weekday: "short", day: "2-digit" })}</b><small>{new Date(`${date}T12:00:00`).toLocaleDateString("es-DO", { month: "short" })}</small></div><div>{items.length ? items.map((x) => <CalendarRow item={x} openTask={openTask} editEvent={openExistingEvent} cancelEvent={(id) => act("event.cancel", { id })} renderReminder={renderReminder} key={`${date}-${x.kind}-${x.id}`} />) : <span className="soft">Sin actividades</span>}</div></div>; })}
    </section>}
    {eventModal && <Modal title={editingEventId ? "Editar evento" : "Nuevo evento"} onClose={() => setEventModal(false)}><form className="form" onSubmit={submitEvent}>
      <label>Título*<input name="title" required autoFocus value={form.title} onChange={(e) => changeForm("title", e.target.value)} /></label>
      <div className="formgrid"><label>Inicio<input name="startDate" required type="date" value={form.startDate} onChange={(e) => { changeForm("startDate", e.target.value); if(e.target.value>form.endDate) changeForm("endDate",e.target.value); }} /></label><label>Final<input name="endDate" required type="date" min={form.startDate} value={form.endDate} onChange={(e) => changeForm("endDate", e.target.value)} /></label></div>
      <label className="inlineCheck"><input name="allDay" type="checkbox" checked={form.allDay} onChange={(e) => changeForm("allDay", e.target.checked)} /> Todo el día</label>
      {!form.allDay && <div className="formgrid"><label>Hora de inicio<input name="startTime" required type="time" value={form.startTime} onInput={(e) => changeForm("startTime", (e.target as HTMLInputElement).value)} onChange={(e) => changeForm("startTime", e.target.value)} /></label><label>Hora final<input name="endTime" required type="time" min={form.startTime} value={form.endTime} onInput={(e) => changeForm("endTime", (e.target as HTMLInputElement).value)} onChange={(e) => changeForm("endTime", e.target.value)} /></label></div>}
      {collisions.length > 0 && <div className="warningBox"><b>Posible conflicto de horario</b><span>Coincide con {collisions.map((x) => x.title).join(", ")}. Puedes guardarlo, pero conviene revisar el día.</span></div>}
      <div className="formgrid"><label>Repetición<select name="recurrence" value={form.recurrence} onChange={(e) => changeForm("recurrence", e.target.value)}><option value="none">No se repite</option><option value="daily">Diaria</option><option value="weekly">Semanal</option><option value="monthly">Mensual</option><option value="yearly">Anual</option></select></label>{form.recurrence !== "none" && <label>Repetir hasta<input name="recurrenceUntil" type="date" min={form.startDate} value={form.recurrenceUntil} onChange={(e) => changeForm("recurrenceUntil", e.target.value)} /></label>}</div>
      <div className="formgrid"><label>Área<select name="areaId" value={form.areaId} onChange={(e) => changeForm("areaId", e.target.value)}><option value="">Sin área</option>{data.areas.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Proyecto<select name="projectId" value={form.projectId} onChange={(e) => changeForm("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>
      <label>Ubicación<input name="location" value={form.location} onChange={(e) => changeForm("location", e.target.value)} /></label>
      <label>Descripción<textarea name="description" value={form.description} onChange={(e) => changeForm("description", e.target.value)} /></label>
      <div className="formActions"><button type="button" onClick={() => setEventModal(false)}>Cancelar</button><button className="primary">Guardar evento</button></div>
    </form></Modal>}
  </>;
}

function DayPanel({ date, items, openTask, editEvent, onEvent, onNewTask, cancelEvent, renderReminder }: {
  date: string; items: CalendarItem[]; openTask: (task: Task) => void; renderReminder: NotificationButtonRenderer;
  editEvent: (event: CalendarEvent) => void; onEvent: () => void; onNewTask: () => void; cancelEvent: (id: string) => void;
}) {
  return <section className="panel dayPanel"><div className="panelHead"><div><h2>{dateLabel(date)}</h2><span className="soft">{items.length} actividad{items.length === 1 ? "" : "es"}</span></div><div className="buttonRow"><button onClick={onEvent}>Evento</button><button className="primary" onClick={onNewTask}>＋ Tarea</button></div></div>
    {items.length ? items.map((x) => <CalendarRow item={x} openTask={openTask} editEvent={editEvent} cancelEvent={cancelEvent} renderReminder={renderReminder} key={`${x.kind}-${x.id}`} />) : <Empty>No hay nada programado para este día.</Empty>}
  </section>;
}

function TaskSchedulePanel({ date, items, tasks, data, assign }: {
  date: string; items: CalendarItem[]; tasks: Task[]; data: AppData; assign: (id: string) => Promise<void>;
}) {
  const [assignId, setAssignId] = useState("");
  const [query, setQuery] = useState("");
  const [showAllCosts, setShowAllCosts] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const areas = new Map(data.areas.map((area) => [area.id, area.name]));
  const projects = new Map(data.projects.map((project) => [project.id, project.name]));
  const contextByTaskId = useMemo(() => new Map(tasks.map((task) => {
    const context = effectiveTaskContext(data.tasks, task);
    return [task.id, [data.areas.find((area) => area.id === context.areaId)?.name || "", data.projects.find((project) => project.id === context.projectId)?.name || ""].filter(Boolean).join(" ")];
  })), [tasks, data.tasks, data.areas, data.projects]);
  const tree = useMemo(() => buildTaskScheduleTree(tasks, query, contextByTaskId), [tasks, query, contextByTaskId]);
  const costTasks = useMemo(() => tasksWithPendingExpenseEstimate(tasks, query, contextByTaskId), [tasks, query, contextByTaskId]);
  const costTasksToShow = showAllCosts ? costTasks : costTasks.slice(0, 6);
  const selectedTask = tasks.find((task) => task.id === assignId && !task.done && !task.archived);
  const validation = selectedTask ? validateTaskSchedule(tasks, selectedTask.id, date) : { blockers: [], warnings: [] };
  const timeConflicts = selectedTask?.scheduledStartTime && selectedTask.scheduledEndTime ? items.filter((item) => item.id !== selectedTask.id && item.start && item.end
    && selectedTask.scheduledStartTime < item.end && selectedTask.scheduledEndTime > item.start) : [];
  const contextText = (task: Task) => { const context = effectiveTaskContext(data.tasks, task); return [context.areaId && areas.get(context.areaId) ? `Área: ${areas.get(context.areaId)}` : "", context.projectId && projects.get(context.projectId) ? `Proyecto: ${projects.get(context.projectId)}` : ""].filter(Boolean).join(" · ") || "Sin área o proyecto"; };
  const chooseTask = (task: Task) => setAssignId(task.id);
  const confirmSchedule = async () => {
    if (!selectedTask || validation.blockers.length || selectedTask.scheduledDate === date || saving) return;
    setSaving(true);
    try { await assign(selectedTask.id); setAssignId(""); }
    catch { /* The action handler shows the server error; keep the selection for correction. */ }
    finally { setSaving(false); }
  };
  const renderTreeNode = (node: ReturnType<typeof buildTaskScheduleTree>[number], depth: number): ReactNode => {
    const hasChildren = node.children.length > 0;
    const isExpanded = query.trim() ? true : (expanded[node.task.id] ?? depth === 0);
    const task = node.task;
    return <li key={task.id}>
      <div className={`scheduleTreeRow ${assignId === task.id ? "selected" : ""}`} style={{ paddingInlineStart: `${depth * 16 + 5}px` }}>
        {hasChildren ? <button className="scheduleTreeToggle" type="button" aria-label={`${isExpanded ? "Contraer" : "Expandir"} ${task.title}`} aria-expanded={isExpanded} onClick={() => setExpanded((current) => ({ ...current, [task.id]: !isExpanded }))}>{isExpanded ? "−" : "+"}</button> : <span className="scheduleTreeSpacer" />}
        <button className="scheduleTreeSelect" type="button" aria-pressed={assignId === task.id} onClick={() => chooseTask(task)}>
          <span className="scheduleTreeTitle"><b>{task.title}</b><small>{task.priority} · Pendiente · {task.scheduledDate ? `Programada ${dateLabel(task.scheduledDate)}` : "Sin fecha"}</small>
            {node.hiddenAncestorTitles.length > 0 && <small className="scheduleHiddenAncestors">Subtarea bajo: {node.hiddenAncestorTitles.join(" › ")}</small>}
            <small>{contextText(task)}</small>
          </span><span className="scheduleTreePick">Elegir</span>
        </button>
      </div>
      {hasChildren && isExpanded && <ul>{node.children.map((child) => renderTreeNode(child, depth + 1))}</ul>}
    </li>;
  };
  return <section className="panel scheduleSection" aria-label="Programar tareas">
    <div className="scheduleSectionHead"><div><h3>Asignar una tarea existente</h3><p className="soft">Busca por tarea, área o proyecto; elige una y confirma la fecha seleccionada.</p></div><label className="scheduleSearch"><Icon name="search" size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar tareas, áreas o proyectos…" aria-label="Buscar tareas para programar" /></label></div>
    <div className="scheduleBrowserGrid">
      <section className="scheduleCostSummary" aria-label="Tareas pendientes con gasto estimado"><div className="scheduleCostSummaryHead"><div><b>Costos pendientes</b><small>{costTasks.length} tarea{costTasks.length === 1 ? "" : "s"} con estimación financiera</small></div><strong>{money(costTasks.reduce((sum, task) => sum + (task.estimatedExpenseMinor || 0), 0))}</strong></div>
        {costTasksToShow.length ? <div className="scheduleCostList">{costTasksToShow.map((task) => <button className={`scheduleCostItem ${assignId === task.id ? "selected" : ""}`} type="button" key={task.id} onClick={() => chooseTask(task)}><span><b>{task.title}</b><small>{contextText(task)} · {task.scheduledDate ? dateLabel(task.scheduledDate) : "Sin fecha"}</small></span><strong>{money(task.estimatedExpenseMinor)}</strong><span className="scheduleTreePick">Elegir</span></button>)}</div> : <p className="soft scheduleNoCosts">No hay tareas pendientes con estimación financiera que coincidan.</p>}
        {costTasks.length > 6 && <button className="scheduleShowCosts" type="button" onClick={() => setShowAllCosts((value) => !value)}>{showAllCosts ? "Mostrar menos" : `Ver las ${costTasks.length} tareas`}</button>}
      </section>
      <section className="scheduleTaskBrowser" aria-label="Tareas pendientes">
        <div className="scheduleTreeHead"><h4>Tareas pendientes</h4><span className="soft">Las completadas no aparecen</span></div>
        {tree.length ? <ul className="scheduleTaskTree" aria-label="Tareas pendientes por jerarquía">{tree.map((node) => renderTreeNode(node, 0))}</ul> : <Empty>{query ? "No hay tareas que coincidan con la búsqueda." : "No hay tareas pendientes para programar."}</Empty>}
      </section>
    </div>
    {selectedTask && <div className="scheduleSelection" role="group" aria-label="Confirmar programación de tarea">
      <div><span className="scheduleSelectionEyebrow">{selectedTask.scheduledDate && selectedTask.scheduledDate !== date ? "Reprogramación" : selectedTask.scheduledDate === date ? "Ya programada" : "Programación inicial"}</span><h4>{selectedTask.title}</h4><p>Programada: <b>{selectedTask.scheduledDate ? dateLabel(selectedTask.scheduledDate) : "Sin fecha"}</b></p><p>Nueva fecha: <b>{dateLabel(date)}</b></p><p>Acción: <b>{selectedTask.scheduledDate && selectedTask.scheduledDate !== date ? "Cambiar la fecha programada" : selectedTask.scheduledDate === date ? "La fecha ya coincide" : "Programar para esta fecha"}</b></p></div>
      {validation.blockers.length > 0 && <div className="warningBox scheduleValidation"><b>No se puede programar así</b>{validation.blockers.map((message) => <span key={message}>{message}</span>)}</div>}
      {(validation.warnings.length > 0 || timeConflicts.length > 0) && <div className="warningBox scheduleValidation"><b>Revisa estos posibles conflictos</b>{validation.warnings.map((message) => <span key={message}>{message}</span>)}{timeConflicts.map((item) => <span key={`${item.kind}-${item.id}`}>Se solapa con «{item.title}» ({item.start}–{item.end}).</span>)}</div>}
      <div className="formActions"><button type="button" onClick={() => setAssignId("")} disabled={saving}>Cancelar</button><button className="primary" type="button" disabled={saving || validation.blockers.length > 0 || selectedTask.scheduledDate === date} onClick={confirmSchedule}>{saving ? "Guardando…" : selectedTask.scheduledDate && selectedTask.scheduledDate !== date ? "Confirmar reprogramación" : "Confirmar programación"}</button></div>
    </div>}
  </section>;
}

function DoneMark() { return <svg className="calendarDoneMark" viewBox="0 0 20 20" aria-label="Completado" role="img"><path d="m4 10 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>; }
function CalendarRow({ item, openTask, editEvent, cancelEvent, renderReminder }: { item: CalendarItem; openTask: (task: Task) => void; editEvent: (event: CalendarEvent) => void; cancelEvent: (id: string) => void; renderReminder: NotificationButtonRenderer }) {
  const reminder = item.kind === "obligation" ? renderReminder("obligations", { entityType: "obligation_occurrence", entityId: item.id, occurrenceKey: item.date }) : item.kind === "event" ? renderReminder("agenda", { entityType: "event", entityId: item.id, occurrenceKey: item.date }) : renderReminder("tasks", { entityType: "task", entityId: item.id });
  if (item.kind === "obligation") return <div className={`calendarRow obligation ${item.done ? "isDone" : ""}`}><span className="calendarStatusMark"><i />{item.done && <DoneMark />}</span><div className="calendarRowText"><b>{item.title}</b><small>{item.done ? "Obligación completada" : item.obligation?.kind === "income" ? "Ingreso pendiente de cobro" : "Pago pendiente"} · Vence {dateLabel(item.date)}</small></div><strong>{money(item.amountMinor)}</strong>{reminder}</div>;
  const task = item.kind === "task";
  return <div className={`calendarRow ${item.kind} ${item.done ? "isDone" : ""}`}><span className="calendarStatusMark"><i style={item.contextColor ? { background: item.contextColor, boxShadow: `0 0 0 4px ${item.contextColor}22` } : undefined} />{item.done && <DoneMark />}</span><button onClick={() => task ? openTask(item.source as Task) : editEvent(item.source as CalendarEvent)}><b>{item.title}</b><small>{item.done ? "Completado · " : ""}{task ? "Tarea" : "Evento"}{item.start ? ` · ${item.start}${item.end ? `–${item.end}` : ""}` : " · Todo el día"}</small>{(item.areaName || item.projectName) && <span className="calendarContexts">{item.areaName && <span className="contextBadge areaContext">Área: {item.areaName}</span>}{item.projectName && <span className="contextBadge projectContext"><Icon name="folder" size={10} />{item.projectName}</span>}</span>}</button>{reminder}{item.kind === "event" && <button className="iconDanger" title="Cancelar evento" onClick={() => cancelEvent(item.id)}>×</button>}</div>;
}

export function ProjectsModule({ data, act, openTask }: { data: AppData; act: ActionFn; openTask: (task: Task) => void }) {
  const [areaModal, setAreaModal] = useState(false);
  const [projectModal, setProjectModal] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [area, setArea] = useState({ name: "", color: "#2463eb" });
  const [project, setProject] = useState({ name: "", areaId: "", description: "", status: "active", startDate: "", targetDate: "", budget: "" });
  const tasks = data.tasks.filter((x) => !x.archived);
  const activeProjects = data.projects.filter((x) => x.status === "active");
  const financeLocked = data.financeLocked === true;
  const organization = normalizeTaskOrganizationConfig(data.taskOrganization);
  const toggleFavorite = (kind: "areaIds" | "projectIds", id: string) => { const next = structuredClone(organization); const values = next.favorites[kind]; next.favorites[kind] = values.includes(id) ? values.filter((value) => value !== id) : [...values, id]; void act("workspace", { taskOrganization: next }); };
  const unassigned = tasks.filter((x) => !x.projectId).length;
  const projectTasks = (id: string) => tasks.filter((x) => x.projectId === id);
  const areaFor = (id: string | null) => data.areas.find((x) => x.id === id);
  const newArea = () => { setEditingAreaId(null); setArea({ name: "", color: "#2463eb" }); setAreaModal(true); };
  const editArea = (value: AppData["areas"][number]) => { setEditingAreaId(value.id); setArea({ name: value.name, color: value.color }); setAreaModal(true); };
  const newProject = () => { setEditingProjectId(null); setProject({ name: "", areaId: "", description: "", status: "active", startDate: "", targetDate: "", budget: "" }); setProjectModal(true); };
  const editProject = (value: Project) => { setEditingProjectId(value.id); setProject({ name: value.name, areaId: value.areaId || "", description: value.description, status: value.status, startDate: value.startDate, targetDate: value.targetDate, budget: value.budgetMinor == null ? "" : String(value.budgetMinor / 100) }); setProjectModal(true); };
  return <>
    <div className="metrics"><Metric label="Áreas" value={data.areas.length} help="Ámbitos permanentes" /><Metric label="Proyectos activos" value={activeProjects.length} help="Resultados con principio y fin" /><Metric label="Tareas sin proyecto" value={unassigned} help="Pueden seguir siendo acciones sueltas" /><Metric label="Inversión en proyectos" value={financeLocked ? "Bloqueado" : money(activeProjects.reduce((s, x) => s + x.spentMinor, 0))} help={financeLocked ? "Desbloquea Finanzas para consultar los importes" : "Desde movimientos vinculados"} /></div>
    <div className="subnav"><button onClick={newArea}><Icon name="plus" size={16} />Área</button><button className="primary" onClick={newProject}><Icon name="plus" size={16} />Proyecto</button></div>
    <section className="panel"><div className="panelHead"><div><h2>Áreas de vida</h2><p className="soft">Las áreas no se completan; sirven para mantener en equilibrio hogar, familia, salud, trabajo y otros ámbitos.</p></div></div><div className="areaGrid">{data.areas.map((x) => { const areaTasks = tasks.filter((t) => t.areaId === x.id); const favorite = organization.favorites.areaIds.includes(x.id); return <div className="areaCard" key={x.id}><i style={{ background: x.color }} /><div className="areaCardHead"><b>{x.name}</b><span className="projectTopActions"><button className={`favoriteToggle ${favorite ? "active" : ""}`} type="button" aria-pressed={favorite} title={data.taskOrganizationReady ? (favorite ? "Quitar de favoritos" : "Agregar a favoritos") : "Disponible cuando se instale el esquema de preferencias"} disabled={!data.taskOrganizationReady} onClick={() => toggleFavorite("areaIds", x.id)}>★</button><button className="editIcon" title={`Editar ${x.name}`} aria-label={`Editar área ${x.name}`} onClick={() => editArea(x)}><Icon name="pencil" size={14} /></button></span></div><span>{areaTasks.filter((t) => !t.done).length} pendientes · {data.projects.filter((p) => p.areaId === x.id && p.status === "active").length} proyectos</span></div>; })}</div></section>
    <section className="panel"><div className="panelHead"><div><h2>Proyectos</h2><p className="soft">El avance se calcula con sus tareas; el gasto proviene exclusivamente de transacciones financieras vinculadas.</p></div></div>{data.projects.length ? <div className="projectGrid">{data.projects.map((p) => { const pt = projectTasks(p.id), done = pt.filter((x) => x.done).length, progress = pt.length ? done / pt.length * 100 : 0, financial = p.budgetMinor ? p.spentMinor / p.budgetMinor * 100 : 0, favorite = organization.favorites.projectIds.includes(p.id); return <article className="projectCard" key={p.id}><div className="projectTop"><span><i style={{ background: areaFor(p.areaId)?.color || "#8492a6" }} />{areaFor(p.areaId)?.name || "Sin área"}</span><div className="projectTopActions"><span className={`status ${p.status}`}>{p.status === "active" ? "Activo" : p.status === "completed" ? "Completado" : "En pausa"}</span><button className={`favoriteToggle ${favorite ? "active" : ""}`} type="button" aria-pressed={favorite} title={data.taskOrganizationReady ? (favorite ? "Quitar de favoritos" : "Agregar a favoritos") : "Disponible cuando se instale el esquema de preferencias"} disabled={!data.taskOrganizationReady} onClick={() => toggleFavorite("projectIds", p.id)}>★</button><button className="editIcon" title={`Editar ${p.name}`} aria-label={`Editar proyecto ${p.name}`} onClick={() => editProject(p)}><Icon name="pencil" size={14} /></button></div></div><h3>{p.name}</h3><p>{p.description || "Sin descripción"}</p><div className="projectStats"><span><b>{Math.round(progress)}%</b>avance</span><span><b>{done}/{pt.length}</b>tareas</span>{financeLocked ? <span><b>Bloqueado</b>Finanzas</span> : <span><b>{money(p.spentMinor)}</b>gastado</span>}</div><MiniProgress value={progress} /><div className="budgetMini"><span>{financeLocked ? "Valores financieros protegidos" : p.budgetMinor == null ? "Sin presupuesto" : `${money(p.spentMinor)} de ${money(p.budgetMinor)}`}</span>{!financeLocked && p.budgetMinor != null && <b className={financial > 100 ? "negative" : ""}>{Math.round(financial)}%</b>}</div>{pt.slice(0, 3).map((t) => <button className="projectTask" onClick={() => openTask(t)} key={t.id}><span className={t.done ? "checkDone" : ""}>{t.done ? "✓" : "○"}</span>{t.title}</button>)}{p.targetDate && <small className="projectDue">Objetivo: {dateLabel(p.targetDate)}</small>}</article>; })}</div> : <Empty>Crea tu primer proyecto para agrupar tareas con un resultado concreto.</Empty>}</section>
    <section className="panel"><div className="panelHead"><div><h2>Clasificar tareas</h2><p className="soft">Asigna contexto sin cambiar la jerarquía de tareas y subtareas.</p></div></div><div className="tableWrap"><table><thead><tr><th>Tarea</th><th>Área</th><th>Proyecto</th><th>Horario</th></tr></thead><tbody>{tasks.filter((t) => !t.done).slice(0, 30).map((t) => <tr key={t.id}><td><button className="lineTitle" onClick={() => openTask(t)}>{t.title}</button></td><td><select value={t.areaId || ""} onChange={(e) => act("task.context", { id: t.id, areaId: e.target.value, projectId: t.projectId, scheduledStartTime: t.scheduledStartTime, scheduledEndTime: t.scheduledEndTime })}><option value="">Sin área</option>{data.areas.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></td><td><select value={t.projectId || ""} onChange={(e) => act("task.context", { id: t.id, areaId: t.areaId, projectId: e.target.value, scheduledStartTime: t.scheduledStartTime, scheduledEndTime: t.scheduledEndTime })}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></td><td>{t.scheduledStartTime ? `${t.scheduledStartTime}${t.scheduledEndTime ? `–${t.scheduledEndTime}` : ""}` : "Todo el día"}</td></tr>)}</tbody></table></div></section>
    {areaModal && <Modal title={editingAreaId ? "Editar área" : "Nueva área"} onClose={() => setAreaModal(false)}><form className="form" onSubmit={async (e) => { e.preventDefault(); await act(editingAreaId ? "area.update" : "area.create", { id: editingAreaId, ...area }); setAreaModal(false); }}><label>Nombre*<input required autoFocus value={area.name} onChange={(e) => setArea({ ...area, name: e.target.value })} /></label><label>Color<input type="color" value={area.color} onChange={(e) => setArea({ ...area, color: e.target.value })} /></label><div className="formActions"><button type="button" onClick={() => setAreaModal(false)}>Cancelar</button><button className="primary">{editingAreaId ? "Guardar cambios" : "Crear área"}</button></div></form></Modal>}
    {projectModal && <Modal title={editingProjectId ? "Editar proyecto" : "Nuevo proyecto"} onClose={() => setProjectModal(false)}><form className="form" onSubmit={async (e) => { e.preventDefault(); const payload: Record<string, unknown> = { id: editingProjectId, ...project }; if (!financeLocked) payload.budgetMinor = project.budget ? minor(project.budget) : null; await act(editingProjectId ? "project.update" : "project.create", payload); setProjectModal(false); }}><label>Nombre*<input required autoFocus value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} /></label><div className="formgrid"><label>Área<select value={project.areaId} onChange={(e) => setProject({ ...project, areaId: e.target.value })}><option value="">Sin área</option>{data.areas.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Estado<select value={project.status} onChange={(e) => setProject({ ...project, status: e.target.value })}><option value="active">Activo</option><option value="paused">En pausa</option><option value="completed">Completado</option></select></label></div><label>Descripción<textarea value={project.description} onChange={(e) => setProject({ ...project, description: e.target.value })} /></label><div className="formgrid"><label>Inicio<input type="date" value={project.startDate} onChange={(e) => setProject({ ...project, startDate: e.target.value })} /></label><label>Fecha objetivo<input type="date" min={project.startDate} value={project.targetDate} onChange={(e) => setProject({ ...project, targetDate: e.target.value })} /></label></div>{!financeLocked && <label>Presupuesto estimado RD$<input type="number" min="0" step="0.01" value={project.budget} onChange={(e) => setProject({ ...project, budget: e.target.value })} /></label>}<div className="formActions"><button type="button" onClick={() => setProjectModal(false)}>Cancelar</button><button className="primary">{editingProjectId ? "Guardar cambios" : "Crear proyecto"}</button></div></form></Modal>}
  </>;
}

type FinanceTab = "overview" | "accounts" | "transactions" | "budget" | "obligations" | "goals" | "reports";
export function FinanceModule({ data, act, openTask, renderReminder, notificationTarget }: { data: AppData; act: ActionFn; openTask: (task: Task) => void; renderReminder: NotificationButtonRenderer; notificationTarget?: NotificationTarget | null }) {
  const [tab, setTab] = useState<FinanceTab>("overview");
  const [tabRestored, setTabRestored] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => { try { const value = sessionStorage.getItem("veo:finance-tab:v1") as FinanceTab | null; if (value && ["overview","accounts","transactions","budget","obligations","goals","reports"].includes(value)) setTab(value); } catch { /* Subsection restoration is best effort. */ } finally { setTabRestored(true); } }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!tabRestored) return; try { sessionStorage.setItem("veo:finance-tab:v1", tab); } catch { /* Subsection restoration is best effort. */ } }, [tab, tabRestored]);
  // A notification destination is route state; synchronizing its subsection is the
  // same navigation effect used by Calendar/Obligations and is intentionally one-way.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (notificationTarget?.module === "obligations") setTab("obligations");
    else if (notificationTarget?.module === "budgets") setTab("budget");
  }, [notificationTarget]);
  const includeUncertainIncome = useProjectionPreference();
  const setIncludeUncertainIncome = setProjectionPreference;
  const [accountModal, setAccountModal] = useState<FinanceAccount | null | false>(false);
  const [accountShare, setAccountShare] = useState<FinanceAccount | null>(null);
  const [transactionModal, setTransactionModal] = useState(false);
  const [conceptManagerFromTransaction, setConceptManagerFromTransaction] = useState(false);
  const [transactionPreset, setTransactionPreset] = useState<{ categoryId: string; expenseOnly: boolean; conceptId?: string } | null>(null);
  const [transactionEdit, setTransactionEdit] = useState<FinanceTransaction | null>(null);
  const [transactionDetailMode, setTransactionDetailMode] = useState(false);
  const [showTransactionFilters, setShowTransactionFilters] = useState(false);
  const [budgetAssignmentModal, setBudgetAssignmentModal] = useState(false);
  const [categoryModal, setCategoryModal] = useState<FinanceCategory | "manager" | "new" | false>(false);
  const [obligationModal, setObligationModal] = useState<FinanceObligation | null | false>(false);
  const [goalModal, setGoalModal] = useState(false);
  const [budgetMonth, setBudgetMonth] = useState(monthKey());
  const f = data.finance;
  const projectionScenario = useMemo(() => calculateProjectionScenario(f, localToday(), includeUncertainIncome), [f, includeUncertainIncome]);
  const accounts = f.accounts.filter((x) => !x.archived);
  const account = (id: string | null) => f.accounts.find((x) => x.id === id);
  const category = (id: string | null) => f.categories.find((x) => x.id === id);
  const task = (id: string | null) => data.tasks.find((x) => x.id === id);
  const project = (id: string | null) => data.projects.find((x) => x.id === id);
  const openTransactionModal = (preset?: { categoryId: string; expenseOnly: boolean; conceptId?: string }) => { setTransactionPreset(preset || null); setTransactionModal(true); };
  const closeTransactionModal = () => { setTransactionModal(false); setTransactionPreset(null); };
  const availableAfterIncome = calculateAfterIncomeAvailabilityMinor(f.summary.uncommittedMinor, f.obligations, f.occurrences, localToday().slice(0, 7));
  const fundPrincipalIds = new Set(f.fundFlowAccounting?.links.map(link => link.transactionId) || []);
  const sourceAccountIds = new Set(f.accounts.map(account => account.id));
  const monthlyEconomic = f.transactions.filter(x => sourceAccountIds.has(x.accountId) && x.status === "confirmed" && x.occurredOn <= localToday() && x.occurredOn.startsWith(monthKey()))
    .map(x => economicMovementAmounts(x, fundPrincipalIds));
  const expensesThisMonth = monthlyEconomic.reduce((sum, x) => sum + x.expenseMinor, 0);
  const incomeThisMonth = monthlyEconomic.reduce((sum, x) => sum + x.incomeMinor, 0);
  const priorDate = monthEarlierDate(localToday());
  const priorSnapshot = calculateFinanceAvailabilityAtDate(f, priorDate, true, localToday());
  const financialRecordDates = [
    ...f.accounts.filter((x) => !x.archived && x.type !== "credit").map((x) => x.createdAt.slice(0, 10)),
    ...f.transactions.filter((x) => x.status === "confirmed").map((x) => x.createdAt.slice(0, 10)),
  ].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
  // Treat a comparison as available only if the ledger proves that recording had begun by the reference date.
  const hasPriorLedgerActivity = f.transactions.some((x) => x.status === "confirmed" && x.occurredOn <= priorDate);
  const hasPriorFinancialHistory = priorSnapshot.status === "available" && f.accounts.some((x) => !x.archived && x.type !== "credit")
    && f.accounts.filter((x) => !x.archived && x.type !== "credit").every((x) => x.createdAt.slice(0, 10) <= priorDate && x.openingBalanceDate <= priorDate)
    && !!financialRecordDates[0] && financialRecordDates[0] <= priorDate && hasPriorLedgerActivity;
  const currentFlow = incomeThisMonth - expensesThisMonth;
  const exportCsv = () => {
    const quote = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const rows = [["Fecha", "Tipo", "Concepto", "Detalle", "Descripción", "Cuenta", "Banco de origen", "Destino", "Banco destino", "Categoría de cabecera", "Tarea", "Proyecto", "Imputaciones", "Principal", "Comisión/cargo de recarga", "Comisión bancaria", "Débito total", "Estado"], ...f.transactions.map((x) => [x.occurredOn, names[x.type], x.distributions?.length ? "Gasto distribuido" : f.concepts.find((item) => item.id === x.conceptId)?.concept || "", x.detail, x.description, x.sourceAccountNameSnapshot || account(x.accountId)?.name || "", x.sourceBankNameSnapshot || "", x.destinationAccountNameSnapshot || account(x.destinationAccountId)?.name || "", x.destinationBankNameSnapshot || x.counterpartyBank || "", category(x.categoryId)?.name || "", task(x.taskId)?.title || "", project(x.projectId)?.name || "", (x.distributions || []).map((line) => `${category(line.categoryId)?.name || "Partida"} / ${f.concepts.find((item) => item.id === line.conceptId)?.concept || "Concepto"}: ${(line.amountMinor / 100).toFixed(2)}${line.detail ? ` (${line.detail})` : ""}`).join(" | "), (x.amountMinor / 100).toFixed(2), ((x.rechargeTaxMinor || 0) / 100).toFixed(2), (x.feeMinor / 100).toFixed(2), ((x.type === "expense" || x.type === "transfer" ? x.amountMinor + (x.type === "expense" ? x.rechargeTaxMinor || 0 : 0) + x.feeMinor : 0) / 100).toFixed(2), x.status])];
    const blob = new Blob(["\uFEFF" + rows.map((r) => r.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `vida-en-orden-movimientos-${localToday()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return <>
    {f.spaceSchemaReady && <div className="financeSpaceSwitcher"><label htmlFor="finance-space-select">Espacio financiero</label><select id="finance-space-select" value={f.selectedSpaceId || ""} onChange={(event) => void act("finance.space.select", { spaceId: event.target.value || null })}><option value="">Todos los espacios</option>{f.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select><small>Indicadores de {financeSpaceScopeLabel(f)}.</small></div>}
    {f.spaceSchemaReady && (f.unassignedSpaceCounts.accounts + f.unassignedSpaceCounts.budgets + f.unassignedSpaceCounts.obligations + f.unassignedSpaceCounts.goals + f.unassignedSpaceCounts.taskForecasts > 0) && <div className="warningBox" role="status"><b>Hay registros financieros sin espacio</b><span>Los registros sin asignar solo aparecen en «Todos los espacios» y pueden alterar la disponibilidad de cada espacio. Revisa Ajustes → Espacios financieros. {f.unassignedSpaceCounts.budgets} partidas, {f.unassignedSpaceCounts.accounts} cuentas, {f.unassignedSpaceCounts.obligations} obligaciones, {f.unassignedSpaceCounts.goals} metas y {f.unassignedSpaceCounts.taskForecasts} previsiones de tareas.</span></div>}
    {!f.spaceSchemaReady && <div className="warningBox"><b>Espacios financieros pendientes</b><span>La organización por espacios se habilitará al instalar el esquema aditivo.</span></div>}
    <div className="metrics financeMetrics"><Metric label="Saldo líquido actual" value={money(f.summary.liquidMinor)} comparison={<PercentChange current={f.summary.liquidMinor} previous={priorSnapshot.liquidMinor ?? 0} available={hasPriorFinancialHistory} />} help="Efectivo y cuentas; el crédito no se suma" /><Metric label="Comprometido" value={money(f.summary.committedMinor)} comparison={<PercentChange current={f.summary.committedMinor} previous={priorSnapshot.committedMinor ?? 0} available={hasPriorFinancialHistory} invert title="En este indicador, una reducción del comprometido se considera favorable" />} help="Sin duplicar presupuesto y obligaciones" /><Metric label="Disponible sin comprometer" value={money(f.summary.uncommittedMinor)} comparison={<PercentChange current={f.summary.uncommittedMinor} previous={priorSnapshot.uncommittedMinor ?? 0} available={hasPriorFinancialHistory} />} help="Saldo realmente libre" detail={<><span>Después de ingresos</span><div className="metricDetailAmount"><b>{money(availableAfterIncome)}</b><PercentChange current={availableAfterIncome} previous={priorSnapshot.afterIncomeMinor ?? 0} available={hasPriorFinancialHistory} /></div></>} tone={f.summary.uncommittedMinor < 0 ? "dangerMetric" : "successMetric"} /><Metric label="Flujo realizado del mes" value={money(currentFlow)} comparison={<PercentChange current={currentFlow} previous={priorSnapshot.flowMinor ?? 0} available={hasPriorFinancialHistory} />} help={`${money(incomeThisMonth)} ingresado · ${money(expensesThisMonth)} gastado`} /></div>
    <div className="financeRule"><span>Regla de integridad</span><b>El estimado vive en la tarea; el gasto real vive aquí.</b><p>Al vincular una transacción a una tarea o proyecto, el costo se refleja automáticamente en ambos lugares sin contarlo dos veces.</p></div>
    <div className="subnav financeTabs">{(["overview", "accounts", "transactions", "budget", "obligations", "goals", "reports"] as FinanceTab[]).map((x) => <button className={tab === x ? "active" : ""} onClick={() => setTab(x)} key={x}>{({ overview: "Resumen", accounts: "Cuentas", transactions: "Movimientos", budget: "Presupuesto", obligations: "Obligaciones", goals: "Metas", reports: "Reportes" } as Record<string, string>)[x]}</button>)}</div>
    {tab === "overview" && <FundFlowPanel finance={f} />}
    {tab === "overview" && <FinanceOverview data={data} setTab={setTab} openTask={openTask} scenario={projectionScenario} includeUncertain={includeUncertainIncome} setIncludeUncertain={setIncludeUncertainIncome} />}
    {tab === "accounts" && <section className="panel"><div className="panelHead"><div><h2>Cuentas</h2><p className="soft">Gestiona la cuenta y los datos bancarios que compartes para recibir transferencias.</p></div><button className="primary" onClick={() => setAccountModal(null)}>＋ Cuenta</button></div>{accounts.length ? <div className="accountGrid">{accounts.map((x) => <article className="accountCard" key={x.id}><span>{x.type === "cash" ? "Efectivo" : x.type === "savings" ? "Ahorros" : x.type === "credit" ? "Crédito disponible · no es efectivo" : "Cuenta bancaria"}</span><b>{x.name}</b>{x.bankName ? <small className="accountBank">{x.bankName}</small> : <small className="accountBank missing">Banco no configurado</small>}<strong>{money(x.balanceMinor)}</strong><small>{x.type === "credit" ? "Disponible inicial" : "Saldo inicial"} {money(x.openingBalanceMinor)} al {dateLabel(x.openingBalanceDate)}</small><div className="accountActions"><button onClick={() => setAccountModal(x)}>Editar</button><button onClick={() => setAccountShare(x)}>Compartir datos</button><button className="textDanger" onClick={() => window.confirm(`¿Archivar ${x.name}?`) && act("finance.account.archive", { id: x.id })}>Archivar</button></div></article>)}</div> : <Empty>Registra al menos una cuenta para comenzar a controlar tus finanzas.</Empty>}</section>}
    {tab === "transactions" && <section className="panel"><div className="panelHead"><div><h2>Movimientos</h2><p className="soft">Las transferencias cambian la ubicación del dinero, pero nunca el patrimonio total.</p></div><div className="buttonRow"><button onClick={exportCsv}>Exportar CSV</button><button className={showTransactionFilters ? "activeFilterButton" : ""} onClick={() => setShowTransactionFilters((open) => !open)} aria-expanded={showTransactionFilters}>Filtrar</button><button className="primary" disabled={!accounts.length} onClick={() => openTransactionModal()}>＋ Movimiento</button></div></div><TransactionTable data={data} act={act} openTask={openTask} onEdit={(transaction) => { setTransactionDetailMode(false); setTransactionEdit(transaction); }} filtersOpen={showTransactionFilters} /></section>}
    {tab === "budget" && <BudgetPanel data={data} act={act} month={budgetMonth} setMonth={setBudgetMonth} manageCategories={() => setCategoryModal("manager")} assignBudget={() => setBudgetAssignmentModal(true)} openTransaction={(transaction) => { setTransactionDetailMode(true); setTransactionEdit(transaction); }} newTransaction={(categoryId, conceptId) => openTransactionModal({ categoryId, expenseOnly: true, conceptId })} openForecastTask={(id) => { const task=data.tasks.find((item)=>item.id===id); if(task)openTask(task); }} renderReminder={renderReminder} notificationTarget={notificationTarget} />}
    {tab === "obligations" && <Obligations data={data} act={act} onNew={() => setObligationModal(null)} onEdit={(value) => setObligationModal(value)} renderReminder={renderReminder} notificationTarget={notificationTarget} />}
    {tab === "goals" && <GoalsPanel data={data} act={act} onNew={() => setGoalModal(true)} />}
    {tab === "reports" && <Reports data={data} exportCsv={exportCsv} scenario={projectionScenario} includeUncertain={includeUncertainIncome} setIncludeUncertain={setIncludeUncertainIncome} onClassify={() => setTab("obligations")} />}
    {accountModal !== false && <AccountForm account={accountModal || undefined} data={data} act={act} close={() => setAccountModal(false)} />}
    {accountShare && <AccountShareModal account={accountShare} close={() => setAccountShare(null)} />}
    {transactionModal && <TransferTransactionForm data={data} act={act} close={closeTransactionModal} onManageConcepts={() => setConceptManagerFromTransaction(true)} initialCategoryId={transactionPreset?.categoryId || ""} initialConceptId={transactionPreset?.conceptId || ""} expenseOnly={transactionPreset?.expenseOnly || false} />}
    {conceptManagerFromTransaction && <ConceptManager data={data} act={act} close={() => setConceptManagerFromTransaction(false)} />}
    {transactionEdit && <TransactionAmountForm data={data} transaction={transactionEdit} accounts={accounts} act={act} showDetails={transactionDetailMode} close={() => { setTransactionEdit(null); setTransactionDetailMode(false); }} />}
    {budgetAssignmentModal && <BudgetAssignmentModal data={data} act={act} month={budgetMonth} setMonth={setBudgetMonth} close={() => setBudgetAssignmentModal(false)} />}
    {categoryModal === "manager" && <CategoryManager categories={f.categories} data={data} act={act} close={() => setCategoryModal(false)} newCategory={() => setCategoryModal("new")} editCategory={(value) => setCategoryModal(value)} />}
    {categoryModal === "new" && <CategoryForm act={act} close={() => setCategoryModal(false)} />}
    {categoryModal && typeof categoryModal === "object" && <CategoryForm category={categoryModal} act={act} close={() => setCategoryModal("manager")} />}
    {obligationModal !== false && <ObligationForm data={data} obligation={obligationModal || undefined} act={act} close={() => setObligationModal(false)} />}
    {goalModal && <GoalFormModal data={data} act={act} close={() => setGoalModal(false)} />}
  </>;
}

function FinanceOverview({ data, setTab, openTask, scenario, includeUncertain, setIncludeUncertain }: { data: AppData; setTab: (x: FinanceTab) => void; openTask: (task: Task) => void; scenario: ProjectionScenario; includeUncertain: boolean; setIncludeUncertain: (value: boolean) => void }) {
  const f = data.finance;
  const taskContext = (value: Task) => { const area = data.areas.find((x) => x.id === value.areaId), linkedProject = data.projects.find((x) => x.id === value.projectId); return <span className="summaryContexts">{area && <span className="contextBadge areaContext"><i style={{ background: area.color }} />{area.name}</span>}{linkedProject && <span className="contextBadge projectContext">◇ {linkedProject.name}</span>}</span>; };
  const committed = [
    ["Presupuesto por consumir", f.summary.budgetRemainingMinor, "#2463eb"], ["Reservas para otros meses", f.summary.obligationReservedMinor, "#c24247"],
    ["Metas reservadas", f.summary.goalReservedMinor, "#7c5ce7"], ["Colchón de seguridad", f.summary.safetyBufferMinor, "#21835a"],
  ] as const;
  const totalCommitted = committed.reduce((sum, [, value]) => sum + Math.max(0, value), 0);
  const upcoming = f.occurrences.filter((x) => x.status !== "paid").slice(0, 5);
  const linked = data.tasks.filter((x) => (f.taskSpend[x.id] || 0) > 0).sort((a, b) => (f.taskSpend[b.id] || 0) - (f.taskSpend[a.id] || 0)).slice(0, 5);
  return <div className="twocol"><div>
    <section className="panel">
      <div className="panelHead">
        <div><h2>Distribución del dinero comprometido</h2><p className="soft">Porcentaje del total comprometido</p></div>
        <span className="soft">Total {money(totalCommitted)}</span>
      </div>
      {committed.map(([label, value, color]) => {
        const percentage = totalCommitted > 0 ? Math.max(0, value) / totalCommitted * 100 : 0;
        const percentageLabel = percentage.toLocaleString("es-DO", { maximumFractionDigits: 1 });
        return <div className="commitRow" key={label}>
          <div><span>{label}</span><b>{money(value)} <small>{percentageLabel}%</small></b></div>
          <div className="bar" role="img" aria-label={`${label}: ${percentageLabel}% del total comprometido`}><i style={{ width: `${percentage}%`, background: color }} /></div>
        </div>;
      })}
    </section>
    <section className="panel"><div className="panelHead"><h2>Gastos vinculados a tareas</h2><button onClick={() => setTab("transactions")}>Ver movimientos →</button></div>{linked.length ? linked.map((t) => <button className="linkedCost" key={t.id} onClick={() => openTask(t)}><span>{t.title}<small>Estimado: {legacyMoney(t.estimate)}</small>{taskContext(t)}</span><b>{money(f.taskSpend[t.id])}</b></button>) : <Empty>Cuando vincules un gasto a una tarea, aparecerá aquí.</Empty>}</section>
  </div><div>
    <section className="panel"><div className="panelHead"><h2>Próximos compromisos</h2><button onClick={() => setTab("obligations")}>Gestionar →</button></div>{upcoming.length ? upcoming.map((x) => { const o = f.obligations.find((z) => z.id === x.obligationId); return <div className="dueRow" key={x.id}><span><b>{o?.title || "Compromiso"}</b><small>{dateLabel(x.dueDate)} · {x.status === "partial" ? "Pago parcial" : "Pendiente"}</small></span><strong>{money(x.expectedMinor - x.paidMinor)}</strong></div>; }) : <Empty>No hay compromisos pendientes.</Empty>}</section>
    <section className="panel"><div className="panelHead"><div className="projectionSummaryHeading"><div className="projectionSummaryTitleRow"><h2>Proyección</h2><label className="checkLabel projectionSummaryToggle"><input type="checkbox" checked={includeUncertain} onChange={(event) => setIncludeUncertain(event.target.checked)} />Incluir ingresos inciertos</label></div><span className={`projectionScenarioBadge ${includeUncertain ? "complete" : "conservative"}`} aria-live="polite">{includeUncertain ? "Proyección completa" : "Escenario conservador"}</span></div><button onClick={() => setTab("reports")}>Abrir reporte →</button></div>{scenario.cashflow.length ? scenario.cashflow.slice(0, 6).map((x) => <div className="cashPoint" key={x.date}><span>{dateLabel(x.date)}</span><b className={x.changeMinor < 0 ? "negative" : "positive"}>{x.changeMinor > 0 ? "+" : ""}{money(x.changeMinor)}</b><strong>{money(x.balanceMinor)}</strong></div>) : <p className="soft">Registra obligaciones o movimientos futuros para proyectar tu saldo.</p>}</section>
  </div></div>;
}

function TransactionAmountForm({ data, transaction, accounts, act, close, showDetails = false }: { data: AppData; transaction: FinanceTransaction; accounts: FinanceAccount[]; act: ActionFn; close: () => void; showDetails?: boolean }) {
  const [amount, setAmount] = useState(String(transaction.amountMinor / 100));
  const [accountId, setAccountId] = useState(transaction.accountId);
  const [categoryId, setCategoryId] = useState(transaction.categoryId || "");
  const [paymentMethod, setPaymentMethod] = useState(transaction.paymentMethod || "standard");
  const [manualRechargeTax, setManualRechargeTax] = useState<string | null>(transaction.paymentMethod === "recharge" ? ((transaction.rechargeTaxMinor || 0) / 100).toFixed(2) : null);
  const [rechargeCommission, setRechargeCommission] = useState(transaction.paymentMethod === "recharge" ? (transaction.feeMinor / 100).toFixed(2) : "0.00");
  const [includeRechargeCommission, setIncludeRechargeCommission] = useState(transaction.paymentMethod === "recharge" && transaction.feeMinor > 0);
  const [counterpartyBank, setCounterpartyBank] = useState(transaction.counterpartyBank || "");
  const [transferMode, setTransferMode] = useState(transaction.transferMode || "ach");
  const [description, setDescription] = useState(transaction.description || "");
  const [detail, setDetail] = useState(transaction.detail || (transaction.conceptReviewStatus === "pending" ? transaction.description || "" : ""));
  const [conceptId, setConceptId] = useState(transaction.conceptId || "");
  const [classificationDirty, setClassificationDirty] = useState(false);
  type DistributionDraft = { id?: string; categoryId: string; conceptId: string; amount: string; detail: string; taskId: string; projectId: string };
  const [distributionMode, setDistributionMode] = useState((transaction.distributions || []).length > 0);
  const [clearDistributionOnSave, setClearDistributionOnSave] = useState(false);
  const [editBankFields, setEditBankFields] = useState((transaction.distributions || []).length === 0);
  const [distributionConfirmed, setDistributionConfirmed] = useState(false);
  const [distributionDrafts, setDistributionDrafts] = useState<DistributionDraft[]>(() => (transaction.distributions || []).map((line) => ({ id: line.id, categoryId: line.categoryId, conceptId: line.conceptId, amount: (line.amountMinor / 100).toFixed(2), detail: line.detail || "", taskId: line.taskId || "", projectId: line.projectId || "" })));
  const [saving, setSaving] = useState(false);
  const source = accounts.find((account) => account.id === accountId);
  const destination = data.finance.accounts.find((account) => account.id === transaction.destinationAccountId);
  const expenseTransfer = transaction.type === "expense" && paymentMethod === "transfer";
  const recharge = transaction.type === "expense" && paymentMethod === "recharge";
  const bankAccounts = accounts.filter((account) => account.type === "bank" || account.type === "savings");
  const targetBank = transaction.type === "transfer" ? destination?.bankName || "" : expenseTransfer ? counterpartyBank : "";
  const targetBankId = transaction.type === "transfer" ? destination?.bankId || null : data.finance.banks.find((bank) => normalizeBankName(bank.displayName) === normalizeBankName(targetBank))?.id || null;
  const sameBank = !!source?.bankName && !!targetBank && normalizeBankName(source.bankName) === normalizeBankName(targetBank);
  const effectiveTransferMode = sameBank ? "same_bank" : (["ach", "lbtr"].includes(transferMode) ? transferMode : "ach");
  const fee = (transaction.type === "transfer" || expenseTransfer) && source && targetBank
    ? transferFeeFor(effectiveTransferMode, source.bankName, targetBank, minor(amount), data.finance.settings, source.bankId, targetBankId)
    : 0;
  const rechargeTaxRateBps = data.finance.settings.rechargeTaxRateBps ?? 20;
  const calculatedRechargeTax = calculateRateMinor(minor(amount), rechargeTaxRateBps);
  const rechargeTaxMinor = manualRechargeTax === null ? calculatedRechargeTax : minor(manualRechargeTax);
  const rechargeCommissionMinor = minor(rechargeCommission);
  const categories = data.finance.categories.filter((category) => category.kind === (transaction.type === "income" ? "income" : "expense"));
  const relatedConcepts = data.finance.concepts.filter((concept) => concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === categoryId && relation.conceptId === concept.id));
  const currentConcept = data.finance.concepts.find((concept) => concept.id === transaction.conceptId);
  const conceptOptions = currentConcept && !relatedConcepts.some((concept) => concept.id === currentConcept.id) && categoryId === transaction.categoryId ? [currentConcept, ...relatedConcepts] : relatedConcepts;
  const safeMinor = (value: string) => value.trim() ? minor(value) : 0;
  const currentRechargeTaxMinor = transaction.rechargeTaxMinor ?? 0;
  const distributionBaseMinor = safeMinor(amount);
  const distributionTotalMinor = distributionDrafts.reduce((sum, line) => sum + safeMinor(line.amount), 0);
  const distributionCheck = inspectTransactionDistribution(distributionDrafts.map((line) => ({ id: line.id, categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail, taskId: line.taskId || null, projectId: line.projectId || null })), distributionBaseMinor);
  const distributionEnabled = transaction.type === "expense" && data.finance.settings.schemaV18Ready === true && data.finance.settings.distributionSchemaReady === true && !transaction.goalId && !transaction.obligationOccurrenceId;
  const currentDistributionSignature = JSON.stringify((transaction.distributions?.length ? transaction.distributions : [{ categoryId: transaction.categoryId || "", conceptId: transaction.conceptId || "", amountMinor: transaction.amountMinor, detail: transaction.detail || "", taskId: transaction.taskId || "", projectId: transaction.projectId || "" }]).map((line) => ({ categoryId: line.categoryId || "", conceptId: line.conceptId || "", amountMinor: line.amountMinor, detail: line.detail || "", taskId: line.taskId || "", projectId: line.projectId || "" })));
  const draftDistributionSignature = JSON.stringify(distributionDrafts.map((line) => ({ categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail || "", taskId: line.taskId || "", projectId: line.projectId || "" })));
  const distributionChanged = distributionMode && currentDistributionSignature !== draftDistributionSignature;
  const bankTermsChanged = minor(amount) !== transaction.amountMinor || accountId !== transaction.accountId || paymentMethod !== transaction.paymentMethod || (paymentMethod === "transfer" && (counterpartyBank.trim() !== transaction.counterpartyBank || effectiveTransferMode !== transaction.transferMode)) || (paymentMethod === "recharge" && (rechargeTaxMinor !== transaction.rechargeTaxMinor || rechargeCommissionMinor !== transaction.feeMinor));
  const proposedTaxMinor = recharge ? (bankTermsChanged ? rechargeTaxMinor : currentRechargeTaxMinor) : 0;
  const proposedFeeMinor = recharge ? (bankTermsChanged ? rechargeCommissionMinor : transaction.feeMinor) : expenseTransfer ? (bankTermsChanged ? fee : transaction.feeMinor) : 0;
  const withHeaderTax = (lines: Array<{ categoryId: string | null; conceptId: string | null; amountMinor: number }>, taxMinor: number) => {
    const result = lines.map((line) => ({ categoryId: line.categoryId || "", conceptId: line.conceptId || "", amountMinor: line.amountMinor }));
    if (taxMinor > 0) result.push({ categoryId: transaction.categoryId || "", conceptId: transaction.conceptId || "", amountMinor: taxMinor });
    return result;
  };
  const beforeBudgetAllocation = withHeaderTax(transaction.distributions?.length ? transaction.distributions : [{ categoryId: transaction.categoryId, conceptId: transaction.conceptId, amountMinor: transaction.amountMinor }], currentRechargeTaxMinor);
  const afterBudgetAllocation = withHeaderTax(distributionDrafts.map((line) => ({ categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount) })), proposedTaxMinor);
  const summarizeAllocations = (lines: typeof beforeBudgetAllocation) => { const totals = new Map<string, { categoryId: string; conceptId: string; amountMinor: number }>(); for (const line of lines) { const key = `${line.categoryId}\u0000${line.conceptId}`; const row = totals.get(key) || { categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: 0 }; row.amountMinor += line.amountMinor; totals.set(key, row); } return totals; };
  const beforeAllocationTotals = summarizeAllocations(beforeBudgetAllocation);
  const afterAllocationTotals = summarizeAllocations(afterBudgetAllocation);
  const budgetDistributionChanges = [...new Set([...beforeAllocationTotals.keys(), ...afterAllocationTotals.keys()])].map((key) => { const before = beforeAllocationTotals.get(key), after = afterAllocationTotals.get(key); return { categoryId: after?.categoryId || before?.categoryId || "", conceptId: after?.conceptId || before?.conceptId || "", beforeMinor: before?.amountMinor || 0, afterMinor: after?.amountMinor || 0 }; }).filter((row) => row.beforeMinor !== row.afterMinor);
  const currentBankDebitMinor = transaction.amountMinor + currentRechargeTaxMinor + transaction.feeMinor;
  const proposedBankDebitMinor = minor(amount) + proposedTaxMinor + proposedFeeMinor;
  const bankNames = [...new Set([...accounts.map((account) => account.bankName), ...Object.keys(data.finance.settings.transferBankFees || {})].filter(Boolean))].sort();
  const detailAccount = data.finance.accounts.find((account) => account.id === transaction.accountId)?.name || "Cuenta";
  const detailDestination = data.finance.accounts.find((account) => account.id === transaction.destinationAccountId)?.name || "No aplica";
  const detailCategory = data.finance.categories.find((category) => category.id === transaction.categoryId)?.name || "Sin categoría";
  const detailTask = data.tasks.find((task) => task.id === transaction.taskId)?.title;
  const detailProject = data.projects.find((project) => project.id === transaction.projectId)?.name;
  const detailGoal = data.finance.goals.find((goal) => goal.id === transaction.goalId)?.title;
  const detailStatus = transaction.status === "voided" ? "Anulado" : transaction.occurredOn > localToday() ? "Futuro" : "Confirmado";
  const detailLinks = [detailTask, detailProject, detailGoal, transaction.obligationOccurrenceId ? "Obligación" : ""].filter(Boolean).join(" · ") || "Sin vínculos";
  const updateDistributionLine = (index: number, key: keyof DistributionDraft, value: string) => { setDistributionConfirmed(false); setDistributionDrafts((current) => current.map((line, lineIndex) => {
    if (lineIndex !== index) return line;
    if (key === "categoryId") return { ...line, categoryId: value, conceptId: data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === value && relation.conceptId === line.conceptId) ? line.conceptId : "" };
    if (key === "taskId") {
      const task = data.tasks.find((item) => item.id === value);
      return { ...line, taskId: value, projectId: task?.projectId || line.projectId };
    }
    return { ...line, [key]: value };
  })); };
  const toggleDistribution = () => {
    if (!distributionEnabled) return;
    if (distributionMode) {
      if (!window.confirm("Al guardar como movimiento simple se conservará una sola clasificación y se quitarán las demás líneas. ¿Quieres continuar?")) return;
      const first = distributionDrafts[0];
      if (first) { setCategoryId(first.categoryId); setConceptId(first.conceptId); setClassificationDirty(true); }
      setDistributionMode(false);
      setClearDistributionOnSave((transaction.distributions || []).length > 0);
      setEditBankFields(true);
      return;
    }
    const current = distributionDrafts[0] || { categoryId: categoryId || transaction.categoryId || "", conceptId: conceptId || transaction.conceptId || "", amount: amount, detail, taskId: transaction.taskId || "", projectId: transaction.projectId || "" };
    const seeded = distributionDrafts.length ? distributionDrafts : [current];
    setDistributionDrafts([...seeded, { categoryId: "", conceptId: "", amount: "", detail: "", taskId: "", projectId: "" }]);
    setDistributionMode(true);
    setClearDistributionOnSave(false);
    setEditBankFields(false);
    setDistributionConfirmed(false);
  };
  const assignRemainingToLine = (index: number) => {
    const otherMinor = distributionDrafts.reduce((sum, line, lineIndex) => sum + (lineIndex === index ? 0 : safeMinor(line.amount)), 0);
    const remaining = distributionBaseMinor - otherMinor;
    if (remaining > 0) updateDistributionLine(index, "amount", (remaining / 100).toFixed(2));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (distributionMode && !distributionCheck.valid) return;
    if (distributionMode && distributionChanged && !distributionConfirmed) return;
    setSaving(true);
    try {
      if (distributionMode && !bankTermsChanged) {
        if (distributionChanged) await act("finance.transaction.redistribute", { id: transaction.id, expectedUpdatedAt: transaction.updatedAt || "", expectedDistributionRevision: transaction.distributionRevision || "", distributions: distributionDrafts.map((line) => ({ ...(line.id ? { id: line.id } : {}), categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail, taskId: line.taskId || null, projectId: line.projectId || null })) });
      } else {
        await act("finance.transaction.update_amount", { id: transaction.id, amountMinor: minor(amount), accountId, ...(transaction.type === "income" ? { categoryId } : transaction.type === "expense" && !distributionMode && classificationDirty ? { categoryId, conceptId: conceptId || null } : {}), ...(transaction.type === "expense" ? { detail } : {}), paymentMethod: transaction.type === "expense" ? paymentMethod : transaction.paymentMethod, ...(recharge ? { rechargeTaxMinor, rechargeCommissionMinor } : {}), counterpartyBank: expenseTransfer ? counterpartyBank : transaction.counterpartyBank, transferMode: transaction.type === "transfer" || expenseTransfer ? effectiveTransferMode : null, description, ...(distributionMode ? { expectedUpdatedAt: transaction.updatedAt || "", expectedDistributionRevision: transaction.distributionRevision || "", distributions: distributionDrafts.map((line) => ({ ...(line.id ? { id: line.id } : {}), categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail, taskId: line.taskId || null, projectId: line.projectId || null })) } : clearDistributionOnSave ? { expectedUpdatedAt: transaction.updatedAt || "", expectedDistributionRevision: transaction.distributionRevision || "", distributions: [], ...(classificationDirty ? { categoryId, conceptId: conceptId || null } : {}) } : {}) });
      }
      close();
    } finally { setSaving(false); }
  };
  return <Modal title={showDetails ? "Detalle del gasto" : "Editar movimiento"} onClose={close} wide>
    <form className="form" onSubmit={submit}>
      {showDetails && <section className="transactionReadOnly" aria-label="Detalles del movimiento"><div className="transactionReadOnlyHead"><div><h3>Datos del movimiento</h3><p>Estos datos se muestran en solo vista. Los campos editables aparecen debajo.</p></div><span className="status">{detailStatus}</span></div><div className="transactionReadOnlyGrid"><div><span>Tipo</span><b>{names[transaction.type]}</b></div><div><span>Fecha</span><b>{dateLabel(transaction.occurredOn)}</b></div><div><span>Cuenta de origen</span><b>{detailAccount}</b></div><div><span>Cuenta destino</span><b>{detailDestination}</b></div><div><span>Categoría actual</span><b>{detailCategory}</b></div>{transaction.paymentMethod === "recharge" && <div><span>Comisión/cargo de recarga registrado</span><b>{money(transaction.rechargeTaxMinor)}</b></div>}<div><span>Comisión bancaria adicional</span><b>{money(transaction.feeMinor)}</b></div><div><span>Vínculos</span><b>{detailLinks}</b></div><div><span>Registrado</span><b>{new Date(transaction.createdAt).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })}</b></div><div><span>Identificador</span><b className="detailId">{transaction.id}</b></div></div></section>}
      <div className="infoBox"><b>{currentConcept?.concept || transaction.description || names[transaction.type]}{transaction.detail ? ` · ${transaction.detail}` : ""}</b><span>{data.finance.settings.schemaV18Ready === true ? "Concepto y detalle se guardan por separado." : "Compatibilidad temporal v17: se conserva el texto de concepto y la edición existente."} Los cargos de recarga existentes se conservan.</span></div>
      {transaction.type === "expense" && transaction.conceptReviewStatus === "pending" && <div className="warningBox"><b>Clasificación histórica pendiente</b><span>Cambiar el importe o el detalle no asigna un concepto. Usa Finanzas → Presupuesto → Revisión de datos históricos para confirmar su clasificación con una vista previa.</span></div>}
      {(!transaction.distributions?.length || editBankFields) ? <div className="formgrid"><label>Cuenta de origen*<select required value={accountId} onChange={(event) => {setDistributionConfirmed(false);setAccountId(event.target.value);}}>{(recharge ? bankAccounts : accounts).map((account) => <option value={account.id} key={account.id}>{account.name}{account.bankName ? ` · ${account.bankName}` : ""}</option>)}</select></label><label>{recharge ? "Importe de la recarga RD$*" : "Importe RD$*"}<input required autoFocus type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(event) => {setDistributionConfirmed(false);setAmount(event.target.value);}} /></label></div> : <section className="distributionBankSummary"><div><span>Cuenta</span><b>{detailAccount}</b></div><div><span>Importe bancario</span><b>{money(currentBankDebitMinor)}</b></div><div><span>Base imputable</span><b>{money(transaction.amountMinor)}</b></div>{currentRechargeTaxMinor>0&&<div><span>Impuesto/cargo de recarga</span><b>{money(currentRechargeTaxMinor)}</b></div>}{transaction.feeMinor>0&&<div><span>Comisión bancaria</span><b>{money(transaction.feeMinor)}</b></div>}<button type="button" onClick={()=>setEditBankFields(true)}>Editar datos bancarios</button></section>}
      {!distributionMode && (transaction.type === "income" || transaction.type === "expense") && <label>Categoría{recharge ? "*" : ""}<select required={recharge || transaction.type === "expense"} value={categoryId} onChange={(event) => { const next=event.target.value; setCategoryId(next); if(transaction.type==="expense"){setClassificationDirty(true);if(!data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===next&&relation.conceptId===conceptId))setConceptId("");} }}><option value="">{recharge ? "Selecciona una categoría…" : "Sin categoría"}</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>}
      {transaction.type === "expense" && <section className="distributionMode" aria-label="Distribución presupuestaria">
        <div className="distributionModeHead"><div><b>{distributionMode ? "Distribución del gasto" : "Clasificación del gasto"}</b><p>{distributionMode ? "Una sola operación bancaria, con imputaciones independientes." : "El formulario habitual sigue siendo suficiente para un gasto sencillo."}</p></div><button type="button" disabled={!distributionEnabled} onClick={toggleDistribution}>{distributionMode ? "Volver a un concepto" : "Distribuir entre varios conceptos"}</button></div>
        {!distributionEnabled && <small>La distribución estará disponible cuando el esquema esté instalado. Los gastos vinculados a obligaciones o metas conservan su tratamiento actual.</small>}
        {distributionMode && <>
          <div className="distributionSummary" aria-live="polite"><span>Importe del movimiento <b>{money(distributionBaseMinor)}</b></span><span>Base imputable <b>{money(distributionBaseMinor)}</b></span><span>Distribuido <b>{money(distributionTotalMinor)}</b></span><span>{distributionCheck.remainingMinor >= 0 ? "Restante" : "Exceso"} <b>{money(Math.abs(distributionCheck.remainingMinor))}</b></span><span>Débito bancario estimado <b>{money(distributionBaseMinor + (recharge ? rechargeTaxMinor : 0) + (expenseTransfer ? fee : 0) + (recharge ? rechargeCommissionMinor : 0))}</b></span></div>
          <p className="soft">Impuesto y cargos quedan fuera de la base distribuida. El impuesto conserva la partida, concepto y vínculos de cabecera; las comisiones siguen separadas. Cambiar las líneas no modifica el débito bancario.</p>
          {distributionDrafts.map((line, index) => {
            const lineConcepts = data.finance.concepts.filter((item) => item.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === line.categoryId && relation.conceptId === item.id));
            const retainedConcept = data.finance.concepts.find((item) => item.id === line.conceptId);
            const conceptChoices = retainedConcept && !lineConcepts.some((item) => item.id === retainedConcept.id) ? [retainedConcept, ...lineConcepts] : lineConcepts;
            return <article className="distributionCard" key={line.id || `draft-${index}`}><div className="distributionCardHead"><b>Imputación {index + 1}</b><button type="button" className="iconDanger" disabled={distributionDrafts.length <= 2} onClick={() => {setDistributionConfirmed(false);setDistributionDrafts((current) => current.filter((_, lineIndex) => lineIndex !== index));}} aria-label={`Eliminar imputación ${index + 1}`}>×</button></div>
              <label>Partida*<select required value={line.categoryId} onChange={(event) => updateDistributionLine(index, "categoryId", event.target.value)}><option value="">Selecciona una partida…</option>{categories.filter((item) => item.kind === "expense").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Concepto*<select required value={line.conceptId} onChange={(event) => updateDistributionLine(index, "conceptId", event.target.value)}><option value="">Selecciona un concepto…</option>{conceptChoices.map((item) => <option key={item.id} value={item.id}>{item.concept}{item.active ? "" : " · archivado"}</option>)}</select></label>
              <div className="distributionAmountRow"><label>Importe RD$*<input required type="number" inputMode="decimal" min="0.01" step="0.01" value={line.amount} onChange={(event) => updateDistributionLine(index, "amount", event.target.value)} /></label><button type="button" onClick={() => assignRemainingToLine(index)} disabled={distributionBaseMinor - (distributionTotalMinor - safeMinor(line.amount)) <= 0}>Asignar restante</button></div>
              <details><summary>Detalle y vínculo opcional</summary><label>Detalle<input maxLength={2000} value={line.detail} onChange={(event) => updateDistributionLine(index, "detail", event.target.value)} /></label><label>Tarea<select value={line.taskId} onChange={(event) => updateDistributionLine(index, "taskId", event.target.value)}><option value="">Sin tarea</option>{data.tasks.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>Proyecto<select value={line.projectId} onChange={(event) => updateDistributionLine(index, "projectId", event.target.value)}><option value="">Sin proyecto</option>{data.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></details>
            </article>;
          })}
          <button type="button" onClick={() => {setDistributionConfirmed(false);setDistributionDrafts((current) => [...current, { categoryId: "", conceptId: "", amount: "", detail: "", taskId: "", projectId: "" }]);}} disabled={distributionDrafts.length >= 50}>＋ Agregar imputación</button>
          {!distributionCheck.valid && <div className="warningBox" role="alert"><b>La distribución no está completa</b><span>{distributionCheck.errors.join(" ")}</span></div>}
          {distributionChanged && <section className="distributionComparison" aria-label="Comparación presupuestaria antes y después"><h3>Efecto presupuestario</h3><div className="distributionComparisonGrid"><span>Débito bancario antes</span><b>{money(currentBankDebitMinor)}</b><span>Débito bancario después</span><b>{money(proposedBankDebitMinor)}</b><span>Variación del débito</span><b>{money(proposedBankDebitMinor-currentBankDebitMinor)}</b></div><div className="distributionCompareRows">{budgetDistributionChanges.map((row)=>{const categoryName=data.finance.categories.find((item)=>item.id===row.categoryId)?.name||"Partida";const conceptName=data.finance.concepts.find((item)=>item.id===row.conceptId)?.concept||"Concepto";return <article className="distributionCompareRow" key={`${row.categoryId}:${row.conceptId}`}><b>{categoryName} · {conceptName}</b><span>Antes {money(row.beforeMinor)} → Después {money(row.afterMinor)}</span><small>Cambio {money(row.afterMinor-row.beforeMinor)}</small></article>;})}</div><label className="inlineCheck"><input type="checkbox" checked={distributionConfirmed} onChange={(event)=>setDistributionConfirmed(event.target.checked)} />Confirmo esta redistribución presupuestaria; el movimiento bancario conserva su identidad.</label></section>}
        </>}
      </section>}
      {(!transaction.distributions?.length || editBankFields) && <>
      {transaction.type === "expense" && <div className="formgrid"><label>Método de pago<select value={paymentMethod} onChange={(event) => { const method = event.target.value; setDistributionConfirmed(false); setPaymentMethod(method); if (method !== "recharge") { setManualRechargeTax(null); setRechargeCommission("0.00"); setIncludeRechargeCommission(false); } else if (transaction.paymentMethod !== "recharge") { setManualRechargeTax(null); setRechargeCommission("0.00"); setIncludeRechargeCommission(false); if (!bankAccounts.some((account) => account.id === accountId)) setAccountId(bankAccounts[0]?.id || ""); } }}><option value="standard">Efectivo, tarjeta u otro</option><option value="transfer">Transferencia bancaria</option><option value="recharge" disabled={data.finance.settings.rechargeSchemaReady !== true && paymentMethod !== "recharge"}>Recarga</option></select></label>{expenseTransfer && <label>Banco destino*<input required list="edit-expense-bank-list" value={counterpartyBank} onChange={(event) => setCounterpartyBank(event.target.value)} placeholder="Banco del destinatario" /><datalist id="edit-expense-bank-list">{bankNames.map((bank) => <option value={bank} key={bank} />)}</datalist></label>}</div>}
      {recharge && <><div className="formgrid"><div className="transferPreview"><span>Cargo registrado en esta recarga</span><b>{money(rechargeTaxMinor)}</b><small>El importe histórico se conserva, aunque cambie la tasa configurada para recargas nuevas.</small></div><div className="transferPreview"><span>Débito total de la cuenta</span><b>{money(minor(amount) + rechargeTaxMinor + rechargeCommissionMinor)}</b><small>Principal más los cargos registrados.</small></div></div><label>Comisión/cargo real de recarga RD$<input type="number" min="0" step="0.01" value={manualRechargeTax ?? (calculatedRechargeTax / 100).toFixed(2)} onChange={(event) => setManualRechargeTax(event.target.value)} /><small>Modifica este importe solo si el débito real fue distinto.</small></label><label className="inlineCheck"><input type="checkbox" checked={includeRechargeCommission} onChange={(event) => { setIncludeRechargeCommission(event.target.checked); if (!event.target.checked) setRechargeCommission("0.00"); }} />Añadir otra comisión bancaria cobrada por separado</label>{includeRechargeCommission && <label>Comisión bancaria adicional RD$<input type="number" min="0" step="0.01" value={rechargeCommission} onChange={(event) => setRechargeCommission(event.target.value)} /></label>}<div className="infoBox"><b>Desglose del débito</b><span>Principal {money(minor(amount))} · Comisión/cargo de recarga {money(rechargeTaxMinor)}{rechargeCommissionMinor > 0 ? ` · Comisión bancaria adicional ${money(rechargeCommissionMinor)}` : ""}</span><span>Total de cuenta {money(minor(amount) + rechargeTaxMinor + rechargeCommissionMinor)}</span></div></>}
      {(transaction.type === "transfer" || expenseTransfer) && <div className="formgrid"><label>Modalidad<select value={effectiveTransferMode} disabled={sameBank} onChange={(event) => setTransferMode(event.target.value)}>{sameBank ? <option value="same_bank">Mismo banco</option> : <><option value="ach">ACH (normal)</option><option value="lbtr">LBTR / inmediata</option></>}</select></label><div className="transferPreview"><span>Comisión automática</span><b>{money(fee)}</b><small>{sameBank ? "Tarifa configurada para cuentas del mismo banco." : "Tarifa según el banco destino y la modalidad."}</small></div></div>}
      {(transaction.type === "transfer" || expenseTransfer) && fee > 0 && <div className="infoBox"><b>Total que saldrá de la cuenta: {money(minor(amount) + fee)}</b><span>La comisión se conservará como gasto bancario y se recalculará al guardar.</span></div>}
      </>}
      {!distributionMode && (transaction.type === "expense" ? data.finance.settings.schemaV18Ready === true ? <><label>Concepto<select required={classificationDirty} value={conceptId} onChange={(event) => {setConceptId(event.target.value);setClassificationDirty(true);}}><option value="">{transaction.conceptReviewStatus === "pending" ? "Pendiente de revisar" : "Selecciona…"}</option>{conceptOptions.map((concept) => <option value={concept.id} key={concept.id}>{concept.concept}{concept.active ? "" : " · archivado"}</option>)}</select></label><label>Detalle<textarea maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} /></label>{classificationDirty && <div className="infoBox"><b>Reclasificación explícita</b><span>Al guardar se modificará la partida o el concepto de este movimiento histórico. El monto permanecerá igual, pero puede cambiar su distribución por partida.</span></div>}</> : <ConceptInput concepts={data.finance.concepts.filter((concept) => concept.active)} name="description" value={description} onChange={(event) => setDescription(event.target.value)} required placeholder="Concepto o descripción del gasto" /> : <ConceptInput concepts={data.finance.concepts.filter((concept) => concept.active)} name="description" value={description} onChange={(event) => setDescription(event.target.value)} required={transaction.type !== "transfer"} placeholder="Descripción del movimiento" />)}
      {transaction.obligationOccurrenceId && <p className="soft">Este movimiento está vinculado a una obligación; también se actualizará el importe pagado de ese vencimiento.</p>}{transaction.goalId && transaction.goalReservationConsumedMinor > 0 && <p className="soft">El consumo de la reserva de la meta se ajustará al nuevo importe.</p>}
      <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving || (distributionMode && !distributionCheck.valid)}>{saving ? "Guardando…" : "Guardar cambios"}</button></div>
    </form>
  </Modal>;
}

function TransactionTable({ data, act, openTask, onEdit, filtersOpen }: { data: AppData; act: ActionFn; openTask: (task: Task) => void; onEdit: (transaction: FinanceTransaction) => void; filtersOpen: boolean }) {
  const f = data.finance, account = (id: string | null) => f.accounts.find((x) => x.id === id)?.name || "Cuenta", category = (id: string | null) => f.categories.find((x) => x.id === id)?.name || "Sin categoría", goal = (id: string | null) => f.goals.find((x) => x.id === id)?.title, concept = (id: string | null) => f.concepts.find((x) => x.id === id)?.concept;
  const initialFilters: MovementFilters = { query: "", dateFrom: "", dateTo: "", accountId: "", direction: "all", categoryId: "", conceptId: "" };
  const [filters, setFilters] = useState<MovementFilters>(initialFilters);
  const filteredTransactions = f.transactions.filter((transaction) => matchesMovementFilters(transaction, filters, {
    typeName: names[transaction.type],
    accountName: f.accounts.find((item) => item.id === transaction.accountId)?.name,
    destinationAccountName: f.accounts.find((item) => item.id === transaction.destinationAccountId)?.name,
    categoryName: f.categories.find((item) => item.id === transaction.categoryId)?.name,
    taskName: data.tasks.find((item) => item.id === transaction.taskId)?.title,
    projectName: data.projects.find((item) => item.id === transaction.projectId)?.name,
    goalName: f.goals.find((item) => item.id === transaction.goalId)?.title,
    amountFormatted: (transaction.amountMinor / 100).toFixed(2),
    feeFormatted: (transaction.feeMinor / 100).toFixed(2),
  }));
  const activeFilterCount = [filters.query, filters.dateFrom, filters.dateTo, filters.accountId, filters.direction !== "all" ? filters.direction : "", filters.categoryId, filters.conceptId].filter(Boolean).length;
  const classFilterActive = !!(filters.categoryId || filters.conceptId);
  const matchedSubtotalMinor = filteredTransactions.reduce((sum, transaction) => sum + (movementMatchedAmountMinor(transaction, filters) || 0), 0);
  const fullMovementTotalMinor = filteredTransactions.reduce((sum, transaction) => sum + (transaction.type === "expense" || transaction.type === "transfer" ? transaction.amountMinor + (transaction.rechargeTaxMinor || 0) + transaction.feeMinor : transaction.amountMinor), 0);
  const accountScope = f.selectedSpaceId ? new Set(f.accounts.map((item) => item.id)) : null;
  const visibleRows: Array<{ transaction: FinanceTransaction; leg: "single" | "source" | "destination"; showActions: boolean }> = [];
  for (const transaction of filteredTransactions) {
    if (transaction.type !== "transfer" || !transaction.destinationAccountId) {
      visibleRows.push({ transaction, leg: "single", showActions: true });
      continue;
    }
    const legs = [
      { leg: "source" as const, accountId: transaction.accountId, direction: "debit" as const },
      { leg: "destination" as const, accountId: transaction.destinationAccountId, direction: "credit" as const },
    ].filter((item) => (!accountScope || accountScope.has(item.accountId)) && (!filters.accountId || item.accountId === filters.accountId) && (filters.direction === "all" || filters.direction === item.direction) && (!classFilterActive || item.leg === "source"));
    legs.forEach((item, index) => visibleRows.push({ transaction, leg: item.leg, showActions: index === 0 }));
  }
  const setFilter = <K extends keyof MovementFilters>(key: K, value: MovementFilters[K]) => setFilters((current) => ({ ...current, [key]: value }));
  const accounts = f.accounts.filter((item) => !item.archived);
  return <>
    {filtersOpen && <div className="movementFilters" role="region" aria-label="Filtros de movimientos">
      <div className="movementFilterHead"><div><b>Filtrar movimientos</b><p>Busca en todos los campos o combina los filtros para acotar la lista.</p></div><span className="filterCount">{filteredTransactions.length} de {f.transactions.length}</span></div>
      <div className="movementFilterGrid">
        <label className="movementFilterSearch">Texto libre<input type="search" autoFocus value={filters.query} onChange={(event) => setFilter("query", event.target.value)} placeholder="Número, concepto, cuenta, categoría…" /></label>
        <label>Desde<input type="date" value={filters.dateFrom} onChange={(event) => setFilter("dateFrom", event.target.value)} /></label>
        <label>Hasta<input type="date" value={filters.dateTo} onChange={(event) => setFilter("dateTo", event.target.value)} /></label>
        <label>Cuenta<select value={filters.accountId} onChange={(event) => setFilter("accountId", event.target.value)}><option value="">Todas las cuentas</option>{accounts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label>Movimiento<select value={filters.direction} onChange={(event) => setFilter("direction", event.target.value as MovementFilters["direction"])}><option value="all">Débito y crédito</option><option value="debit">Sólo débito</option><option value="credit">Sólo crédito</option></select></label>
        <label>Partida<select value={filters.categoryId || ""} onChange={(event) => setFilter("categoryId", event.target.value)}><option value="">Todas las partidas</option>{f.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Concepto<select value={filters.conceptId || ""} onChange={(event) => setFilter("conceptId", event.target.value)}><option value="">Todos los conceptos</option>{f.concepts.map((item) => <option key={item.id} value={item.id}>{item.concept}</option>)}</select></label>
      </div>
      {classFilterActive && <div className="distributionSummary"><span>Movimientos únicos <b>{filteredTransactions.length}</b></span><span>Subtotal de la clasificación <b>{money(matchedSubtotalMinor)}</b></span><span>Suma bancaria completa <b>{money(fullMovementTotalMinor)}</b></span></div>}
      <div className="movementFilterFooter"><span className="filterHint">Una sola fecha: usa Desde o Hasta. Para un rango, completa ambas. Las distribuciones filtran movimientos sin repetirlos.</span><button type="button" onClick={() => setFilters(initialFilters)} disabled={!activeFilterCount}>Limpiar filtros{activeFilterCount ? ` · ${activeFilterCount}` : ""}</button></div>
    </div>}
    {!f.transactions.length ? <Empty>No hay movimientos registrados.</Empty> : !filteredTransactions.length ? <Empty>No hay movimientos que coincidan con estos filtros.</Empty> : !visibleRows.length ? <Empty>No hay movimientos que coincidan con estos filtros.</Empty> : <div className="tableWrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Cuenta</th><th>Vínculo</th><th>Importe</th><th /></tr></thead><tbody>{visibleRows.map(({ transaction: x, leg, showActions }) => {
      const t = data.tasks.find((z) => z.id === x.taskId), p = data.projects.find((z) => z.id === x.projectId), lines = x.distributions || [];
      const matched = classFilterActive ? movementMatchedAmountMinor(x, filters) : null;
      const internalTransfer = leg !== "single";
      const incoming = leg === "destination";
      const sourceAccountName = x.sourceAccountNameSnapshot || account(x.accountId);
      const destinationAccountName = x.destinationAccountNameSnapshot || account(x.destinationAccountId);
      const displayedAccount = leg === "source" ? sourceAccountName : leg === "destination" ? destinationAccountName : sourceAccountName;
      const fullAmount = x.type === "expense" || x.type === "transfer" ? x.amountMinor + (x.rechargeTaxMinor || 0) + x.feeMinor : x.amountMinor;
      const transactionTitle = internalTransfer ? (incoming ? "Transferencia interna recibida" : "Transferencia interna enviada") : lines.length ? x.description || "Gasto distribuido" : concept(x.conceptId) || x.description || names[x.type];
      return <tr className={x.status === "voided" ? "voided" : ""} key={`${x.id}:${leg}`}><td>{dateLabel(x.occurredOn)}</td><td><b>{transactionTitle}</b>{x.detail && <small className="tableSub">Detalle: {x.detail}</small>}<small className="tableSub">{x.conceptReviewStatus === "pending" && x.type === "expense" ? "Clasificación histórica pendiente · " : ""}{internalTransfer ? incoming ? "Crédito en cuenta destino" : "Débito en cuenta de origen" : names[x.type]}{!internalTransfer && x.paymentMethod === "transfer" ? " · Pagado por transferencia" : ""}{x.transferMode ? ` · ${x.transferMode === "same_bank" ? "Mismo banco" : x.transferMode === "lbtr" ? "LBTR / inmediata" : "ACH"}` : ""}{internalTransfer ? "" : ` · ${lines.length ? `Clasificación de cabecera: ${category(x.categoryId)}` : category(x.categoryId)}`}</small>{lines.length > 0 && !internalTransfer && <details className="transactionDistributionSummary"><summary>Distribuido en {lines.length} imputaciones</summary><ul>{lines.map((line) => <li key={line.id}><span><b>{category(line.categoryId)}</b> · {concept(line.conceptId) || "Concepto"}{line.detail ? ` · ${line.detail}` : ""}{line.taskId && <small className="tableSub">Tarea: {data.tasks.find((item) => item.id === line.taskId)?.title || "Tarea"}</small>}{line.projectId && <small className="tableSub">Proyecto: {data.projects.find((item) => item.id === line.projectId)?.name || "Proyecto"}</small>}</span><strong>{money(line.amountMinor)}</strong></li>)}</ul></details>}</td><td>{displayedAccount}{leg === "single" && x.destinationAccountId && <small className="tableSub">→ {x.destinationAccountNameSnapshot || account(x.destinationAccountId)}{x.destinationBankNameSnapshot ? ` · ${x.destinationBankNameSnapshot}` : ""}</small>}{leg === "single" && x.counterpartyBank && !x.destinationAccountId && <small className="tableSub">→ {x.destinationBankNameSnapshot || x.counterpartyBank}</small>}{leg === "single" && x.sourceBankNameSnapshot && <small className="tableSub">{x.sourceBankNameSnapshot}</small>}{internalTransfer && <small className="tableSub">{incoming ? `Desde ${x.sourceAccountNameSnapshot || account(x.accountId)}${x.sourceBankNameSnapshot ? ` · ${x.sourceBankNameSnapshot}` : ""}` : `Hacia ${x.destinationAccountNameSnapshot || account(x.destinationAccountId)}${x.destinationBankNameSnapshot ? ` · ${x.destinationBankNameSnapshot}` : ""}`}</small>}</td><td>{t ? <button className="lineTitle" onClick={() => openTask(t)}>{t.title}</button> : p?.name || goal(x.goalId) || "—"}{x.goalReservationConsumedMinor > 0 && <small className="tableSub positive">Reserva usada: {money(x.goalReservationConsumedMinor)}</small>}</td><td><b className={incoming || x.type === "income" ? "positive" : x.type === "expense" || leg === "source" || x.feeMinor ? "negative" : ""}>{incoming || x.type === "income" ? "+" : x.type === "expense" || leg === "source" ? "−" : ""}{money(x.amountMinor)}</b>{classFilterActive && matched !== null && <small className="tableSub">Subtotal del filtro: {money(matched)}</small>}{!incoming && (x.type === "expense" || x.type === "transfer") && (x.rechargeTaxMinor || x.feeMinor) > 0 && <small className="tableSub negative">Débito bancario completo: {money(fullAmount)}</small>}{x.paymentMethod === "recharge" && <small className="tableSub negative">Cargo de recarga: {money(x.rechargeTaxMinor)}</small>}{!incoming && x.feeMinor > 0 && <small className="tableSub negative">{x.paymentMethod === "recharge" ? "Comisión bancaria" : "Comisión de transferencia"}: {money(x.feeMinor)}</small>}{x.occurredOn > localToday() && <small className="tableSub">Futuro</small>}</td><td>{showActions && x.status !== "voided" && <div className="buttonRow"><button title="Editar importe" onClick={() => onEdit(x)}>Editar</button><button className="iconDanger" title="Anular" onClick={() => window.confirm("¿Anular este movimiento? Se conservará en la auditoría y restaurará cualquier reserva de meta utilizada.") && act("finance.transaction.void", { id: x.id, reason: "Anulado desde la aplicación" })}>×</button></div>}</td></tr>;
    })}</tbody></table></div>}
  </>;
}

function AccountForm({ account, data, act, close }: { account?: FinanceAccount; data: AppData; act: ActionFn; close: () => void }) {
  const [f, setF] = useState({
    name: account?.name || "", type: account?.type || "bank", bankId: account?.bankId || "", bankName: account?.bankName || "",
    openingBalance: account ? String(account.openingBalanceMinor / 100) : "", openingBalanceDate: account?.openingBalanceDate || localToday(),
    holderName: account?.holderName || "", holderIdentification: account?.holderIdentification || "", accountNumber: account?.accountNumber || "",
    accountType: account?.accountType || "", currency: account?.currency || "DOP",
    safetyBuffer: account?.safetyBufferMinor == null ? "" : String(account.safetyBufferMinor / 100),
  });
  const [spaceId, setSpaceId] = useState(data.finance.spaces.find((space) => account && space.accountIds.includes(account.id))?.id || data.finance.selectedSpaceId || "");
  const editing = !!account;
  const selectedBank = data.finance.banks.find((bank) => bank.id === f.bankId);
  const update = (key: keyof typeof f, value: string) => setF((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const bankName = selectedBank?.displayName || f.bankName.trim();
    let id = account?.id;
    if (editing) await act("finance.account.update", { id, name: f.name, type: f.type, bankName, bankId: f.bankId || null });
    else {
      const result = await act("finance.account.create", { name: f.name, type: f.type, bankName, bankId: f.bankId || null, openingBalanceMinor: minor(f.openingBalance), openingBalanceDate: f.openingBalanceDate, ...(data.finance.spaceSchemaReady ? { spaceId } : {}) });
      id = result?.id;
    }
    if (id && data.finance.spaceSchemaReady) await act("finance.account.details.update", { id, bankId: f.bankId || null, bankName, holderName: f.holderName, holderIdentification: f.holderIdentification, accountNumber: f.accountNumber, accountType: f.accountType, currency: f.currency.toUpperCase(), ...(data.finance.accountBufferSchemaReady ? { safetyBufferMinor: f.safetyBuffer.trim() ? minor(f.safetyBuffer) : null } : {}) });
    close();
  };
  return <Modal title={editing ? "Editar cuenta y datos bancarios" : "Nueva cuenta"} onClose={close} wide><form className="form" onSubmit={(event) => void submit(event)}>
    {!editing && data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={spaceId} onChange={setSpaceId} />}
    {data.finance.accountBufferSchemaReady && <><label>Colchón de esta cuenta (RD$)<input type="number" min="0" step="0.01" value={f.safetyBuffer} onChange={(event) => update("safetyBuffer", event.target.value)} placeholder="Sin reserva específica" /></label><p className="soft">Se suma una sola vez al colchón del espacio. Las cuentas de crédito o archivadas no aportan reserva. El valor general heredado deja de aplicarse al definir reservas específicas.</p></>}
    <div className="formgrid"><label>Nombre en la aplicación*<input required autoFocus maxLength={200} value={f.name} onChange={(event) => update("name", event.target.value)} placeholder="Ej. Cuenta de nómina" /></label><label>Tipo de cuenta en Finanzas<select value={f.type} onChange={(event) => update("type", event.target.value)}><option value="bank">Cuenta bancaria</option><option value="cash">Efectivo</option><option value="savings">Ahorros</option><option value="credit">Crédito</option></select></label></div>
    <div className="formgrid"><label>Banco o entidad (opcional)<select value={f.bankId} onChange={(event) => { const bank = data.finance.banks.find((item) => item.id === event.target.value); setF((current) => ({ ...current, bankId: event.target.value, bankName: bank?.displayName || "" })); }}><option value="">Sin banco del catálogo</option>{data.finance.banks.filter((bank) => bank.active || bank.id === f.bankId).map((bank) => <option key={bank.id} value={bank.id}>{bank.displayName}{!bank.active ? " · archivado" : ""}</option>)}</select></label>{!f.bankId && <label>Nombre del banco, si lo conoces<input maxLength={200} value={f.bankName} onChange={(event) => update("bankName", event.target.value)} placeholder="Opcional" /></label>}</div>
    <div className="accountDetailsForm"><h3>Datos para recibir transferencias</h3><p className="soft">Todos son opcionales. Completa solo los datos que quieras compartir.</p><div className="formgrid"><label>Titular<input maxLength={200} value={f.holderName} onChange={(event) => update("holderName", event.target.value)} /></label><label>Cédula o identificación<input maxLength={64} value={f.holderIdentification} onChange={(event) => update("holderIdentification", event.target.value)} /></label><label>Número de cuenta<input maxLength={64} value={f.accountNumber} onChange={(event) => update("accountNumber", event.target.value)} /></label><label>Tipo de cuenta para transferir<select value={f.accountType} onChange={(event) => update("accountType", event.target.value)}><option value="">No especificado</option><option value="savings">Ahorro</option><option value="current">Corriente</option><option value="other">Otro</option></select></label><label>Moneda<input maxLength={3} minLength={3} value={f.currency} onChange={(event) => update("currency", event.target.value.toUpperCase())} placeholder="DOP" /></label></div></div>
    {!editing && <div className="formgrid"><label>Saldo inicial RD$<input required type="number" min="0" step="0.01" value={f.openingBalance} onChange={(event) => update("openingBalance", event.target.value)} /></label><label>Fecha de corte<input required type="date" value={f.openingBalanceDate} onChange={(event) => update("openingBalanceDate", event.target.value)} /></label></div>}
    {editing && <p className="soft">El saldo inicial y la fecha de corte se conservan para no alterar el historial.</p>}
    {!data.finance.spaceSchemaReady && <div className="warningBox"><b>Detalles bancarios pendientes</b><span>El esquema aditivo aún no está instalado. Puedes guardar la cuenta ahora; los campos de titular y número se habilitarán al instalarlo.</span></div>}
    <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">{editing ? "Guardar cambios" : "Crear cuenta"}</button></div>
  </form></Modal>;
}

function AccountShareModal({ account, close }: { account: FinanceAccount; close: () => void }) {
  const accountType = account.accountType === "savings" ? "Ahorro" : account.accountType === "current" ? "Corriente" : account.accountType === "other" ? "Otro" : "No especificado";
  const details = [
    `Banco: ${account.bankName || "No especificado"}`,
    `Titular: ${account.holderName || "No especificado"}`,
    `Cédula: ${account.holderIdentification || "No especificada"}`,
    `Número de cuenta: ${account.accountNumber || "No especificado"}`,
    `Tipo de cuenta: ${accountType}`,
    `Moneda: ${account.currency || "DOP"}`,
  ].join("\n");
  const copy = async () => { await navigator.clipboard.writeText(details); };
  const shareImage = async () => {
    const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 760;
    const context = canvas.getContext("2d"); if (!context) throw new Error("Este navegador no permite preparar la tarjeta.");
    const rounded = (x: number, y: number, width: number, height: number, radius: number) => { context.beginPath(); context.roundRect(x, y, width, height, radius); };
    context.fillStyle = "#edf3fb"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff"; rounded(60, 60, 1080, 640, 34); context.fill();
    context.fillStyle = "#1d4ed8"; rounded(92, 94, 1016, 150, 26); context.fill();
    context.fillStyle = "#ffffff"; context.font = "600 25px Arial"; context.fillText("VIDA EN ORDEN · DATOS PARA TRANSFERENCIA", 132, 148);
    context.font = "700 43px Arial"; context.fillText(account.bankName || "Cuenta bancaria", 132, 207);
    const rows: Array<[string,string]> = [["TITULAR",account.holderName||"No especificado"],["CÉDULA / IDENTIFICACIÓN",account.holderIdentification||"No especificada"],["NÚMERO DE CUENTA",account.accountNumber||"No especificado"],["TIPO DE CUENTA",accountType],["MONEDA",account.currency||"DOP"]];
    const wrap = (value: string, maxWidth: number) => { const words=value.split(/\s+/);const lines:string[]=[];let line="";for(const word of words){const candidate=line?`${line} ${word}`:word;if(context.measureText(candidate).width<=maxWidth){line=candidate;continue;}if(line)lines.push(line);line="";for(const char of word){const part=line+char;if(context.measureText(part).width>maxWidth&&line){lines.push(line);line=char;}else line=part;}}if(line)lines.push(line);return lines.slice(0,2); };
    let y=286;
    for (const [label,value] of rows) { context.fillStyle="#64748b";context.font="600 19px Arial";context.fillText(label,132,y,900);context.fillStyle="#172b4d";context.font="600 28px Arial";wrap(value,900).forEach((line,index)=>context.fillText(line,132,y+34+index*27,900));y+=70; }
    context.fillStyle="#8190a5";context.font="18px Arial";context.fillText(account.name,132,674,900);
    const blob: Blob = await new Promise((resolve,reject)=>canvas.toBlob((value)=>value?resolve(value):reject(new Error("No se pudo generar la imagen.")),"image/png"));
    const file = new File([blob], "datos-cuenta.png", { type: "image/png" });
    if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) await navigator.share({ title: `Datos bancarios · ${account.bankName || account.name}`, files: [file] });
    else { const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
  };
  return <Modal title="Datos para recibir transferencias" onClose={close}><div className="shareAccountCard"><span className="shareAccountBrand">VIDA EN ORDEN</span><h2>{account.bankName || "Banco no especificado"}</h2><dl><dt>Titular</dt><dd>{account.holderName || "No especificado"}</dd><dt>Cédula</dt><dd>{account.holderIdentification || "No especificada"}</dd><dt>Número de cuenta</dt><dd>{account.accountNumber || "No especificado"}</dd><dt>Tipo de cuenta</dt><dd>{accountType}</dd><dt>Moneda</dt><dd>{account.currency || "DOP"}</dd></dl><small>{account.name}</small></div><div className="formActions"><button type="button" onClick={() => void copy()}>Copiar como texto</button><button type="button" className="primary" onClick={() => void shareImage()}>Compartir tarjeta como imagen</button></div><p className="soft">La imagen se comparte desde las opciones disponibles en el dispositivo; si no están disponibles, se descargará como PNG.</p></Modal>;
}

function TransactionForm({ data, act, close }: { data: AppData; act: ActionFn; close: () => void }) {
  const accounts = data.finance.accounts.filter((x) => !x.archived);
  const [f, setF] = useState({ type: "expense", accountId: accounts[0]?.id || "", destinationAccountId: "", amount: "", occurredOn: localToday(), categoryId: "", taskId: "", projectId: "", description: "" });
  const change = (field: keyof typeof f, next: string) => setF((current) => ({ ...current, [field]: next }));
  const categories = data.finance.categories.filter((x) => x.kind === (f.type === "income" ? "income" : "expense"));
  const selectedTask = data.tasks.find((x) => x.id === f.taskId);
  return <Modal title="Nuevo movimiento" onClose={close} wide><form className="form" onSubmit={async (e) => { e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget).entries()); await act("finance.transaction.create", { ...fields, type:f.type, amountMinor: minor(String(fields.amount || "0")), status: "confirmed" }); close(); }}><div className="typeChooser">{["expense", "income", "transfer", "adjustment"].map((x) => <button type="button" className={f.type === x ? "active" : ""} onClick={() => setF((current)=>({ ...current, type: x, categoryId: "", destinationAccountId: "" }))} key={x}>{names[x]}</button>)}</div><div className="formgrid"><label>Cuenta de origen*<select name="accountId" required value={f.accountId} onChange={(e) => change("accountId", e.target.value)}>{accounts.map((x) => <option value={x.id} key={x.id}>{x.name} · {money(x.balanceMinor)}</option>)}</select></label>{f.type === "transfer" ? <label>Cuenta destino*<select name="destinationAccountId" required value={f.destinationAccountId} onChange={(e) => change("destinationAccountId", e.target.value)}><option value="">Selecciona…</option>{accounts.filter((x) => x.id !== f.accountId).map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label> : <label>Categoría<select name="categoryId" value={f.categoryId} onChange={(e) => change("categoryId", e.target.value)}><option value="">Sin categoría</option>{categories.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label>}</div><div className="formgrid"><label>Importe RD$*<input name="amount" required type="number" min="0.01" step="0.01" value={f.amount} onChange={(e) => change("amount", e.target.value)} /></label><label>Fecha*<input name="occurredOn" required type="date" value={f.occurredOn} onInput={(e)=>change("occurredOn",(e.target as HTMLInputElement).value)} onChange={(e) => change("occurredOn", e.target.value)} /></label></div><label>Concepto<input name="description" required={f.type !== "transfer"} value={f.description} onChange={(e) => change("description", e.target.value)} placeholder={f.type === "expense" ? "¿En qué se gastó?" : "Descripción del movimiento"} /></label>{f.type === "expense" && <><div className="formgrid"><label>Vincular a tarea<select name="taskId" value={f.taskId} onChange={(e) => { const id=e.target.value; setF((current)=>({ ...current, taskId:id, projectId:id ? data.tasks.find((t) => t.id === id)?.projectId || current.projectId : current.projectId })); }}><option value="">Sin tarea</option>{data.tasks.filter((x) => !x.archived).map((x) => <option value={x.id} key={x.id}>{x.title}</option>)}</select></label><label>Vincular a proyecto<select name="projectId" value={f.projectId} onChange={(e) => change("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>{selectedTask && <div className="infoBox"><b>{selectedTask.title}</b><span>Estimado: {legacyMoney(selectedTask.estimate)} · Gastado confirmado: {money(data.finance.taskSpend[selectedTask.id] || 0)}</span><small>Este movimiento actualizará el gasto real de la tarea; no crea una segunda cifra.</small></div>}</>} {f.occurredOn > localToday() && <div className="warningBox"><b>Movimiento futuro</b><span>Se guardará para la proyección, pero no aumentará ni reducirá el saldo disponible de hoy.</span></div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Registrar movimiento</button></div></form></Modal>;
}

/*
function TransferTransactionForm({ data, act, close }: { data: AppData; act: ActionFn; close: () => void }) {
  const accounts = data.finance.accounts.filter((x) => !x.archived);
  const [f, setF] = useState({ type: "expense", accountId: accounts[0]?.id || "", destinationAccountId: "", transferMode: "same_bank", amount: "", occurredOn: localToday(), categoryId: "", taskId: "", projectId: "", description: "" });
  const change = (field: keyof typeof f, next: string) => setF((current) => ({ ...current, [field]: next }));
  const categories = data.finance.categories.filter((x) => x.kind === (f.type === "income" ? "income" : "expense"));
  const selectedTask = data.tasks.find((x) => x.id === f.taskId);
  const source = accounts.find((x) => x.id === f.accountId);
  const destination = accounts.find((x) => x.id === f.destinationAccountId);
  const sameBank = !!source?.bankName && !!destination?.bankName && source.bankName.trim().localeCompare(destination.bankName.trim(), "es", { sensitivity: "base" }) === 0;
  const transferFee = f.type === "transfer" && source && destination ? transferFeeFor(sameBank ? "same_bank" : f.transferMode, source.bankName, destination.bankName, data.finance.settings) : 0;
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fields = Object.fromEntries(new FormData(e.currentTarget).entries()); await act("finance.transaction.create", { ...fields, type: f.type, transferMode: f.type === "transfer" ? (sameBank ? "same_bank" : f.transferMode) : null, amountMinor: minor(String(fields.amount || "0")), status: "confirmed" }); close(); };
  return <Modal title="Nuevo movimiento" onClose={close} wide><form className="form" onSubmit={submit}><div className="typeChooser">{["expense", "income", "transfer", "adjustment"].map((x) => <button type="button" className={f.type === x ? "active" : ""} onClick={() => setF((current) => ({ ...current, type: x, categoryId: "", destinationAccountId: "", transferMode: "same_bank" }))} key={x}>{names[x]}</button>)}</div><div className="formgrid"><label>Cuenta de origen*<select name="accountId" required value={f.accountId} onChange={(e) => change("accountId", e.target.value)}>{accounts.map((x) => <option value={x.id} key={x.id}>{x.name}{x.bankName ? ` · ${x.bankName}` : ""} · {money(x.balanceMinor)}</option>)}</select></label>{f.type === "transfer" ? <label>Cuenta destino*<select name="destinationAccountId" required value={f.destinationAccountId} onChange={(e) => change("destinationAccountId", e.target.value)}><option value="">Selecciona…</option>{accounts.filter((x) => x.id !== f.accountId).map((x) => <option value={x.id} key={x.id}>{x.name}{x.bankName ? ` · ${x.bankName}` : ""}</option>)}</select></label> : <label>Categoría<select name="categoryId" value={f.categoryId} onChange={(e) => change("categoryId", e.target.value)}><option value="">Sin categoría</option>{categories.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label>}</div>{f.type === "transfer" && <><div className="formgrid"><label>Modalidad<select name="transferMode" value={sameBank ? "same_bank" : f.transferMode} onChange={(e) => change("transferMode", e.target.value)}>{sameBank ? <option value="same_bank">Mismo banco</option> : <><option value="ach">ACH (normal)</option><option value="lbtr">LBTR / inmediata</option></>}</select></label><div className="transferPreview"><span>Comisión automática</span><b>{money(transferFee)}</b><small>{sameBank ? "Tarifa configurada para cuentas del mismo banco." : "Tarifa según el banco destino y la modalidad."}</small></div></div>{(!source?.bankName || !destination?.bankName) && <div className="warningBox"><b>Falta configurar el banco</b><span>Completa el banco de origen y destino en Cuentas para que la aplicación pueda determinar la tarifa automáticamente.</span></div>}{transferFee > 0 && <div className="infoBox"><b>Total que saldrá de la cuenta de origen: {money(minor(f.amount) + transferFee)}</b><span>La cuenta destino recibirá {money(minor(f.amount))}. La comisión se registra como gasto bancario y no se suma al importe recibido.</span></div>}</>}{f.type !== "transfer" && <div className="formgrid"><label>Importe RD$*<input name="amount" required type="number" min="0.01" step="0.01" value={f.amount} onChange={(e) => change("amount", e.target.value)} /></label><label>Fecha*<input name="occurredOn" required type="date" value={f.occurredOn} onInput={(e) => change("occurredOn", (e.target as HTMLInputElement).value)} onChange={(e) => change("occurredOn", e.target.value)} /></label></div>}{f.type === "transfer" && <div className="formgrid"><label>Importe enviado RD$*<input name="amount" required type="number" min="0.01" step="0.01" value={f.amount} onChange={(e) => change("amount", e.target.value)} /></label><label>Fecha*<input name="occurredOn" required type="date" value={f.occurredOn} onInput={(e) => change("occurredOn", (e.target as HTMLInputElement).value)} onChange={(e) => change("occurredOn", e.target.value)} /></label></div>}<label>Concepto<input name="description" required={f.type !== "transfer"} value={f.description} onChange={(e) => change("description", e.target.value)} placeholder={f.type === "transfer" ? "Persona o motivo de la transferencia" : f.type === "expense" ? "¿En qué se gastó?" : "Descripción del movimiento"} /></label>{f.type === "expense" && <><div className="formgrid"><label>Vincular a tarea<select name="taskId" value={f.taskId} onChange={(e) => { const id = e.target.value; setF((current) => ({ ...current, taskId: id, projectId: id ? data.tasks.find((t) => t.id === id)?.projectId || current.projectId : current.projectId })); }}><option value="">Sin tarea</option>{data.tasks.filter((x) => !x.archived).map((x) => <option value={x.id} key={x.id}>{x.title}</option>)}</select></label><label>Vincular a proyecto<select name="projectId" value={f.projectId} onChange={(e) => change("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>{selectedTask && <div className="infoBox"><b>{selectedTask.title}</b><span>Estimado: {legacyMoney(selectedTask.estimate)} · Gastado confirmado: {money(data.finance.taskSpend[selectedTask.id] || 0)}</span><small>Este movimiento actualizará el gasto real de la tarea; no crea una segunda cifra.</small></div></>} {f.occurredOn > localToday() && <div className="warningBox"><b>Movimiento futuro</b><span>Se guardará para la proyección, pero no aumentará ni reducirá el saldo disponible de hoy.</span></div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Registrar movimiento</button></div></form></Modal>;
}
*/

function BudgetForm({ categories, initialMonth, budget, spaceId, act, close }: { categories: FinanceCategory[]; initialMonth: string; budget?: FinanceBudget; spaceId: string | null; act: ActionFn; close: () => void }) {
  const editing = !!budget;
  const [f, setF] = useState({ categoryId: budget?.categoryId || categories[0]?.id || "", assigned: budget ? String(budget.manualAssignedMinor / 100) : "", month: budget?.month || initialMonth });
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); await act(editing ? "finance.budget.update" : "finance.budget.set", { id: budget?.id, categoryId: f.categoryId, month: f.month, assignedMinor: minor(f.assigned), spaceId: budget?.spaceId ?? spaceId }); close(); };
  return <Modal title={editing ? "Editar asignación presupuestaria" : "Asignar presupuesto adicional"} onClose={close}><form className="form" onSubmit={submit}><label>Mes<input type="month" required value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></label><label>Categoría<select required value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{categories.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Tope total deseado RD$<input required type="number" min="0" step="0.01" value={f.assigned} onChange={(e) => setF({ ...f, assigned: e.target.value })} /></label><div className="infoBox"><b>No se suma dos veces</b><span>Si esta categoría ya contiene obligaciones, el sistema conservará el mayor valor entre este tope y la provisión automática. Eliminar esta asignación no elimina la obligación.</span></div><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">{editing ? "Guardar cambios" : "Guardar asignación"}</button></div></form></Modal>;
}

function CategoryManager({ categories, data, act, close, newCategory, editCategory }: { categories: FinanceCategory[]; data: AppData; act: ActionFn; close: () => void; newCategory: () => void; editCategory: (category: FinanceCategory) => void }) {
  const usage = (id: string) => {
    const transactions = data.finance.transactions.filter((x) => x.categoryId === id).length;
    const budgets = data.finance.budgets.filter((x) => x.categoryId === id && !x.id.startsWith("automatic-")).length;
    const obligations = data.finance.obligations.filter((x) => x.categoryId === id).length;
    const goals = data.finance.goals.filter((x) => x.categoryId === id).length;
    return { transactions, budgets, obligations, goals, total: transactions + budgets + obligations + goals };
  };
  const renderGroup = (kind: "expense" | "income", label: string) => {
    const rows = categories.filter((x) => x.kind === kind);
    return <section className="categoryManagerGroup" key={kind}><h3>{label}</h3>{rows.length ? rows.map((category) => { const counts = usage(category.id); const protectedCategory = category.name === "Comisiones bancarias" && category.kind === "expense"; return <div className="categoryManagerRow" key={category.id}><i style={{ background: category.color }} /><div><b>{category.name}</b><small>{counts.total ? `${counts.total} vínculo${counts.total === 1 ? "" : "s"} · ` : "Sin vínculos · "}{counts.transactions} movimiento{counts.transactions === 1 ? "" : "s"}, {counts.budgets} presupuesto{counts.budgets === 1 ? "" : "s"}</small></div><div className="categoryManagerActions"><button onClick={() => editCategory(category)}>Editar</button><button className="textDanger" disabled={protectedCategory || counts.total > 0} title={protectedCategory ? "Categoría necesaria para las comisiones automáticas" : counts.total > 0 ? "Reasigna primero sus vínculos" : "Eliminar categoría"} onClick={async () => { if (!window.confirm(`¿Eliminar la categoría “${category.name}”?`)) return; try { await act("finance.category.delete", { id: category.id }); } catch { /* El banner global muestra el motivo. */ } }}>Eliminar</button></div></div>; }) : <p className="soft">No hay categorías de este tipo.</p>}</section>;
  };
  return <Modal title="Gestionar categorías" onClose={close} wide><p className="soft">Editar conserva los movimientos, obligaciones y presupuestos vinculados. Las categorías con datos en uso no se pueden eliminar para evitar registros huérfanos.</p>{renderGroup("expense", "Gastos")}{renderGroup("income", "Ingresos")}<div className="formActions"><button onClick={newCategory}>＋ Nueva categoría</button><button className="primary" onClick={close}>Listo</button></div></Modal>;
}

function CategoryForm({ category, act, close }: { category?: FinanceCategory; act: ActionFn; close: () => void }) {
  const [name, setName] = useState(category?.name || ""), [kind, setKind] = useState(category?.kind || "expense"), [color, setColor] = useState(category?.color || "#2463eb");
  const editing = !!category;
  return <Modal title={editing ? "Editar categoría" : "Nueva categoría"} onClose={close}><form className="form" onSubmit={async (e) => { e.preventDefault(); await act(editing ? "finance.category.update" : "finance.category.create", { id: category?.id, name, kind, color }); close(); }}><label>Nombre*<input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label><label>Tipo<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="expense">Gasto</option><option value="income">Ingreso</option></select></label>{editing && <p className="soft">Si la categoría ya tiene movimientos, presupuestos, obligaciones o metas, no podrás cambiar su tipo; el nombre y el color sí se pueden actualizar.</p>}<label>Color<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">{editing ? "Guardar cambios" : "Crear categoría"}</button></div></form></Modal>;
}

function Obligations({ data, act, onNew, onEdit, renderReminder, notificationTarget }: { data: AppData; act: ActionFn; onNew: () => void; onEdit: (value: FinanceObligation) => void; renderReminder: NotificationButtonRenderer; notificationTarget?: NotificationTarget | null }) {
  const [kindFilter, setKindFilter] = useState<"all" | "income" | "expense">("all");
  const [dateFilter, setDateFilter] = useState<"all" | "month" | "range">("all");
  const [selectedMonth, setSelectedMonth] = useState(localToday().slice(0, 7));
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showSettled, setShowSettled] = useState(false);
  const [stopTarget, setStopTarget] = useState<FinanceObligation | null>(null);
  /* eslint-disable react-hooks/set-state-in-effect -- Enfoca la ocurrencia financiera autorizada que el usuario abrió desde el centro. */
  useEffect(() => {
    if (notificationTarget?.module !== "obligations") return;
    const occurrence = notificationTarget.entityType === "obligation_occurrence"
      ? data.finance.occurrences.find(item => item.id === notificationTarget.entityId)
      : data.finance.occurrences.find(item => item.obligationId === notificationTarget.entityId && item.status !== "paid" && item.status !== "cancelled");
    if (occurrence) {
      setDateFilter("month"); setSelectedMonth(occurrence.dueDate.slice(0, 7));
      window.setTimeout(() => document.getElementById(`obligation-notification-${occurrence.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
    }
  }, [notificationTarget, data.finance.occurrences]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const visibleOccurrences = data.finance.occurrences.filter((occurrence) => {
    const obligation = data.finance.obligations.find((item) => item.id === occurrence.obligationId);
    if (!obligation || (kindFilter !== "all" && obligation.kind !== kindFilter)) return false;
    if (!showSettled && (occurrence.status === "paid" || occurrence.status === "cancelled")) return false;
    if (dateFilter === "month" && !occurrence.dueDate.startsWith(selectedMonth)) return false;
    if (dateFilter === "range" && ((fromDate && occurrence.dueDate < fromDate) || (toDate && occurrence.dueDate > toDate))) return false;
    return true;
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  const currentMonth = localToday().slice(0, 7);
  return <section className="panel"><div className="panelHead"><div><h2>Obligaciones y recurrencias</h2><p className="soft">Los gastos recurrentes crean provisión presupuestaria y los ingresos recurrentes aparecen como ingresos previstos del mes.</p></div><div className="buttonRow">{renderReminder("obligations", undefined, "module")}<button className="primary" onClick={onNew}>＋ Obligación</button></div></div>
    <div className="obligationFilters"><div className="obligationTabs" role="tablist" aria-label="Filtrar obligaciones por tipo">{([["all", "Todos"], ["income", "Ingresos"], ["expense", "Pagos"]] as const).map(([value, label]) => <button key={value} role="tab" aria-selected={kindFilter === value} className={kindFilter === value ? "active" : ""} onClick={() => setKindFilter(value)}>{label}</button>)}</div>
      <div className="obligationFilterControls"><label>Vencimiento<select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as typeof dateFilter)}><option value="all">Cualquier fecha</option><option value="month">Un mes</option><option value="range">Rango de fechas</option></select></label>{dateFilter === "month" && <label>Mes<input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} /></label>}{dateFilter === "range" && <><label>Desde<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label><label>Hasta<input type="date" min={fromDate || undefined} value={toDate} onChange={(event) => setToDate(event.target.value)} /></label></>}<label className="settledToggle"><input type="checkbox" checked={showSettled} onChange={(event) => setShowSettled(event.target.checked)} />Mostrar saldados y detenidos</label></div>
    </div>
    {visibleOccurrences.length ? visibleOccurrences.map((x) => {
      const obligation = data.finance.obligations.find((item) => item.id === x.obligationId);
      const category = data.finance.categories.find((item) => item.id === obligation?.categoryId);
      const frequency = obligation?.frequency === "once" ? "única" : obligation?.frequency === "weekly" ? "semanal" : obligation?.frequency === "yearly" ? "anual" : "mensual";
      const cancelled = x.status === "cancelled";
      const status = x.status === "paid" ? "Saldada" : cancelled ? `Detenida desde ${x.dueDate.slice(0, 7)}` : x.status === "partial" ? "Parcial" : "Pendiente";
      const canStop = !!obligation?.active && !obligation.stoppedFromMonth && x.status !== "paid" && !cancelled;
      return <div className="obligationRow" id={`obligation-notification-${x.id}`} key={x.id}>
        <div className={`obligationIcon ${obligation?.kind}`}>{obligation?.kind === "income" ? "↗" : "↘"}</div>
        <span><b>{obligation?.title || "Obligación"}</b>{obligation?.kind === "income" && <small className={`incomeReliabilityBadge ${obligation.incomeReliable == null ? "unclassified" : obligation.incomeReliable ? "reliable" : "uncertain"}`}>{obligation.incomeReliable == null ? "Ingreso por clasificar" : obligation.incomeReliable ? "Ingreso confiable" : "Ingreso incierto"}</small>}<small>{dateLabel(x.dueDate)} · {frequency}{category ? ` · ${category.name}` : ""}</small>
          {obligation?.stoppedFromMonth && <small>Detención programada desde {obligation.stoppedFromMonth}</small>}
          {obligation?.kind === "expense" && <small>Incluida automáticamente en el presupuesto de {new Date(`${x.dueDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString("es-DO", { month: "long", year: "numeric" })}</small>}
          {obligation?.kind === "expense" && <small>{obligation.expensePaymentMode === "variable" ? "Gasto variable" : "Gasto fijo"}</small>}
          {obligation?.kind === "income" && <small>{obligation.incomePaymentMode === "variable" ? "Ingreso variable" : "Ingreso fijo"} · Incluida como ingreso previsto del mes</small>}
        </span>
        <strong>{money(x.status === "paid" || cancelled ? 0 : x.expectedMinor - x.paidMinor)}<small>{status}</small></strong>
        <div className="obligationActions">
          {obligation && renderReminder("obligations", { entityType: "obligation", entityId: obligation.id })}
          {obligation && renderReminder("obligations", { entityType: "obligation_occurrence", entityId: x.id, occurrenceKey: x.dueDate })}
          {!cancelled && <button onClick={() => obligation && onEdit(obligation)}>Editar</button>}
          {x.status !== "paid" && !cancelled && <PayOccurrence data={data} occurrence={x} obligation={obligation} accounts={data.finance.accounts.filter((account) => !account.archived)} act={act} />}
          {canStop && <button className="textDanger" onClick={() => setStopTarget(obligation!)}>Detener</button>}
        </div>
      </div>;
    }) : <Empty>No hay obligaciones que coincidan con estos filtros.</Empty>}
    {stopTarget && <StopObligationModal obligation={stopTarget} currentMonth={currentMonth} act={act} close={() => setStopTarget(null)} />}
  </section>;
}

function StopObligationModal({ obligation, currentMonth, act, close }: { obligation: FinanceObligation; currentMonth: string; act: ActionFn; close: () => void }) {
  const [effectiveMonth, setEffectiveMonth] = useState(currentMonth);
  const next = new Date(`${currentMonth}-01T12:00:00`);
  next.setMonth(next.getMonth() + 1);
  const nextMonth = `${next.getFullYear()}-${pad(next.getMonth() + 1)}`;
  const labelMonth = (value: string) => new Date(`${value}-01T12:00:00`).toLocaleDateString("es-DO", { month: "long", year: "numeric" });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await act("finance.obligation.stop", { id: obligation.id, effectiveMonth });
    close();
  };
  return <Modal title={`Detener · ${obligation.title}`} onClose={close}>
    <form className="form" onSubmit={submit}>
      <p className="soft">La obligación y sus movimientos anteriores se conservarán. Elige desde cuándo debe dejar de generar compromisos.</p>
      <label className="checkLabel"><input type="radio" name="stop-effective" checked={effectiveMonth === currentMonth} onChange={() => setEffectiveMonth(currentMonth)} />Desde {labelMonth(currentMonth)}<small>Se cancela el saldo pendiente de sus vencimientos de este mes y deja de contarse desde ahora.</small></label>
      <label className="checkLabel"><input type="radio" name="stop-effective" checked={effectiveMonth === nextMonth} onChange={() => setEffectiveMonth(nextMonth)} />Desde {labelMonth(nextMonth)}<small>Se conserva el vencimiento de este mes; no se generarán compromisos desde el próximo mes.</small></label>
      <div className="infoBox"><b>Historial preservado</b><span>Los cobros o pagos ya registrados no se borran ni se anulan.</span></div>
      <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Confirmar detención</button></div>
    </form>
  </Modal>;
}

function PayOccurrence({ data, occurrence, obligation, accounts, act }: { data: AppData; occurrence: FinanceOccurrence; obligation?: FinanceObligation; accounts: FinanceAccount[]; act: ActionFn }) {
  const [open, setOpen] = useState(false);
  if (!obligation) return null;
  return <>{!open ? <button onClick={() => setOpen(true)}>{obligation.kind === "income" ? "Registrar cobro" : "Registrar pago"}</button> : <ObligationPaymentModal data={data} occurrence={occurrence} obligation={obligation} accounts={accounts} act={act} close={() => setOpen(false)} />}</>;
}

function ObligationPaymentModal({ data, occurrence, obligation, accounts, act, close }: { data: AppData; occurrence: FinanceOccurrence; obligation: FinanceObligation; accounts: FinanceAccount[]; act: ActionFn; close: () => void }) {
  const remainingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor);
  const expense = obligation.kind === "expense";
  const variableIncome = !expense && obligation.incomePaymentMode === "variable";
  const variableExpense = expense && obligation.expensePaymentMode === "variable";
  const variableMode = variableIncome || variableExpense;
  const categoryName = data.finance.categories.find((item) => item.id === obligation.categoryId)?.name || "Sin categoría";
  const [amount, setAmount] = useState(String(remainingMinor / 100));
  const [keepShortfall, setKeepShortfall] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const retainShortfallOption = variableMode && minor(amount) + occurrence.paidMinor < occurrence.expectedMinor;
  const [accountId, setAccountId] = useState(obligation.accountId || accounts[0]?.id || "");
  const [occurredOn, setOccurredOn] = useState(localToday());
  const [description, setDescription] = useState(obligation.concept || obligation.title);
  const [conceptId, setConceptId] = useState(obligation.conceptId || "");
  const [detail, setDetail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("standard");
  const [counterpartyBank, setCounterpartyBank] = useState("");
  const [transferMode, setTransferMode] = useState("ach");
  const [taskId, setTaskId] = useState("");
  const [projectId, setProjectId] = useState("");
  const source = accounts.find((account) => account.id === accountId);
  const targetBank = expense && paymentMethod === "transfer" ? counterpartyBank : "";
  const sameBank = !!source?.bankName && !!targetBank && normalizeBankName(source.bankName) === normalizeBankName(targetBank);
  const effectiveTransferMode = sameBank ? "same_bank" : transferMode === "lbtr" ? "lbtr" : "ach";
  const targetBankId = data.finance.banks.find((bank) => normalizeBankName(bank.displayName) === normalizeBankName(targetBank))?.id || null;
  const fee = expense && paymentMethod === "transfer" && source && targetBank ? transferFeeFor(effectiveTransferMode, source.bankName, targetBank, minor(amount), data.finance.settings, source.bankId, targetBankId) : 0;
  const bankNames = [...new Set([...accounts.map((account) => account.bankName), ...Object.keys(data.finance.settings.transferBankFees || {})].filter(Boolean))].sort();
  const expenseConcepts = data.finance.concepts.filter((concept) => concept.id === obligation.conceptId || concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === obligation.categoryId && relation.conceptId === concept.id));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError("");
    try {
      await act("finance.obligation.pay", { occurrenceId: occurrence.id, accountId, amountMinor: minor(amount), occurredOn, description, ...(expense && data.finance.settings.schemaV18Ready === true ? { conceptId, detail } : {}), paymentMethod: expense ? paymentMethod : "standard", counterpartyBank: expense ? counterpartyBank : "", transferMode: expense && paymentMethod === "transfer" ? effectiveTransferMode : null, taskId: expense ? taskId : "", projectId: expense ? projectId : "", keepShortfall }, { errorDisplay: "inline" });
      close();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "No se pudo registrar el pago");
    }
  };
      return <Modal title={expense ? "Registrar pago" : "Registrar cobro"} onClose={close} wide><form className="form" onSubmit={submit}><div className="infoBox"><b>{obligation.title}</b><span>{expense ? "Gasto" : "Ingreso"} · Vencimiento {dateLabel(occurrence.dueDate)} · Pendiente {money(remainingMinor)}</span><small>{expense ? variableExpense ? `Categoría: ${categoryName}. Gasto variable: si pagas menos que el estimado, puedes decidir si conservas el faltante.` : `Categoría: ${categoryName}. Gasto fijo: si pagas menos, la diferencia queda pendiente; si pagas más, se registra el importe real.` : variableIncome ? "Ingreso variable: por defecto, este cobro completa la ocurrencia aunque sea menor que el estimado." : "Ingreso fijo: si cobras menos que el estimado, la diferencia seguirá pendiente."}</small></div><div className="formgrid"><label>Cuenta de origen*<select required value={accountId} onChange={(event) => setAccountId(event.target.value)}>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name}{account.bankName ? ` · ${account.bankName}` : ""} · {money(account.balanceMinor)}</option>)}</select></label><label>Importe RD$*<input required type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label></div>{retainShortfallOption && <label className="checkLabel"><input type="checkbox" checked={keepShortfall} onChange={(event) => setKeepShortfall(event.target.checked)} />Mantener la diferencia como pendiente para este vencimiento</label>}<label>Fecha del {expense ? "pago" : "cobro"}*<input required type="date" max={localToday()} value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} /></label>{expense && <><div className="formgrid"><label>Método de pago<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="standard">Efectivo, tarjeta u otro</option><option value="transfer">Transferencia bancaria</option></select></label>{paymentMethod === "transfer" && <label>Banco destino*<input required list="obligation-payment-bank-list" value={counterpartyBank} onChange={(event) => setCounterpartyBank(event.target.value)} placeholder="Banco del destinatario" /><datalist id="obligation-payment-bank-list">{bankNames.map((bank) => <option value={bank} key={bank} />)}</datalist></label>}</div>{paymentMethod === "transfer" && <div className="formgrid"><label>Modalidad<select value={effectiveTransferMode} disabled={sameBank} onChange={(event) => setTransferMode(event.target.value)}>{sameBank ? <option value="same_bank">Mismo banco</option> : <><option value="ach">ACH (normal)</option><option value="lbtr">LBTR / inmediata</option></>}</select></label><div className="transferPreview"><span>Comisión automática</span><b>{money(fee)}</b><small>{sameBank ? "Tarifa configurada para cuentas del mismo banco." : "Tarifa según el banco destino y la modalidad."}</small></div></div>}{paymentMethod === "transfer" && fee > 0 && <div className="infoBox"><b>Total que saldrá de la cuenta: {money(minor(amount) + fee)}</b><span>La comisión se registrará como gasto bancario separado.</span></div>}</>}{expense ? data.finance.settings.schemaV18Ready === true ? <>{obligation.conceptId ? <div className="infoBox"><b>Concepto presupuestario fijado por la obligación</b><span>{expenseConcepts.find((item) => item.id === obligation.conceptId)?.concept || "Concepto vinculado"}. El pago conservará este vínculo.</span></div> : <label>Concepto presupuestario*<select required value={conceptId} onChange={(event) => setConceptId(event.target.value)}><option value="">Selecciona un concepto…</option>{expenseConcepts.map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select></label>}{!obligation.conceptId && !expenseConcepts.length && <div className="warningBox"><b>Sin conceptos habilitados</b><span>Relaciona un concepto activo con {categoryName} desde Finanzas → Presupuesto → Gestionar conceptos.</span></div>}<label>Detalle<textarea maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Detalle opcional del gasto" /></label></> : <><ConceptInput concepts={data.finance.concepts.filter((item) => item.active)} name="description" value={description} onChange={(event) => setDescription(event.target.value)} required placeholder="Concepto o descripción del pago" /><div className="infoBox"><b>Compatibilidad temporal v17</b><span>El pago se guarda con el formato existente y queda disponible para revisión individual tras instalar v18.</span></div></> : <ConceptInput concepts={data.finance.concepts.filter((item) => item.active)} name="description" value={description} onChange={(event) => setDescription(event.target.value)} required placeholder="Descripción del ingreso" />}{expense && <div className="formgrid"><label>Vincular a tarea<select value={taskId} onChange={(event) => setTaskId(event.target.value)}><option value="">Sin tarea</option>{data.tasks.filter((item) => !item.archived).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>Vincular a proyecto<select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">Sin proyecto</option>{data.projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>}{submitError && <div className="transferFormError" role="alert" aria-live="polite"><b>No se pudo registrar el pago</b><span>{submitError}</span></div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={expense && data.finance.settings.schemaV18Ready === true && (!expenseConcepts.length || !conceptId)}>{expense ? "Registrar pago" : "Registrar cobro"}</button></div></form></Modal>;
}

function ObligationForm({ data, obligation, act, close }: { data: AppData; obligation?: FinanceObligation; act: ActionFn; close: () => void }) {
  const accounts = data.finance.accounts.filter((x) => !x.archived);
  const expenseCategories = data.finance.categories.filter((x) => x.kind === "expense");
  type ObligationFormValues = { title: string; concept: string; conceptId: string; budgetCoverageScope: "general" | "additional" | ""; kind: string; incomePaymentMode: "fixed" | "variable"; expensePaymentMode: "fixed" | "variable"; incomeReliability: "unclassified" | "reliable" | "uncertain"; amount: string; reserved: string; accountId: string; categoryId: string; spaceId: string; frequency: string; nextDueDate: string };
  const defaultSpaceId = data.finance.selectedSpaceId || data.finance.defaultSpaceId || "";
  const blank = (): ObligationFormValues => ({ title: "", concept: "", conceptId: "", budgetCoverageScope: "", kind: "expense", incomePaymentMode: "fixed", expensePaymentMode: "fixed", incomeReliability: "unclassified", amount: "", reserved: "", accountId: "", categoryId: expenseCategories[0]?.id || "", spaceId: defaultSpaceId, frequency: "monthly", nextDueDate: localToday() });
  const fromObligation = (value: FinanceObligation): ObligationFormValues => ({ title: value.title, concept: value.concept, conceptId: value.conceptId || "", budgetCoverageScope: value.budgetCoverageScope || "", kind: value.kind, incomePaymentMode: value.incomePaymentMode, expensePaymentMode: value.expensePaymentMode, incomeReliability: value.incomeReliable == null ? "unclassified" : value.incomeReliable ? "reliable" : "uncertain", amount: String(value.expectedAmountMinor / 100), reserved: String(value.reservedMinor / 100), accountId: value.accountId || "", categoryId: value.categoryId || "", spaceId: value.spaceId || value.effectiveSpaceId || defaultSpaceId, frequency: value.frequency, nextDueDate: value.nextDueDate });
  const [f, setF] = useState<ObligationFormValues>(() => obligation ? fromObligation(obligation) : blank());
  const [targetObligation, setTargetObligation] = useState<FinanceObligation | undefined>(obligation);
  const [mode, setMode] = useState<"choose" | "create" | "reactivate" | "edit">(obligation ? "edit" : "choose");
  const stopped = data.finance.obligations.filter((item) => !item.active && !!item.stoppedFromMonth).sort((a, b) => b.stoppedFromMonth!.localeCompare(a.stoppedFromMonth!));
  const cats = data.finance.categories.filter((x) => x.kind === f.kind);
  const obligationConcepts = data.finance.concepts.filter((item) => item.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === f.categoryId && relation.conceptId === item.id));
  const editing = mode === "edit";
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const { incomeReliability, ...fields } = f; const payload = { id: targetObligation?.id, ...fields, conceptId: f.kind === "expense" && data.finance.settings.obligationConceptSchemaReady === true ? f.conceptId || null : null, budgetCoverageScope: f.kind === "expense" && data.finance.settings.obligationConceptSchemaReady === true ? f.budgetCoverageScope || null : null, incomeReliable: f.kind === "income" ? incomeReliability === "unclassified" ? null : incomeReliability === "reliable" : null, expectedAmountMinor: minor(f.amount), reservedMinor: f.kind === "expense" ? minor(f.reserved) : 0 }; await act(mode === "reactivate" ? "finance.obligation.reactivate" : editing ? "finance.obligation.update" : "finance.obligation.create", payload); close(); };
  const choose = (value?: FinanceObligation) => { setTargetObligation(value); setF(value ? fromObligation(value) : blank()); setMode(value ? "reactivate" : "create"); };
  return <Modal title={mode === "choose" ? "Nueva obligación" : mode === "reactivate" ? "Reactivar y revisar obligación" : editing ? "Editar obligación" : "Nueva obligación"} onClose={close} wide>
    {mode === "choose" ? <div className="form"><p className="soft">Puedes reactivar una obligación detenida; sus pagos y vencimientos anteriores se conservarán. Revisa y confirma los datos antes de reactivarla.</p>{stopped.length ? <div className="stoppedObligations">{stopped.map((item) => <article key={item.id}><div><b>{item.title}</b><small>{item.kind === "income" ? "Ingreso" : "Gasto"} · detenida desde {item.stoppedFromMonth} · {item.frequency === "once" ? "única" : item.frequency === "weekly" ? "semanal" : item.frequency === "yearly" ? "anual" : "mensual"}</small></div><button onClick={() => choose(item)}>Reactivar y revisar</button></article>)}</div> : <p className="soft">No hay obligaciones detenidas para reactivar.</p>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" onClick={() => choose()}>＋ Crear una obligación nueva</button></div></div> : <form className="form" onSubmit={submit}>{mode === "reactivate" && <div className="infoBox"><b>Revisión antes de reactivar</b><span>Confirma el importe, frecuencia, vencimiento, espacio, cuenta y categoría. El historial anterior permanece intacto.</span></div>}<label>Nombre*<input required autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label><ConceptInput concepts={data.finance.concepts} name="concept" value={f.concept} onChange={(e) => setF({ ...f, concept: e.target.value })} placeholder="Ej. Electricidad, salario, alquiler…" /><div className="formgrid"><label>Tipo<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, reserved: "", categoryId: e.target.value === "expense" ? expenseCategories[0]?.id || "" : "", budgetCoverageScope: "" })}><option value="expense">Pago u obligación</option><option value="income">Ingreso esperado</option></select></label><label>Frecuencia<select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}><option value="once">Una sola vez</option><option value="weekly">Semanal</option><option value="monthly">Mensual</option><option value="yearly">Anual</option></select></label></div>{f.kind === "income" && <><label>Tipo de cobro<select value={f.incomePaymentMode} onChange={(e) => setF({ ...f, incomePaymentMode: e.target.value as "fixed" | "variable" })}><option value="fixed">Fijo · conserva faltantes</option><option value="variable">Variable · cada cobro completa el vencimiento</option></select></label><label>Certeza del ingreso<select aria-describedby="income-reliability-help" value={f.incomeReliability} onChange={(e) => setF({ ...f, incomeReliability: e.target.value as ObligationFormValues["incomeReliability"] })}><option value="unclassified">Por clasificar</option><option value="reliable">Confiable</option><option value="uncertain">Incierto</option></select></label><div className="infoBox" id="income-reliability-help"><b>Clasificación heredada</b><span>Se aplica al vencimiento pendiente y, si es recurrente, a sus vencimientos futuros. Los cobros registrados no cambian; los ingresos existentes permanecen por clasificar hasta que elijas una opción.</span></div></>}{f.kind === "expense" && <label>Tipo de gasto<select value={f.expensePaymentMode} onChange={(e) => setF({ ...f, expensePaymentMode: e.target.value as "fixed" | "variable" })}><option value="fixed">Fijo · conserva faltantes</option><option value="variable">Variable · pregunta por el faltante</option></select></label>}<div className="formgrid"><label>Importe esperado RD$<input required type="number" min="0.01" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>{f.kind === "expense" && <label>Ya reservado RD$<input type="number" min="0" step="0.01" max={f.amount || undefined} value={f.reserved} onChange={(e) => setF({ ...f, reserved: e.target.value })} /></label>}</div><label>Vencimiento<input required type="date" value={f.nextDueDate} onChange={(e) => setF({ ...f, nextDueDate: e.target.value })} /></label>{data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={f.spaceId} onChange={(spaceId) => setF({ ...f, spaceId })} />}<div className="formgrid"><label>Cuenta prevista de pago o cobro*<select required={data.finance.spaceSchemaReady} value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">Selecciona una cuenta</option>{accounts.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Categoría{f.kind === "expense" ? "*" : ""}<select required={f.kind === "expense"} value={f.categoryId} onChange={(e) => { const categoryId = e.target.value; setF({ ...f, categoryId, conceptId: data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === categoryId && relation.conceptId === f.conceptId) ? f.conceptId : "" }); }}><option value="">{f.kind === "expense" ? "Selecciona…" : "Sin categoría"}</option>{cats.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>{f.kind === "expense" && data.finance.settings.obligationConceptSchemaReady === true && <><label>Concepto presupuestario<select value={f.conceptId} onChange={(e) => setF({ ...f, conceptId: e.target.value, budgetCoverageScope: e.target.value && f.budgetCoverageScope === "general" ? "" : f.budgetCoverageScope })}><option value="">Sin concepto específico</option>{obligationConcepts.map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select><small>Un concepto vincula esta obligación con asignaciones del mismo ID. El texto libre nunca crea esa relación.</small></label><label>Tratamiento presupuestario<select value={f.budgetCoverageScope} onChange={(e) => setF({ ...f, budgetCoverageScope: e.target.value as ObligationFormValues["budgetCoverageScope"] })}><option value="">{f.conceptId ? "Usar asignaciones elegibles del concepto" : "Por clasificar · se reserva aparte hasta revisar"}</option>{!f.conceptId && <option value="general">Usar fondo general de la categoría</option>}<option value="additional">Compromiso adicional · no consume asignaciones</option></select><small>La cobertura usa solo fondos libres del mismo espacio y categoría. Las porciones de tareas quedan protegidas. Un compromiso adicional se suma aunque comparta concepto.</small></label></>}{f.kind === "expense" ? <div className="infoBox"><b>Provisión automática</b><span>Esta obligación aparecerá en el presupuesto del mes de su vencimiento. No tendrás que crear una asignación duplicada.</span><small>{f.expensePaymentMode === "fixed" ? "Fijo: si el pago es menor, el faltante queda pendiente. Si es mayor, se registra el importe real y el excedente no pasa al próximo vencimiento." : "Variable: si el pago es menor, podrás elegir si conservar el faltante. Si es mayor, se registra el importe real y el excedente no pasa al próximo vencimiento."}</small></div> : <div className="infoBox"><b>Ingreso previsto automático</b><span>Fijo: las diferencias menores siguen pendientes. Variable: el cobro cierra el vencimiento y programa el siguiente estimado. Cuando registres un cobro variable menor, podrás conservar el faltante si lo necesitas.</span></div>}<div className="formActions"><button type="button" onClick={() => mode === "edit" ? close() : setMode(obligation ? "edit" : "choose")}>{mode === "edit" ? "Cancelar" : "Atrás"}</button><button className="primary">{mode === "reactivate" ? "Guardar y reactivar" : editing ? "Guardar cambios" : "Crear obligación"}</button></div></form>}
  </Modal>;
}

function Goals({ data, act, onNew }: { data: AppData; act: ActionFn; onNew: () => void }) {
  const [contribution, setContribution] = useState<string | null>(null), [amount, setAmount] = useState("");
  return <section className="panel"><div className="panelHead"><div><h2>Metas de ahorro</h2><p className="soft">Una reserva reduce el dinero sin comprometer, pero no crea un gasto hasta que exista una transacción.</p></div><button className="primary" onClick={onNew}>＋ Meta</button></div>{data.finance.goals.length ? <div className="goalGrid">{data.finance.goals.map((g) => { const pct = g.targetMinor ? g.reservedMinor / g.targetMinor * 100 : 0, linkedTask = data.tasks.find((t) => t.id === g.linkedTaskId); return <article className="goalCard" key={g.id}><div className="goalTop"><span className={`status ${g.status}`}>{g.status === "funded" ? "Financiada" : "Activa"}</span><small>{g.targetDate ? dateLabel(g.targetDate) : "Sin fecha objetivo"}</small></div><h3>{g.title}</h3>{linkedTask && <p>Vinculada a: {linkedTask.title}</p>}<strong>{money(g.reservedMinor)}<small>de {money(g.targetMinor)}</small></strong><MiniProgress value={pct} tone={pct >= 100 ? "green" : "purple"} /><div className="goalFooter"><span>{Math.round(pct)}% · faltan {money(Math.max(0, g.targetMinor - g.reservedMinor))}</span>{contribution === g.id ? <div className="payInline"><input autoFocus type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /><button className="primary" onClick={async () => { await act("finance.goal.contribute", { goalId: g.id, amountMinor: minor(amount), occurredOn: localToday(), note: "Aporte" }); setContribution(null); setAmount(""); }}>Aportar</button></div> : <button onClick={() => setContribution(g.id)}>Añadir reserva</button>}</div></article>; })}</div> : <Empty>Crea una meta para separar dinero destinado a una compra o proyecto.</Empty>}</section>;
}

function GoalForm({ data, act, close }: { data: AppData; act: ActionFn; close: () => void }) {
  const expenseCategories = data.finance.categories.filter((x) => x.kind === "expense");
  const [f, setF] = useState({ title: "", target: "", targetDate: "", priority: "media", accountId: "", categoryId: "", coveredByBudget: false, linkedTaskId: "", linkedProjectId: "" });
  return <Modal title="Nueva meta de ahorro" onClose={close}><form className="form" onSubmit={async (e) => { e.preventDefault(); await act("finance.goal.create", { ...f, targetMinor: minor(f.target) }); close(); }}><label>Nombre*<input required autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label><div className="formgrid"><label>Objetivo RD$*<input required type="number" min="0.01" step="0.01" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></label><label>Fecha objetivo<input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} /></label></div><label>Prioridad<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></label><div className="formgrid"><label>Vincular a tarea<select value={f.linkedTaskId} onChange={(e) => setF({ ...f, linkedTaskId: e.target.value })}><option value="">Sin tarea</option>{data.tasks.filter((x) => !x.archived).map((x) => <option value={x.id} key={x.id}>{x.title}</option>)}</select></label><label>Vincular a proyecto<select value={f.linkedProjectId} onChange={(e) => setF({ ...f, linkedProjectId: e.target.value })}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div><div className="formgrid"><label>Cuenta de referencia<select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}><option value="">Sin cuenta específica</option>{data.finance.accounts.filter((x) => !x.archived).map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Categoría presupuestaria<select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value, coveredByBudget: !!e.target.value && f.coveredByBudget })}><option value="">No vincular al presupuesto</option>{expenseCategories.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>{f.categoryId && <label className="checkLabel"><input type="checkbox" checked={f.coveredByBudget} onChange={(e) => setF({ ...f, coveredByBudget: e.target.checked })} />Descontar los aportes de la categoría presupuestaria del mes</label>}<div className="infoBox"><b>Sin doble conteo</b><span>La reserva reduce la disponibilidad. Si la vinculas al presupuesto, cada aporte también consumirá esa categoría y el total comprometido se mantendrá correcto.</span></div><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Crear meta</button></div></form></Modal>;
}

function Reports({ data, exportCsv, scenario, includeUncertain, setIncludeUncertain, onClassify }: { data: AppData; exportCsv: () => void; scenario: ProjectionScenario; includeUncertain: boolean; setIncludeUncertain: (value: boolean) => void; onClassify: () => void }) {
  const f = data.finance, sourceAccountIds = new Set(f.accounts.map(account => account.id));
  const confirmed = f.transactions.filter((x) => sourceAccountIds.has(x.accountId) && x.status === "confirmed" && x.occurredOn <= localToday());
  const fundPrincipalIds = new Set(f.fundFlowAccounting?.links.map(link => link.transactionId) || []);
  const categorySpend = (transaction: FinanceTransaction, categoryId: string) => {
    const principal = transaction.type !== "expense" || fundPrincipalIds.has(transaction.id) ? 0 : transaction.distributions?.length
      ? transaction.distributions.filter((line) => line.categoryId === categoryId).reduce((sum, line) => sum + line.amountMinor, 0)
      : transaction.categoryId === categoryId ? transaction.amountMinor : 0;
    const tax = transaction.type === "expense" && transaction.categoryId === categoryId ? transaction.rechargeTaxMinor || 0 : 0;
    const fee = (transaction.type === "expense" || transaction.type === "transfer") && transaction.feeMinor > 0
      && (transaction.feeCategoryId || (transaction.type === "transfer" ? transaction.categoryId : null)) === categoryId ? transaction.feeMinor : 0;
    return principal + tax + fee;
  };
  const unassigned = confirmed.reduce((sum, transaction) => sum + unassignedEconomicExpenseMinor(transaction, fundPrincipalIds), 0);
  const byCat = [...f.categories.filter((c) => c.kind === "expense").map((c) => ({ ...c, total: confirmed.reduce((sum, transaction) => sum + categorySpend(transaction, c.id), 0) })),
    ...(unassigned ? [{ id: "__unassigned__", name: "Sin categoría", kind: "expense", color: "#718096", total: unassigned }] : [])]
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total), max = Math.max(...byCat.map((x) => x.total), 1);
  const recharges = confirmed.filter((x) => x.type === "expense" && x.paymentMethod === "recharge");
  const rechargeTotals = recharges.reduce((totals, transaction) => ({
    principal: totals.principal + transaction.amountMinor,
    tax: totals.tax + (transaction.rechargeTaxMinor || 0),
    fee: totals.fee + transaction.feeMinor,
  }), { principal: 0, tax: 0, fee: 0 });
  const taskCosts = data.tasks.map((t) => ({ task: t, spent: f.taskSpend[t.id] || 0 })).filter((x) => x.spent).sort((a, b) => b.spent - a.spent);
  return <><ProjectionScenarioPanel scenario={scenario} includeUncertain={includeUncertain} onIncludeUncertainChange={setIncludeUncertain} onClassify={onClassify} />{recharges.length > 0 && <section className="panel" aria-label="Conciliación de recargas"><div className="panelHead"><div><h2>Recargas · conciliación</h2><p className="soft">Movimientos confirmados hasta hoy. El débito total ya está incluido en gastos y saldos; este desglose no lo vuelve a sumar.</p></div></div><div className="budgetDetailMetrics"><div><span>Importe principal</span><b>{money(rechargeTotals.principal)}</b></div><div><span>Impuesto o cargo de recarga</span><b>{money(rechargeTotals.tax)}</b></div><div><span>Comisión bancaria</span><b>{money(rechargeTotals.fee)}</b></div><div><span>Débito bancario total</span><b>{money(rechargeTotals.principal + rechargeTotals.tax + rechargeTotals.fee)}</b></div></div></section>}<div className="twocol"><section className="panel"><div className="panelHead"><h2>Gastos por categoría</h2><button onClick={exportCsv}>Descargar CSV</button></div>{byCat.length ? byCat.map((x) => <div className="reportBar" key={x.id}><span>{x.name}<b>{money(x.total)}</b></span><div><i style={{ width: `${x.total / max * 100}%`, background: x.color }} /></div></div>) : <Empty>No hay gastos confirmados.</Empty>}</section><section className="panel"><h2>Flujo proyectado</h2><p className="soft">Los ingresos futuros no se consideran disponibles hoy; sólo aparecen en esta proyección.</p>{scenario.cashflow.length ? <div className="projectionChart"><svg viewBox="0 0 500 160" role="img" aria-label="Proyección de saldo"><polyline fill="none" stroke="#2463eb" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" points={scenario.cashflow.map((x, i) => `${20 + i * (460 / Math.max(1, scenario.cashflow.length - 1))},${140 - ((x.balanceMinor - Math.min(...scenario.cashflow.map((z) => z.balanceMinor))) / Math.max(1, Math.max(...scenario.cashflow.map((z) => z.balanceMinor)) - Math.min(...scenario.cashflow.map((z) => z.balanceMinor)))) * 110}`).join(" ")} /></svg>{scenario.cashflow.map((x) => <div className="cashPoint" key={x.date}><span>{dateLabel(x.date)}</span><b className={x.changeMinor < 0 ? "negative" : "positive"}>{x.changeMinor > 0 ? "+" : ""}{money(x.changeMinor)}</b><strong>{money(x.balanceMinor)}</strong></div>)}</div> : <Empty>Sin movimientos futuros u obligaciones pendientes.</Empty>}</section></div><section className="panel"><div className="panelHead"><div><h2>Estimado frente a gasto real por tarea</h2><p className="soft">La comparación convierte el estimado histórico en centavos sólo para visualizar; nunca lo suma nuevamente como gasto.</p></div></div><div className="tableWrap"><table><thead><tr><th>Tarea</th><th>Estimado</th><th>Gasto confirmado</th><th>Diferencia</th></tr></thead><tbody>{taskCosts.map(({ task, spent }) => <tr key={task.id}><td>{task.title}</td><td>{legacyMoney(task.estimate)}</td><td>{money(spent)}</td><td className={task.estimate != null && spent > task.estimate * 100 ? "negative" : ""}>{task.estimate == null ? "Sin estimar" : money(task.estimate * 100 - spent)}</td></tr>)}</tbody></table></div></section></>;
}

export function ActivityModule({ data }: { data: AppData }) {
  const [tab, setTab] = useState<"tasks" | "finance">("tasks");
  const [query, setQuery] = useState("");
  const task = (id: string) => data.tasks.find((x) => x.id === id)?.title || "Tarea";
  const financeEntities = new Set(["transaction", "account", "category", "concept", "budget", "task_budget_allocation", "obligation", "goal", "settings"]);
  const entityNames: Record<string, string> = { transaction: "Movimiento", account: "Cuenta", category: "Partida", concept: "Concepto", budget: "Presupuesto", task_budget_allocation: "Asignación de tarea", obligation: "Obligación", goal: "Meta", settings: "Configuración", area: "Área", project: "Proyecto", event: "Evento", task: "Tarea" };
  const actionNames: Record<string, string> = { created: "creado", updated: "actualizado", voided: "anulado", contribution: "aporte registrado", paid: "pagado", partially_paid: "pago parcial", cancelled: "cancelado", archived: "archivado", activated: "reactivado", category_relations_updated: "partidas relacionadas actualizadas", legacy_concept_reviewed: "clasificación histórica revisada", incorporated: "gasto previsto incorporado", adjusted: "asignaciones ajustadas", set: "configurado", deleted: "eliminado", addition_created: "asignación añadida", contribution_updated: "aporte actualizado", contribution_reverted: "aporte revertido" };
  const audits = data.finance.audits.filter((entry) => financeEntities.has(entry.entityType) === (tab === "finance") && entry.entityType !== "system" && entry.entityType !== "backup").map((entry) => {
    let metadata: Record<string, unknown> = {};
    try { metadata = JSON.parse(entry.metadata || "{}"); } catch { /* Old audit rows may contain non-JSON metadata. */ }
    const transaction = entry.entityType === "transaction" ? data.finance.transactions.find((item) => item.id === entry.entityId) : undefined;
    const conceptId = typeof metadata.conceptId === "string" ? metadata.conceptId : transaction?.conceptId;
    const concept = conceptId ? data.finance.concepts.find((item) => item.id === conceptId)?.concept : undefined;
    const detail = typeof metadata.detail === "string" ? metadata.detail : transaction?.detail;
    const legacyDescription = transaction?.description || (typeof metadata.description === "string" ? metadata.description : "");
    const transactionSummary = entry.entityType === "transaction" ? [concept || (!conceptId ? legacyDescription : ""), detail || (!concept ? legacyDescription : "")].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join(" · ") : "";
    return { id: `audit-${entry.id}`, at: entry.occurredAt, title: `${entityNames[entry.entityType] || entry.entityType} · ${actionNames[entry.action] || entry.action}`, detail: transactionSummary || "Cambio persistido y auditado", kind: "Sistema" };
  });
  const notes = tab === "tasks" ? data.notes.map((entry) => ({ id: `note-${entry.id}`, at: entry.createdAt, title: `Nota en ${task(entry.taskId)}`, detail: entry.text, kind: "Tarea" })) : [];
  const activity = [...notes, ...audits].sort((a, b) => b.at.localeCompare(a.at));
  const filtered = activity.filter((entry) => `${entry.title} ${entry.detail} ${entry.kind}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="panel"><div className="panelHead"><div><h2>Bitácora</h2><p className="soft">Consulta notas de tareas y cambios financieros por separado.</p></div><span className="soft">{filtered.length} de {activity.length} registros</span></div><div className="activityControls"><div className="activityTabs" role="tablist" aria-label="Sección de bitácora">{([ ["tasks", "Tareas"], ["finance", "Finanzas"] ] as const).map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "active" : ""} onClick={() => setTab(value)}>{label}</button>)}</div><label className="activitySearch"><Icon name="search" size={16} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Buscar en ${tab === "tasks" ? "tareas" : "finanzas"}…`} aria-label="Filtrar bitácora por texto" /></label></div>{filtered.length ? <div className="activityTimeline">{filtered.map((x) => <article key={x.id}><i /><div><span>{x.kind} · {new Date(x.at).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })}</span><b>{x.title}</b><p>{x.detail}</p></div></article>)}</div> : <Empty>{data.financeLocked && tab === "finance" ? "Desbloquea Finanzas para consultar su bitácora." : activity.length ? "No hay registros que coincidan con la búsqueda." : tab === "tasks" ? "No hay actividad de tareas todavía." : "No hay actividad financiera todavía."}</Empty>}</section>;
}

function BankEditor({ bank, data, act, close }: { bank?: FinanceBank; data: AppData; act: ActionFn; close: () => void }) {
  const profile = bank?.transferFees || {};
  const existingDestinations = Object.entries(profile.destinations || {}).map(([bankId, fee]) => ({ bankId, ach: String(fee.achRateBps / 100), lbtr: String(fee.lbtrSurchargeMinor / 100) }));
  const [name, setName] = useState(bank?.displayName || "");
  const [sameRate, setSameRate] = useState(profile.sameBankRateBps == null ? "" : String(profile.sameBankRateBps / 100));
  const [defaultRate, setDefaultRate] = useState(profile.default ? String(profile.default.achRateBps / 100) : "");
  const [defaultLbtr, setDefaultLbtr] = useState(profile.default ? String(profile.default.lbtrSurchargeMinor / 100) : "");
  const [destinations, setDestinations] = useState(existingDestinations);
  const [destinationId, setDestinationId] = useState("");
  const candidates = data.finance.banks.filter((item) => item.active && item.id !== bank?.id && !destinations.some((row) => row.bankId === item.id));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let id = bank?.id;
    if (!bank) id = (await act("finance.bank.create", { displayName: name.trim() }))?.id;
    else await act("finance.bank.update", { id, displayName: name.trim() });
    if (!id) throw new Error("No se recibió el ID del banco recién creado.");
    const defaultPairValid = (!!defaultRate.trim() && !!defaultLbtr.trim()) || (!defaultRate.trim() && !defaultLbtr.trim());
    if (!defaultPairValid) throw new Error("Para una tarifa predeterminada, completa tanto ACH como el cargo LBTR; deja ambos vacíos para heredar la configuración general.");
    await act("finance.bank.fees.update", {
      id,
      sameBankRateBps: sameRate.trim() ? percentToBasisPoints(sameRate) : null,
      defaultAchRateBps: defaultRate.trim() ? percentToBasisPoints(defaultRate) : null,
      defaultLbtrSurchargeMinor: defaultLbtr.trim() ? minor(defaultLbtr) : null,
      destinations: destinations.map((row) => ({ bankId: row.bankId, achRateBps: percentToBasisPoints(row.ach), lbtrSurchargeMinor: minor(row.lbtr) })),
    });
    close();
  };
  return <Modal title={bank ? `Editar ${bank.displayName}` : "Agregar banco"} onClose={close} wide><form className="form" onSubmit={(event) => void submit(event)}>
    <label>Nombre que se mostrará en la aplicación*<input required autoFocus maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <section className="bankCommissionEditor"><h3>Comisiones desde este banco</h3><p className="soft">Las tarifas existentes en Preferencias financieras se usan si un valor queda vacío. Puedes definir una comisión distinta para transferencias al mismo banco y otra para salir hacia otros bancos.</p><div className="formgrid"><label>Mismo banco (%)<input type="number" min="0" max="100" step="0.01" value={sameRate} onChange={(event) => setSameRate(event.target.value)} placeholder="Heredar general" /></label><label>ACH predeterminada (%)<input type="number" min="0" max="100" step="0.01" value={defaultRate} onChange={(event) => setDefaultRate(event.target.value)} placeholder="Heredar general" /></label><label>LBTR adicional RD$<input type="number" min="0" step="0.01" value={defaultLbtr} onChange={(event) => setDefaultLbtr(event.target.value)} placeholder="Heredar general" /></label></div>
    <h4>Excepciones por banco destino</h4><div className="formgrid"><label>Banco destino<select value={destinationId} onChange={(event) => setDestinationId(event.target.value)}><option value="">Selecciona un banco…</option>{candidates.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></label><button type="button" disabled={!destinationId} onClick={() => { setDestinations((current) => [...current, { bankId: destinationId, ach: defaultRate, lbtr: defaultLbtr }]); setDestinationId(""); }}>＋ Añadir excepción</button></div>
    {destinations.length > 0 && <div className="bankDestinationRates">{destinations.map((row) => { const destination = data.finance.banks.find((item) => item.id === row.bankId); return <div className="bankDestinationRate" key={row.bankId}><b>{destination?.displayName || "Banco destino"}</b><label>ACH %<input type="number" min="0" max="100" step="0.01" value={row.ach} onChange={(event) => setDestinations((current) => current.map((item) => item.bankId === row.bankId ? { ...item, ach: event.target.value } : item))} /></label><label>LBTR adicional RD$<input type="number" min="0" step="0.01" value={row.lbtr} onChange={(event) => setDestinations((current) => current.map((item) => item.bankId === row.bankId ? { ...item, lbtr: event.target.value } : item))} /></label><button type="button" className="textDanger" onClick={() => setDestinations((current) => current.filter((item) => item.bankId !== row.bankId))}>Quitar</button></div>; })}</div>}</section>
    <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Guardar banco y comisiones</button></div>
  </form></Modal>;
}

function BankManager({ data, act }: { data: AppData; act: ActionFn }) {
  const [editing, setEditing] = useState<FinanceBank | null | false>(false);
  if (!data.finance.spaceSchemaReady) return <section className="panel"><h2>Bancos y comisiones</h2><div className="warningBox"><b>Esquema aditivo pendiente</b><span>La lista de bancos quedará disponible después de instalar la actualización del esquema. Los campos de banco actuales seguirán funcionando.</span></div></section>;
  return <><section className="panel"><div className="panelHead"><div><h2>Bancos y comisiones</h2><p className="soft">Un banco identifica la entidad. Las cuentas conservan sus propios datos; las comisiones se definen por banco de origen y, si hace falta, por destino.</p></div><button className="primary" onClick={() => setEditing(null)}>＋ Banco</button></div>{data.finance.banks.length ? <div className="settingsEntityList">{data.finance.banks.map((bank) => <article className="settingsEntityRow" key={bank.id}><div><b>{bank.displayName}</b><small>{bank.active ? "Activo" : "Archivado"} · {bank.transferFees.sameBankRateBps == null ? "mismo banco: tarifa general" : `mismo banco: ${(bank.transferFees.sameBankRateBps / 100).toFixed(2)}%`} · {bank.transferFees.default ? `ACH predeterminada: ${(bank.transferFees.default.achRateBps / 100).toFixed(2)}%` : "ACH: tarifa general"} · {Object.keys(bank.transferFees.destinations || {}).length} excepciones</small></div><div><button onClick={() => setEditing(bank)}>Editar</button>{bank.active ? <button className="textDanger" onClick={() => void act("finance.bank.archive", { id: bank.id })}>Archivar</button> : <button onClick={() => void act("finance.bank.restore", { id: bank.id })}>Reactivar</button>}</div></article>)}</div> : <div className="empty compactEmpty">No hay bancos definidos. Agrégalos cuando los necesites; no se crean bancos de ejemplo.</div>}</section>{editing !== false && <BankEditor bank={editing || undefined} data={data} act={act} close={() => setEditing(false)} />}</>;
}

function FinanceSpaceEditor({ space, act, close }: { space?: FinanceSpace; act: ActionFn; close: () => void }) {
  const [name, setName] = useState(space?.name || "");
  const [buffer, setBuffer] = useState(space?.safetyBufferMinor == null ? "" : String(space.safetyBufferMinor / 100));
  return <Modal title={space ? "Editar espacio financiero" : "Crear espacio financiero"} onClose={close}><form className="form" onSubmit={async (event) => { event.preventDefault(); await act(space ? "finance.space.update" : "finance.space.create", { id: space?.id, name: name.trim(), safetyBufferMinor: buffer.trim() ? minor(buffer) : null }); close(); }}><label>Nombre del espacio*<input autoFocus required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Personal o Caona Labs" /></label><label>Colchón de seguridad específico RD$<input type="number" min="0" step="0.01" value={buffer} onChange={(event) => setBuffer(event.target.value)} placeholder="Sin reserva del espacio" /></label><p className="soft">Crear el espacio no mueve cuentas ni registros. Después podrás asignar cuentas y partidas de presupuesto individualmente.</p><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Guardar espacio</button></div></form></Modal>;
}

function FinanceSpaceManager({ data, act }: { data: AppData; act: ActionFn }) {
  const [editing, setEditing] = useState<FinanceSpace | null | false>(false);
  if (!data.finance.spaceSchemaReady) return <section className="panel"><h2>Espacios financieros</h2><div className="warningBox"><b>Esquema aditivo pendiente</b><span>Podrás crear espacios cuando se instale la actualización. La vista actual seguirá mostrando todas tus finanzas.</span></div></section>;
  const accounts = data.finance.spaceAccounts;
  const allocations = data.finance.spaceBudgetAllocations.filter((item) => !item.id.startsWith("task-budget-"));
  const obligations = (data.finance.spaceObligations || data.finance.obligations).slice().sort((a, b) => Number(!!a.spaceId) - Number(!!b.spaceId) || a.title.localeCompare(b.title, "es"));
  const goals = (data.finance.spaceGoals || data.finance.goals).slice().sort((a, b) => Number(!!a.spaceId) - Number(!!b.spaceId) || a.title.localeCompare(b.title, "es"));
  const forecasts = data.tasks.filter((task) => !task.done && !task.archived && task.estimatedExpenseMinor !== null).sort((a, b) => Number(!!a.financeSpaceId) - Number(!!b.financeSpaceId) || a.title.localeCompare(b.title, "es"));
  return <><section className="panel"><div className="panelHead"><div><h2>Espacios financieros</h2><p className="soft">Cada espacio calcula Finanzas, la disponibilidad de Planificación y los componentes financieros del Resumen con sus cuentas y presupuestos asignados. No se trasladan movimientos.</p></div><button className="primary" onClick={() => setEditing(null)}>＋ Espacio</button></div><div className="spaceDefaultRow"><span><b>Espacio predeterminado</b><small>Al cambiar este valor se selecciona ese espacio. Las siguientes aperturas conservan la selección actual de Finanzas.</small></span><select value={data.finance.defaultSpaceId || ""} onChange={(event) => void act("finance.space.set_default", { spaceId: event.target.value || null })}><option value="">Todos los espacios</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></div>{data.finance.spaces.filter((space) => space.active).length ? <div className="settingsEntityList">{data.finance.spaces.filter((space) => space.active).map((space) => <article className="settingsEntityRow" key={space.id}><div><b>{space.name}{space.id === data.finance.defaultSpaceId ? " · Predeterminado" : ""}</b><small>{space.accountIds.length} cuenta(s) · {space.safetyBufferMinor == null ? "sin colchón del espacio" : `colchón ${money(space.safetyBufferMinor)}`}</small></div><div><button onClick={() => void act("finance.space.select", { spaceId: space.id })}>Ver</button><button onClick={() => setEditing(space)}>Editar</button><button className="textDanger" onClick={() => { if (window.confirm(`¿Archivar “${space.name}”? Primero debe quedar sin cuentas ni partidas presupuestarias.`)) void act("finance.space.archive", { id: space.id }); }}>Archivar</button></div></article>)}</div> : <div className="empty compactEmpty">Aún no hay espacios. Crea uno para empezar a agrupar cuentas por contexto.</div>}</section>
    <div className="infoBox spaceAssignmentInfo"><b>Los registros nuevos toman su espacio al crearlos</b><span>Obligaciones, metas, partidas de presupuesto y estimados de tareas usan el espacio seleccionado en Finanzas o el predeterminado. Al crear una cuenta se elige su espacio. Los movimientos pertenecen al espacio de la cuenta asociada. Las secciones de revisión de abajo sirven para corregir o mover registros existentes.</span></div>
    <section className="panel"><div className="panelHead"><div><h2>Asignar cuentas</h2><p className="soft">Una cuenta puede pertenecer a un solo espacio. “Sin espacio” la excluye de las vistas con nombre, pero permanece disponible en «Todos».</p></div></div>{accounts.length ? <div className="spaceAssignments">{accounts.map((account) => <label key={account.id}><span><b>{account.name}</b><small>{account.bankName || account.type} · {account.archived ? "Archivada" : "Activa"}</small></span><select value={data.finance.spaces.find((space) => space.accountIds.includes(account.id))?.id || ""} onChange={(event) => void act("finance.space.assign_account", { accountId: account.id, spaceId: event.target.value || null })}><option value="" disabled>Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>)}</div> : <div className="empty compactEmpty">Crea o reactiva una cuenta para asignarla a un espacio.</div>}</section>
    <section className="panel"><div className="panelHead"><div><h2>Asignar partidas de presupuesto</h2><p className="soft">Las partidas no se trasladan solas. Asigna explícitamente cada presupuesto al espacio que debe incluirlo.</p></div></div>{allocations.length ? <div className="spaceAssignments">{allocations.map((item) => <label key={item.id}><span><b>{data.finance.categories.find((category) => category.id === item.categoryId)?.name || "Partida"} · {item.month}</b><small>{item.concept} · {money(item.assignedMinor)}</small></span><select value={item.spaceId || ""} onChange={(event) => void act("finance.budget.assign_space", { id: item.id, spaceId: event.target.value || null })}><option value="" disabled>Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>)}</div> : <div className="empty compactEmpty">No hay partidas presupuestarias para asignar.</div>}</section>
    <section className="panel spaceAssignmentPanel"><details className="spaceAssignmentDetails" open={data.finance.unassignedSpaceCounts.obligations > 0}><summary>Revisar obligaciones existentes · {obligations.length}</summary><p className="soft">El espacio clasifica la obligación y su impacto presupuestario. La cuenta prevista de pago o cobro se conserva por separado.</p>{obligations.length ? <div className="spaceAssignments">{obligations.map((item) => <label key={item.id}><span><b>{item.title}</b><small>{item.kind === "income" ? "Ingreso" : "Pago"} · {item.active ? "Activa" : item.stoppedFromMonth ? `Detenida desde ${item.stoppedFromMonth}` : "Inactiva"} · {item.concept}</small></span><select aria-label={`Espacio de ${item.title}`} value={item.spaceId || ""} onChange={(event) => void act("finance.space.assign_obligation", { id: item.id, spaceId: event.target.value || null })}><option value="" disabled>Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>)}</div> : <div className="empty compactEmpty">No hay obligaciones para revisar.</div>}</details></section>
    <section className="panel spaceAssignmentPanel"><details className="spaceAssignmentDetails" open={data.finance.unassignedSpaceCounts.goals > 0}><summary>Revisar metas existentes · {goals.length}</summary><p className="soft">Cambia aquí el espacio de una meta existente cuando necesites corregir su clasificación.</p>{goals.length ? <div className="spaceAssignments">{goals.map((item) => <label key={item.id}><span><b>{item.title}</b><small>{item.status === "completed" ? "Completada" : item.status === "funded" ? "Financiada" : "Activa"} · {money(item.targetMinor)} · {data.finance.categories.find((category) => category.id === item.categoryId)?.name || "Sin categoría"}</small></span><select aria-label={`Espacio de ${item.title}`} value={item.spaceId || ""} onChange={(event) => void act("finance.space.assign_goal", { id: item.id, spaceId: event.target.value || null })}><option value="" disabled>Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>)}</div> : <div className="empty compactEmpty">No hay metas para revisar.</div>}</details></section>
    <section className="panel spaceAssignmentPanel"><details className="spaceAssignmentDetails" open={data.finance.unassignedSpaceCounts.taskForecasts > 0}><summary>Revisar espacios de tareas existentes · {forecasts.length}</summary><p className="soft">Cada estimado se muestra únicamente en el espacio elegido. Cambiar fecha o espacio no modifica gastos ni movimientos.</p>{forecasts.length ? <div className="spaceAssignments">{forecasts.map((item) => <label key={item.id}><span><b>{item.title}</b><small>{money(item.estimatedExpenseMinor)} · {data.finance.categories.find((category) => category.id === item.expenseCategoryId)?.name || "Partida por definir"} · {item.scheduledDate || "Sin fecha"}</small></span><select aria-label={`Espacio de la previsión ${item.title}`} value={item.financeSpaceId || ""} onChange={(event) => void act("finance.space.assign_task", { id: item.id, spaceId: event.target.value || null })}><option value="" disabled>Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>)}</div> : <div className="empty compactEmpty">No hay previsiones activas de tareas para revisar.</div>}</details></section>
    {(data.finance.unassignedSpaceCounts.accounts || data.finance.unassignedSpaceCounts.budgets || data.finance.unassignedSpaceCounts.obligations || data.finance.unassignedSpaceCounts.goals || data.finance.unassignedSpaceCounts.taskForecasts) > 0 && <div className="infoBox"><b>Quedan registros sin espacio</b><span>{data.finance.unassignedSpaceCounts.accounts} cuenta(s), {data.finance.unassignedSpaceCounts.budgets} presupuesto(s), {data.finance.unassignedSpaceCounts.obligations} obligación(es), {data.finance.unassignedSpaceCounts.goals} meta(s) y {data.finance.unassignedSpaceCounts.taskForecasts} previsión(es) de tareas necesitan una asignación.</span></div>}
    {editing !== false && <FinanceSpaceEditor space={editing || undefined} act={act} close={() => setEditing(false)} />}</>;
}

export function SettingsModule({ data, act }: { data: AppData; act: ActionFn }) {
  const [section, setSection] = useState<"general" | "banks" | "spaces" | "backup">("general");
  const [buffer, setBuffer] = useState(String((data.finance.legacySafetyBufferMinor ?? data.finance.settings.safetyBufferMinor) / 100));
  const [sameBankRate, setSameBankRate] = useState(String(data.finance.settings.transferSameBankRateBps / 100));
  const [achRate, setAchRate] = useState(String(data.finance.settings.transferAchRateBps / 100));
  const [rechargeRate, setRechargeRate] = useState(((data.finance.settings.rechargeTaxRateBps ?? 20) / 100).toFixed(2));
  const [lbtrSurcharge, setLbtrSurcharge] = useState(String(data.finance.settings.transferLbtrSurchargeMinor / 100));
  const [bankProfiles, setBankProfiles] = useState(Object.entries(data.finance.settings.transferBankFees || {}).map(([name, fee]) => `${name}|${fee.achRateBps / 100}|${fee.lbtrSurchargeMinor / 100}`).join("\n"));
  const fileRef = useRef<HTMLInputElement>(null);
  const financeLocked = data.financeLocked === true;
  const download = async () => { try { const response = await fetch("/api/backup", { credentials: "same-origin", cache: "no-store" }); const exported = await response.json() as Record<string, unknown> & { error?: string }; if (!response.ok) throw new Error(exported.error || "No se pudo generar el respaldo."); const blob = new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `vida-en-orden-respaldo-${localToday()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } catch (error) { alert(error instanceof Error ? error.message : "No se pudo generar el respaldo lógico."); } };
  const restore = async (file?: File) => { if (!file) return; const parsed = JSON.parse(await file.text()); if (!window.confirm("El JSON es una copia lógica, no una imagen integral de D1. Esta operación reemplaza datos de tareas, calendario y finanzas; no restaura Compras ni importa la bitácora histórica, y el flujo no es atómico entre todos los módulos. Úsala solo con un archivo verificado y autorización específica. ¿Continuar?")) return; await act("backup.restore", { data: parsed }); if (fileRef.current) fileRef.current.value = ""; };
  return <>{!financeLocked && <><div className="subnav settingsSectionTabs" role="tablist" aria-label="Secciones de Finanzas y configuración">{(["general", "banks", "spaces", "backup"] as const).map((key) => <button type="button" className={section === key ? "active" : ""} role="tab" aria-selected={section === key} key={key} onClick={() => setSection(key)}>{({ general: "Preferencias", banks: "Bancos y comisiones", spaces: "Espacios financieros", backup: "Respaldo" } as const)[key]}</button>)}</div>
    {section === "general" && <section className="panel"><h2>Preferencias financieras</h2><p className="soft">El colchón general heredado se usa solo en «Todos» mientras no haya reservas específicas. Define reservas por cuenta o espacio en sus respectivas secciones. Se suman una sola vez y no cambian el saldo líquido. Las tarifas generales se usan para bancos sin regla propia.</p><form className="form settingsForm" onSubmit={async (event) => { event.preventDefault(); const profiles = Object.fromEntries(bankProfiles.split("\n").map((line) => line.split("|").map((item) => item.trim())).filter((row) => row[0]).map(([name, ach, surcharge]) => [name, { achRateBps: percentToBasisPoints(ach || "0"), lbtrSurchargeMinor: minor(surcharge || "0") }])); await act("finance.settings.update", { safetyBufferMinor: minor(buffer), timezone: data.finance.settings.timezone, transferSameBankRateBps: percentToBasisPoints(sameBankRate), transferAchRateBps: percentToBasisPoints(achRate), transferLbtrSurchargeMinor: minor(lbtrSurcharge), transferBankFees: profiles, ...(data.finance.settings.rechargeSchemaReady ? { rechargeTaxRateBps: percentToBasisPoints(rechargeRate) } : {}) }); }}><label>Colchón general heredado RD$<input type="number" min="0" step="0.01" value={buffer} onChange={(event) => setBuffer(event.target.value)} /></label><label>Zona horaria<input value="America/Santo_Domingo" disabled /></label><h3 className="settingsSubhead">Comisiones generales de transferencias</h3><p className="soft">Se aplican cuando el banco de origen no tiene una tarifa específica. Para tarifas por cada banco, usa «Bancos y comisiones».</p><div className="formgrid"><label>Mismo banco (%)<input type="number" min="0" max="100" step="0.01" value={sameBankRate} onChange={(event) => setSameBankRate(event.target.value)} /></label><label>ACH predeterminada (%)<input type="number" min="0" max="100" step="0.01" value={achRate} onChange={(event) => setAchRate(event.target.value)} /></label></div><label>Cargo adicional LBTR / inmediata RD$<input type="number" min="0" step="0.01" value={lbtrSurcharge} onChange={(event) => setLbtrSurcharge(event.target.value)} /></label><details className="legacyBankRates"><summary>Tarifas heredadas por banco destino</summary><p className="soft">Se conservan por compatibilidad. Las nuevas tarifas por banco de origen se administran en la pestaña «Bancos y comisiones».</p><textarea rows={4} value={bankProfiles} onChange={(event) => setBankProfiles(event.target.value)} placeholder="Banco Popular|0|100\nBanreservas|0|125" /></details><h3 className="settingsSubhead">Comisión de recargas</h3><p className="soft">Comisión automática, independiente de las tarifas de transferencia; los cambios aplican a recargas nuevas.</p><label>Comisión automática de recarga (%)<input type="number" min="0" max="100" step="0.01" value={rechargeRate} disabled={!data.finance.settings.rechargeSchemaReady} onChange={(event) => setRechargeRate(event.target.value)} /></label>{!data.finance.settings.rechargeSchemaReady && <div className="warningBox"><b>Configuración pendiente de esquema</b><span>Se habilitará cuando el esquema aditivo para recargas quede instalado.</span></div>}<div className="formActions"><button className="primary">Guardar preferencias</button></div></form></section>}
    {section === "banks" && <BankManager data={data} act={act} />}
    {section === "spaces" && <FinanceSpaceManager data={data} act={act} />}
    {section === "backup" && <section className="panel"><h2>Respaldo y recuperación</h2><p className="soft">El JSON es un respaldo lógico reciente, no una imagen integral de D1. Incluye la bitácora completa del propietario como referencia; la restauración conserva la bitácora existente y no reimporta sus eventos. Los datos de Compras no se restauran: si el archivo los contiene, la operación se detiene antes de modificar otras tablas.</p><div className="backupActions"><button className="primary" onClick={download}>Descargar respaldo JSON</button><button onClick={() => fileRef.current?.click()}>Restaurar respaldo</button><input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={(event) => restore(event.target.files?.[0]).catch((error) => alert(error instanceof Error ? error.message : "No se pudo restaurar"))} /></div></section>}
    <AuthorizationShortcut placement="settings" /></>}{financeLocked && <section className="panel"><h2>Finanzas y configuración</h2><p className="privacyLockedHint">Desbloquea Finanzas para consultar o modificar bancos, cuentas, espacios y preferencias.</p></section>}</>;
}
