"use client";

import { FormEvent, ReactNode, useEffect, useState } from "react";
import type { ActionFn, AppData, Area, Project, Task } from "@/lib/app-types";
import { emptyData } from "@/lib/app-types";
import { latestChildCompletionDate, taskDateIssuesForTask } from "@/lib/task-date-rules";
import { calculateAfterIncomeAvailabilityMinor } from "@/lib/finance-projection";
import { Icon, type IconName } from "@/components/icons";
import { AuthorizationShortcut } from "@/components/authorization-shortcut";
import { ShoppingModule } from "@/components/shopping-module";
import {
  ActivityModule, CalendarModule, FinanceModule, Modal, ProjectsModule, SettingsModule,
  dateLabel, eventOccursOn, legacyMoney, localToday, money,
} from "@/components/v2-modules";

type View = "summary" | "tasks" | "calendar" | "shopping" | "finance" | "activity" | "settings";
const priorities = ["P+++", "P++", "P+", "P", "NP++", "NP+", "NP"];
const viewInfo: Record<View, [string, string]> = {
  summary: ["Resumen", "Vista estratégica de tu vida, tu tiempo y tu dinero"],
  tasks: ["Tareas", "Acciones, subtareas y prioridades"],
  calendar: ["Planificación", "Calendario, eventos y cronograma"],
  shopping: ["Compras", "Listas, precios y compras en curso"],
  finance: ["Finanzas", "Cuentas, presupuesto, obligaciones y metas"],
  activity: ["Bitácora", "Historial de decisiones y cambios"],
  settings: ["Configuración", "Preferencias, privacidad y respaldo"],
};
const nav: Array<[View, IconName, string]> = [
  ["summary", "home", "Resumen"], ["tasks", "tasks", "Tareas"], ["calendar", "calendar", "Planificación"],
  ["shopping", "shopping", "Compras"], ["finance", "wallet", "Finanzas"], ["activity", "activity", "Bitácora"], ["settings", "settings", "Configuración"],
];

function sortTasks(items: Task[], mode: string) {
  return [...items].sort((a, b) => mode === "priority" ? priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.order - b.order : mode === "effort" ? ({ baja: 0, media: 1, alta: 2 }[a.effort] || 0) - ({ baja: 0, media: 1, alta: 2 }[b.effort] || 0) : a.order - b.order);
}
function Pill({ children, tone = "blue" }: { children: ReactNode; tone?: string }) { return <span className={`pill ${tone}`}>{children}</span>; }
function Metric({ label, value, help, tone }: { label: string; value: ReactNode; help: string; tone?: string }) { return <div className={`metric ${tone || ""}`}><span>{label}</span><b>{value}</b><small>{help}</small></div>; }
function Chevron({ open }: { open: boolean }) { return <svg viewBox="0 0 20 20" className={`chevron ${open ? "open" : ""}`} aria-hidden="true"><path d="M7.4 4.8 12.6 10l-5.2 5.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }

export default function Home() {
  const [data, setData] = useState<AppData>(emptyData);
  const [view, setView] = useState<View>("summary");
  const [tasksSubview, setTasksSubview] = useState<"tasks" | "projects">("tasks");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("open");
  const [showDone, setShowDone] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [detailId, setDetailId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [editor, setEditor] = useState<{ task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string } | null>(null);
  const [completionPrompt, setCompletionPrompt] = useState<{ task: Task; parent: Task; returnTo?: string } | null>(null);
  const [completion, setCompletion] = useState<{ task: Task; returnTo?: string; keepParentPending?: boolean; createSubtaskFor?: string } | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/state", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as AppData & { error?: string };
      if (!response.ok) throw new Error(payload.error || "No se pudieron cargar los datos");
      if (active) setData(payload);
    }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const act: ActionFn = async (action, payload = {}, options = {}) => {
    setError("");
    const response = await fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
    const result = await response.json() as AppData & { error?: string; actionResult?: { id?: string; warning?: string } };
    if (!response.ok) { const text = result.error || "No se pudo guardar"; if (options.errorDisplay !== "inline") setError(text); throw new Error(text); }
    setData(result); setMessage(result.actionResult?.warning || "Cambios guardados"); window.setTimeout(() => setMessage(""), result.actionResult?.warning ? 5000 : 1800);
    return result.actionResult ?? null;
  };
  const tasks = data.tasks.filter((t) => !t.archived);
  const task = (id: string | null) => tasks.find((x) => x.id === id);
  const today = localToday();
  const counts = { total: tasks.length, done: tasks.filter((x) => x.done).length, open: tasks.filter((x) => !x.done).length, late: tasks.filter((x) => !x.done && x.dueDate && x.dueDate < today).length };
  const planned = tasks.reduce((s, x) => s + (x.estimate || 0), 0);
  const confirmedSpendMinor = Object.values(data.finance.taskSpend).reduce((s, x) => s + x, 0);
  const availableAfterIncome = calculateAfterIncomeAvailabilityMinor(data.finance.summary.uncommittedMinor, data.finance.obligations, data.finance.occurrences, today.slice(0, 7));

  const taskAncestors = (value: Task) => {
    const ancestors: string[] = [];
    const seen = new Set<string>([value.id]);
    let parentId = value.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      ancestors.unshift(parentId);
      parentId = tasks.find((item) => item.id === parentId)?.parentId || null;
    }
    return ancestors;
  };
  const openTask = (value: Task) => { setTrail(taskAncestors(value)); setDetailId(value.id); };
  const openChild = (value: Task) => { if (detailId) setTrail((x) => [...x, detailId]); setDetailId(value.id); };
  const goBack = () => setTrail((existing) => { const next = [...existing]; const previous = next.pop(); setDetailId(previous || null); return next; });
  const beginCompletion = (value: Task, returnTo?: string) => {
    if (value.done) { act("setDone", { id: value.id, done: false }).catch(() => undefined); return; }
    const parent = value.parentId ? task(value.parentId) : undefined;
    const siblings = parent ? tasks.filter((item) => item.parentId === parent.id) : [];
    const isLastPendingSubtask = !!parent && !parent.done && siblings.length > 0 && siblings.filter((item) => item.id !== value.id).every((item) => item.done);
    setDetailId(null);
    if (isLastPendingSubtask && parent) setCompletionPrompt({ task: value, parent, returnTo });
    else setCompletion({ task: value, returnTo });
  };
  const changeView = (next: View) => { setView(next); if (next === "tasks") setTasksSubview("tasks"); setDetailId(null); setEditor(null); window.scrollTo({ top: 0, behavior: "smooth" }); };

  if (loading) return <div className="loading"><div className="loaderMark">V</div><span>Organizando tu información…</span></div>;
  return <div className="app">
    <aside className="sidebar">
      <button className="brand" onClick={() => changeView("summary")}><b>V</b><span>Vida en Orden<small>ORGANIZACIÓN INTEGRAL</small></span></button>
      <nav>{nav.map(([id, icon, label]) => <button key={id} className={view === id ? "active" : ""} onClick={() => changeView(id)}><i><Icon name={icon} /></i>{label}</button>)}</nav>
      <div className="sideSummary"><span>Disponible sin comprometer</span><b className={data.finance.summary.uncommittedMinor < 0 ? "negative" : ""}>{money(data.finance.summary.uncommittedMinor)}</b><small className="sideSummaryAfterIncome">Después de ingresos <b>{money(availableAfterIncome)}</b></small><small>Saldo menos presupuesto, reservas y colchón</small></div>
    </aside>
    <main>
      <header><div><em>PANEL DE ORGANIZACIÓN PERSONAL</em><h1>{view === "tasks" && tasksSubview === "projects" ? "Áreas y proyectos" : viewInfo[view][0]}</h1><p>{view === "tasks" && tasksSubview === "projects" ? "Organiza tus tareas por ámbitos y proyectos" : viewInfo[view][1]}</p></div><div className="headerRight"><span>{new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" })}</span><button className="iconButton" title="Configuración" aria-label="Configuración" onClick={() => changeView("settings")}><Icon name="settings" /></button></div></header>
      <div className="content">
        {error && <div className="errorBanner"><span>{error}</span><button onClick={() => setError("")}>×</button></div>}
        {view === "summary" && <Summary data={data} tasks={tasks} counts={counts} planned={planned} spentMinor={confirmedSpendMinor} openTask={openTask} go={changeView} />}
        {view === "tasks" && (tasksSubview === "tasks" ? <TasksView data={data} tasks={tasks} query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} showDone={showDone} setShowDone={setShowDone} expanded={expanded} setExpanded={setExpanded} openTask={openTask} beginCompletion={beginCompletion} setEditor={setEditor} act={act} onOpenProjects={() => { setTasksSubview("projects"); window.scrollTo({ top: 0, behavior: "smooth" }); }} /> : <><div className="subviewBackRow"><button className="subviewBack" onClick={() => setTasksSubview("tasks")}><Icon name="tasks" size={15} />Volver a Tareas</button></div><ProjectsModule data={data} act={act} openTask={openTask} /></>)}
        {view === "calendar" && <CalendarModule data={data} act={act} openTask={openTask} newTask={(date) => setEditor({ scheduledDate: date })} />}
        {view === "shopping" && <ShoppingModule data={data} act={act} />}
        {view === "finance" && <FinanceModule data={data} act={act} openTask={openTask} />}
        {view === "activity" && <ActivityModule data={data} />}
        {view === "settings" && <SettingsModule data={data} act={act} />}
      </div>
    </main>
    {message && <div className="toast">✓ {message}</div>}
    {detailId && task(detailId) && <TaskDetail value={task(detailId)!} data={data} act={act} trail={trail} goBack={goBack} openChild={openChild} close={() => { setDetailId(null); setTrail([]); }} edit={() => { setEditor({ task: task(detailId)!, returnTo: detailId }); setDetailId(null); }} addChild={() => { setEditor({ parentId: detailId, returnTo: detailId }); setDetailId(null); }} complete={() => beginCompletion(task(detailId)!, detailId)} duplicate={async () => { await act("duplicateTask", { id: detailId }); }} remove={async () => { const current = task(detailId)!; if (!window.confirm(`¿Eliminar “${current.title}” y todas sus subtareas? Las tareas con movimientos o presupuestos vinculados deben archivarse para conservar esas relaciones.`)) return; await act("deleteTask", { id: current.id }); setDetailId(null); }} addNote={async (text) => { await act("addNote", { taskId: detailId, text }); }} deleteNote={async (id) => { await act("deleteNote", { id }); }} goFinance={() => { setDetailId(null); changeView("finance"); }} />}
    {editor && <TaskEditor value={editor} data={data} close={() => { const back = editor.returnTo; setEditor(null); if (back) setDetailId(back); }} save={async (payload) => { const back = editor.returnTo; if (editor.task) await act("updateTask", { id: editor.task.id, ...payload }); else await act("createTask", payload); setEditor(null); if (back) setDetailId(back); }} />}
    {completionPrompt && <Modal title="Última subtarea pendiente" onClose={() => { const back = completionPrompt.returnTo; setCompletionPrompt(null); if (back) setDetailId(back); }}><div className="form"><div className="infoBox"><b>{completionPrompt.parent.title}</b><span>Esta es la última subtarea pendiente. ¿Cómo quieres continuar con la tarea madre?</span></div><div className="lastSubtaskChoices"><button className="primary" onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo }); setCompletionPrompt(null); }}>Marcar la tarea madre como hecha</button><button onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo, keepParentPending: true, createSubtaskFor: completionPrompt.parent.id }); setCompletionPrompt(null); }}>Crear otra subtarea</button><button onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo, keepParentPending: true }); setCompletionPrompt(null); }}>Dejar la tarea madre pendiente</button></div></div></Modal>}
    {completion && <CompleteTask value={completion.task} data={data} close={() => { const back = completion.returnTo; setCompletion(null); if (back) setDetailId(back); }} save={async (date) => { const current = completion; await act("setDone", { id: current.task.id, done: true, completedAt: date, keepParentPending: current.keepParentPending ?? false }); setCompletion(null); if (current.createSubtaskFor) { const parent = task(current.createSubtaskFor); if (parent) { openTask(parent); setEditor({ parentId: parent.id, returnTo: parent.id }); } } else if (current.returnTo) setDetailId(current.returnTo); }} />}
  </div>;
}

function Summary({ data, tasks, counts, planned, spentMinor, openTask, go }: { data: AppData; tasks: Task[]; counts: { total: number; done: number; open: number; late: number }; planned: number; spentMinor: number; openTask: (task: Task) => void; go: (view: View) => void }) {
  const pct = counts.total ? Math.round(counts.done / counts.total * 100) : 0;
  const today = localToday();
  const todayTasks = tasks.filter((x) => !x.done && x.scheduledDate === today);
  const todayEvents = data.events.filter((x) => eventOccursOn(x, today));
  const upcoming = tasks.filter((x) => !x.done && (x.scheduledDate || x.dueDate)).sort((a, b) => (a.scheduledDate || a.dueDate).localeCompare(b.scheduledDate || b.dueDate)).slice(0, 6);
  const goals = data.finance.goals.filter((x) => x.status === "active").slice(0, 4);
  const commitments = data.finance.summary.committedMinor;
  const context = (task: Task) => { const area = data.areas.find((x) => x.id === task.areaId), project = data.projects.find((x) => x.id === task.projectId); return <span className="summaryContexts">{area && <span className="contextBadge areaContext"><i style={{ background: area.color }} />{area.name}</span>}{project && <span className="contextBadge projectContext"><Icon name="folder" size={11} />{project.name}</span>}</span>; };
  return <>
    <section className="hero v2hero"><div><em>VIDA EN ORDEN</em><h2>Decide qué hacer, cuándo hacerlo y cómo financiarlo.</h2><p>Tareas, calendario, proyectos y dinero conectados en una sola fuente de verdad.</p><div className="heroActions"><button onClick={() => go("tasks")}>Ver tareas</button><button onClick={() => go("calendar")}>Abrir planificación</button><button onClick={() => go("finance")}>Abrir finanzas</button></div></div><div className="heroProgress"><strong>{pct}%</strong><small>avance de tareas</small><div className="ring" style={{ "--progress": `${pct * 3.6}deg` } as React.CSSProperties}><span>{counts.done}/{counts.total}</span></div></div></section>
    <AuthorizationShortcut placement="summary" />
    <div className="metrics"><Metric label="Pendientes" value={counts.open} help={`${counts.late} fuera de plazo`} tone={counts.late ? "warningMetric" : ""} /><Metric label="Agenda de hoy" value={todayTasks.length + todayEvents.length} help={`${todayTasks.length} tareas · ${todayEvents.length} eventos`} /><Metric label="Gasto real vinculado" value={money(spentMinor)} help={`Estimado de tareas: ${legacyMoney(planned)}`} /><Metric label="Libre para decidir" value={money(data.finance.summary.uncommittedMinor)} help={`${money(commitments)} comprometido`} tone={data.finance.summary.uncommittedMinor < 0 ? "dangerMetric" : "successMetric"} /></div>
    <div className="dashboardGrid"><div>
      <section className="panel"><div className="panelHead"><div><h2>Hoy</h2><p className="soft">Acciones y eventos en una sola agenda</p></div><button onClick={() => go("calendar")}>Planificar →</button></div>{todayTasks.length || todayEvents.length ? <>{todayTasks.map((x) => <button className="summaryItem" onClick={() => openTask(x)} key={x.id}><span className="summaryType taskType">Tarea</span><b>{x.title}</b><small>{x.scheduledStartTime || "Todo el día"}{context(x)}</small></button>)}{todayEvents.map((x) => <div className="summaryItem" key={x.id}><span className="summaryType eventType">Evento</span><b>{x.title}</b><small>{x.startTime || "Todo el día"}</small></div>)}</> : <div className="empty compactEmpty">No hay actividades para hoy.</div>}</section>
      <section className="panel"><div className="panelHead"><div><h2>Próximas acciones</h2><p className="soft">Ordenadas por fecha programada o límite</p></div><button onClick={() => go("tasks")}>Ver todas →</button></div>{upcoming.length ? upcoming.map((x) => <button className="summaryTask" onClick={() => openTask(x)} key={x.id}><i className={x.dueDate && x.dueDate < localToday() ? "late" : ""} /><span><b>{x.title}</b><small>{x.scheduledDate ? `Programada ${dateLabel(x.scheduledDate)}` : `Límite ${dateLabel(x.dueDate)}`}{context(x)}</small></span><Pill>{x.priority}</Pill></button>) : <div className="empty compactEmpty">No hay fechas próximas.</div>}</section>
    </div><div>
      <section className="panel financialSnapshot"><div className="panelHead"><div><h2>Panorama financiero</h2><p className="soft">Disponible frente a compromisos, sin duplicidades</p></div><button onClick={() => go("finance")}>Abrir finanzas →</button></div><span>Saldo líquido</span><strong>{money(data.finance.summary.liquidMinor)}</strong><div className="snapshotBars"><div><i style={{ width: `${data.finance.summary.liquidMinor ? Math.min(100, commitments / Math.max(1, data.finance.summary.liquidMinor) * 100) : 0}%` }} /></div><p><span>Comprometido <b>{money(commitments)}</b></span><span>Sin comprometer <b className={data.finance.summary.uncommittedMinor < 0 ? "negative" : "positive"}>{money(data.finance.summary.uncommittedMinor)}</b></span></p></div><div className="financeBreakdown"><span>Presupuesto <b>{money(data.finance.summary.budgetRemainingMinor)}</b></span><span>Reservas de otros meses <b>{money(data.finance.summary.obligationReservedMinor)}</b></span><span>Metas <b>{money(data.finance.summary.goalReservedMinor)}</b></span><span>Colchón <b>{money(data.finance.summary.safetyBufferMinor)}</b></span></div></section>
      <section className="panel"><div className="panelHead"><div><h2>Metas en curso</h2><p className="soft">Reservas para decisiones futuras</p></div><button onClick={() => go("finance")}>Gestionar →</button></div>{goals.length ? goals.map((x) => { const pctGoal = x.targetMinor ? x.reservedMinor / x.targetMinor * 100 : 0; return <div className="summaryGoal" key={x.id}><div><b>{x.title}</b><span>{money(x.reservedMinor)} de {money(x.targetMinor)}</span></div><div className="progress"><span style={{ width: `${Math.min(100, pctGoal)}%` }} /></div></div>; }) : <div className="empty compactEmpty">Aún no hay metas de ahorro.</div>}</section>
    </div></div>
  </>;
}

function TasksView({ data, tasks, query, setQuery, filter, setFilter, showDone, setShowDone, expanded, setExpanded, openTask, beginCompletion, setEditor, act, onOpenProjects }: { data: AppData; tasks: Task[]; query: string; setQuery: (x: string) => void; filter: string; setFilter: (x: string) => void; showDone: boolean; setShowDone: (x: boolean) => void; expanded: Record<string, boolean>; setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>; openTask: (x: Task) => void; beginCompletion: (x: Task) => void; setEditor: React.Dispatch<React.SetStateAction<{ task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string } | null>>; act: ActionFn; onOpenProjects: () => void }) {
  const children = (id: string | null) => sortTasks(tasks.filter((x) => x.parentId === id), data.sort);
  const textMatches = (t: Task) => !query || [t.title, t.description, t.owner, t.risk, ...t.tags].join(" ").toLowerCase().includes(query.toLowerCase());
  const statusMatches = (t: Task) => filter === "all" || filter === "open" && !t.done || filter === "done" && t.done || filter === "late" && !t.done && !!t.dueDate && t.dueDate < localToday();
  const branchMatches = (t: Task): boolean => textMatches(t) || children(t.id).some(branchMatches);
  const move = async (t: Task, delta: number) => { const siblings = children(t.parentId), index = siblings.findIndex((x) => x.id === t.id); if (index + delta < 0 || index + delta >= siblings.length) return; [siblings[index], siblings[index + delta]] = [siblings[index + delta], siblings[index]]; await act("reorder", { ids: siblings.map((x) => x.id) }); };
  const roots = children(null).filter((x) => branchMatches(x) && (filter === "all" || statusMatches(x) || children(x.id).some(statusMatches)) && (showDone || !x.done || children(x.id).some((z) => !z.done)));
  const pendingCount = tasks.filter((x) => !x.done).length;
  const completedCount = tasks.filter((x) => x.done).length;
  const overdueCount = tasks.filter((x) => !x.done && x.dueDate && x.dueDate < localToday()).length;
  const Tree = ({ value, depth = 0 }: { value: Task; depth?: number }) => { const kids = children(value.id).filter((x) => branchMatches(x) && (showDone || !x.done)), open = !!expanded[value.id] || !!query; if (!textMatches(value) && !kids.length) return null; return <div className="tree"><TaskLine value={value} depth={depth} kids={kids} dateIssues={taskDateIssuesForTask(value, tasks)} open={open} area={data.areas.find((x) => x.id === value.areaId)} project={data.projects.find((x) => x.id === value.projectId)} toggle={() => setExpanded((x) => ({ ...x, [value.id]: !open }))} openTask={openTask} complete={() => beginCompletion(value)} add={() => setEditor({ parentId: value.id })} edit={() => setEditor({ task: value })} up={() => move(value, -1)} down={() => move(value, 1)} spendMinor={data.finance.taskSpend[value.id] || 0} />{open && kids.map((x) => <Tree value={x} depth={depth + 1} key={x.id} />)}</div>; };
  const addQuick = async (title: string) => { await act("createTask", { title, priority: "P", effort: "baja" }); };
  return <div className="taskWorkspace">
    <section className="taskOverview">
      <div className="taskOverviewHeading"><div><b>Tu espacio de trabajo</b><small>Una vista clara de tus prioridades y próximos pasos.</small></div><div className="taskOverviewActions"><button className="taskContextButton" onClick={onOpenProjects}><Icon name="folder" size={15} />Áreas y proyectos</button><span>{tasks.length} {tasks.length === 1 ? "tarea" : "tareas"}</span></div></div>
      <div className="taskStats">
        <div className="taskStat pending"><i><Icon name="check" size={15} /></i><span><small>Pendientes</small><b>{pendingCount}</b></span></div>
        <div className="taskStat late"><i><Icon name="clock" size={15} /></i><span><small>Vencidas</small><b>{overdueCount}</b></span></div>
        <div className="taskStat completed"><i><Icon name="check" size={15} /></i><span><small>Completadas</small><b>{completedCount}</b></span></div>
      </div>
    </section>
    <section className="taskFilterPanel">
      <div className="taskSectionHeading"><div><b>Buscar y organizar</b><small>Filtra por estado o encuentra una tarea rápidamente.</small></div><span>{roots.length} {roots.length === 1 ? "grupo" : "grupos"}</span></div>
      <div className="toolbar"><label className="taskSearch"><Icon name="search" size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por tarea, responsable o etiqueta…" /></label><select aria-label="Filtrar tareas por estado" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="open">Pendientes</option><option value="all">Todas</option><option value="done">Completadas</option><option value="late">Vencidas</option></select><select aria-label="Ordenar tareas" value={data.sort} onChange={(e) => act("workspace", { budgetLimit: data.budgetLimit, sort: e.target.value })}><option value="manual">Orden personalizado</option><option value="priority">Por prioridad</option><option value="effort">Más fáciles primero</option></select><button className={`doneToggle ${showDone ? "on" : ""}`} aria-pressed={showDone} onClick={() => setShowDone(!showDone)}><span>{showDone ? "✓" : ""}</span>Mostrar completadas</button></div>
    </section>
    <QuickTask add={addQuick} advanced={() => setEditor({})} />
    <section className="taskListSection"><div className="taskListHeading"><div><b>Lista de tareas</b><small>Abre una tarea para ver sus detalles y subtareas.</small></div><span>{roots.length} principales</span></div>
      <div className="tasklist">{roots.length ? roots.map((x) => <Tree value={x} key={x.id} />) : <div className="empty taskEmpty"><span><Icon name="check" size={19} /></span><b>No encontramos tareas con estos filtros</b><small>Prueba otro estado o ajusta tu búsqueda.</small></div>}</div>
      <p className="notice taskNotice"><Icon name="info" size={15} /><span>Las subtareas comienzan contraídas. Usa el control de despliegue o abre una tarea para recorrer su estructura y bitácora.</span></p>
    </section>
  </div>;
}

function QuickTask({ add, advanced }: { add: (title: string) => Promise<void>; advanced: () => void }) {
  const [title, setTitle] = useState("");
  const save = async () => { if (!title.trim()) return; await add(title.trim()); setTitle(""); };
  return <div className="quick taskQuick"><div className="taskQuickCopy"><b>Captura rápida</b><small>Anota la tarea y agrega los detalles cuando quieras.</small></div><input aria-label="Nombre de la nueva tarea" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} placeholder="¿Qué necesitas hacer?" /><button onClick={advanced}>Más opciones</button><button className="primary taskAddButton" disabled={!title.trim()} onClick={save}><Icon name="plus" size={15} />Agregar</button></div>;
}

function TaskLine({ value, depth, kids, dateIssues, open, area, project, toggle, openTask, complete, add, edit, up, down, spendMinor }: { value: Task; depth: number; kids: Task[]; dateIssues: Array<{ message: string }>; open: boolean; area?: Area; project?: Project; toggle: () => void; openTask: (t: Task) => void; complete: () => void; add: () => void; edit: () => void; up: () => void; down: () => void; spendMinor: number }) {
  const late = !value.done && !!value.dueDate && value.dueDate < localToday();
  const dateIssueTitle = dateIssues.length ? `Discrepancias de fechas:\n${dateIssues.map((issue) => `• ${issue.message}`).join("\n")}` : "";
  return <div className={`task ${depth ? "subtaskLine" : "parentTaskLine"} ${value.done ? "done" : ""}`} style={{ paddingLeft: depth ? 8 : 10 }}>
    {kids.length ? <button className="expander" aria-label={`${open ? "Contraer" : "Expandir"} subtareas de ${value.title}`} onClick={toggle}><Chevron open={open} /></button> : <span className="expander emptyExpander" />}
    <input type="checkbox" aria-label={`Completar ${value.title}`} checked={value.done} onChange={complete} />
    <button className="taskName" onClick={() => openTask(value)}><span className="taskTitleRow"><span className="taskTitleText">{value.title}</span></span><small><Pill tone={value.done ? "success" : "blue"}>{value.done ? "Hecha" : value.priority}</Pill>{value.effort === "baja" ? "Fácil" : value.effort === "media" ? "Media" : "Compleja"}{kids.length ? ` · ${kids.filter((x) => x.done).length}/${kids.length} subtareas` : ""}{value.scheduledDate ? ` · ${value.scheduledStartTime ? `${value.scheduledStartTime} · ` : ""}${dateLabel(value.scheduledDate)}` : value.dueDate ? ` · ${late ? "Vencida" : `Límite ${dateLabel(value.dueDate)}`}` : ""}{spendMinor ? ` · Gastado ${money(spendMinor)}` : ""}</small>{(area || project) && <span className="taskContexts">{area && <span className="contextBadge areaContext"><i style={{ background: area.color }} />{area.name}</span>}{project && <span className="contextBadge projectContext"><Icon name="folder" size={11} />{project.name}</span>}</span>}</button>{dateIssues.length > 0 && <span className="taskDateWarning" tabIndex={0} role="img" aria-label={`${dateIssues.length} discrepancia${dateIssues.length === 1 ? "" : "s"} de fechas`} title={dateIssueTitle} data-tooltip={dateIssueTitle}><Icon name="alertTriangle" size={15} /></span>}
    <div className="taskButtons"><button title="Subir" aria-label={`Subir ${value.title}`} onClick={up}><Icon name="arrowUp" size={15} /></button><button title="Bajar" aria-label={`Bajar ${value.title}`} onClick={down}><Icon name="arrowDown" size={15} /></button><button title="Añadir subtarea" aria-label={`Añadir subtarea a ${value.title}`} onClick={add}><Icon name="plus" size={16} /></button><button title="Editar" aria-label={`Editar ${value.title}`} onClick={edit}><Icon name="pencil" size={15} /></button></div>
  </div>;
}

function TaskDetail({ value, data, act, trail, goBack, openChild, close, edit, addChild, complete, duplicate, remove, addNote, deleteNote, goFinance }: { value: Task; data: AppData; act: ActionFn; trail: string[]; goBack: () => void; openChild: (task: Task) => void; close: () => void; edit: () => void; addChild: () => void; complete: () => void; duplicate: () => void; remove: () => void; addNote: (text: string) => Promise<void>; deleteNote: (id: string) => void; goFinance: () => void }) {
  const kids = sortTasks(data.tasks.filter((x) => x.parentId === value.id && !x.archived), data.sort);
  const notes = data.notes.filter((x) => x.taskId === value.id);
  const legacy = data.movements.filter((x) => x.taskId === value.id).reduce((s, x) => s + x.amount, value.actual || 0);
  const actualMinor = data.finance.taskSpend[value.id] || 0;
  const pendingEstimateMinor = value.estimatedExpenseMinor === null ? null : Math.max(0, value.estimatedExpenseMinor - actualMinor);
  const expenseCategory = data.finance.categories.find((item) => item.id === value.expenseCategoryId);
  const expenseConcept = data.finance.concepts.find((item) => item.id === value.expenseConceptId);
  const financialLinks = data.finance.taskBudgetAllocations.filter((item) => item.taskId === value.id);
  const [adjustBudgetOpen, setAdjustBudgetOpen] = useState(false);
  const area = data.areas.find((x) => x.id === value.areaId), project = data.projects.find((x) => x.id === value.projectId);
  const [note, setNote] = useState("");
  return <><Modal title={value.title} onClose={close} wide><div className="taskDetail">
    {trail.length > 0 && <button className="back" onClick={goBack}>← Tarea madre: {data.tasks.find((item) => item.id === trail[trail.length - 1])?.title || "volver"}</button>}
    <div className="detailMeta"><Pill tone={value.done ? "success" : "blue"}>{value.done ? "Hecha" : value.priority}</Pill><span>{value.effort === "baja" ? "Fácil" : value.effort === "media" ? "Media" : "Compleja"}</span>{area && <span>Área: {area.name}</span>}{project && <span>Proyecto: {project.name}</span>}<span>Actualizada: {dateLabel(value.updatedAt)}</span></div>
    {value.description && <p className="detailDescription">{value.description}</p>}
    <div className="detailActions"><button onClick={edit}>Editar</button><button onClick={addChild}>Añadir subtarea</button><button className={value.done ? "" : "completeAction"} onClick={complete}>{value.done ? "Reabrir" : "✓ Marcar como hecha"}</button><button onClick={duplicate}>Duplicar</button><button className="danger" onClick={remove}>Eliminar</button></div>
    <div className="scheduleSummary"><span><b>Inicio</b>{dateLabel(value.startDate)}</span><span><b>Fecha para hacerla</b>{dateLabel(value.scheduledDate)}{value.scheduledStartTime && <small>{value.scheduledStartTime}{value.scheduledEndTime ? `–${value.scheduledEndTime}` : ""}</small>}</span><span><b>Fecha límite</b>{dateLabel(value.dueDate)}</span></div>
    <div className="taskFinance"><div><span>Estimado operativo</span><b>{legacyMoney(value.estimate)}</b></div><div><span>Estimado total de gasto</span><b>{value.estimatedExpenseMinor === null ? "—" : money(value.estimatedExpenseMinor)}</b></div><div><span>Gasto ejecutado</span><b>{money(actualMinor)}</b></div><div><span>Saldo estimado</span><b>{pendingEstimateMinor === null ? "—" : money(pendingEstimateMinor)}</b></div><div><span>Histórico anterior</span><b>{legacyMoney(legacy || null)}</b></div><button onClick={goFinance}>Registrar gasto →</button></div>
    {(value.estimatedExpenseMinor !== null || value.expenseAdjustmentPending) && <section className="taskFinancialPlan"><div className="panelHead"><div><h3>Planificación financiera</h3><p className="soft">El estimado y la ejecución se relacionan solo con esta tarea; las subtareas mantienen sus propios importes.</p></div></div><div className="detailMeta"><span>Partida: {expenseCategory?.name || "Por definir"}</span><span>Concepto: {expenseConcept?.concept || "Por definir"}</span><span>Mes programado: {value.scheduledDate ? value.scheduledDate.slice(0,7) : "Sin mes"}</span></div>{financialLinks.length > 0 && <div className="taskMonthlyAllocations">{financialLinks.map((link) => { const budget=data.finance.budgetAllocations.find((item)=>item.id===link.budgetId); const firstInMonth=financialLinks.find((candidate)=>candidate.month===link.month)?.id===link.id; const spend=data.finance.taskSpendByMonth[`${value.id}|${link.month}`]||0; return <div key={link.id}><span><b>{link.month}</b><small>{budget?.concept || "Asignación"} · {expenseCategory?.name || "Partida"}</small></span><strong>{money(link.amountMinor)} asignado<small>{firstInMonth ? `${money(spend)} ejecutado en el mes` : "Ejecución indicada en la primera asignación del mes"}</small></strong></div>; })}</div>}{value.expenseAdjustmentPending && <div className="warningBox"><b>Las asignaciones necesitan revisión</b><span>{value.done || value.archived ? "La tarea está completada o archivada. Revisa cualquier porción presupuestaria que exceda el gasto real; las asignaciones y movimientos permanecen intactos hasta que confirmes el ajuste." : "El mes, concepto, partida o estimado cambió. Las asignaciones anteriores siguen intactas hasta que confirmes el ajuste."}</span><button type="button" onClick={() => setAdjustBudgetOpen(true)}>Revisar asignaciones y remanentes</button></div>}</section>}
    {legacy > 0 && <p className="legacyNotice">El importe histórico se conserva para consulta, pero no se suma al gasto financiero nuevo para evitar duplicidades.</p>}
    {value.risk && <div className="risk"><b>Riesgo o bloqueo</b><span>{value.risk}</span></div>}
    <section className="modalChildren"><h3>Subtareas ({kids.length})</h3>{kids.length ? kids.map((x) => <button className="modalChild" key={x.id} onClick={() => openChild(x)}><span>{x.done ? "✓" : "○"}</span><b>{x.title}</b><small>{x.priority} · {x.effort === "baja" ? "Fácil" : x.effort === "media" ? "Media" : "Compleja"}{data.finance.taskSpend[x.id] ? ` · ${money(data.finance.taskSpend[x.id])}` : ""}</small><i>›</i></button>) : <p className="soft">No tiene subtareas.</p>}</section>
    <section className="log"><h3>Bitácora</h3>{notes.length ? notes.map((x) => <div className="note" key={x.id}><i /><div><b>{dateLabel(x.createdAt)} · {x.author || "Usuario"}</b><p>{x.text}</p></div><button className="iconDanger" onClick={() => deleteNote(x.id)}>×</button></div>) : <p className="soft">Todavía no hay novedades registradas.</p>}<form className="noteForm" onSubmit={async (e) => { e.preventDefault(); if (!note.trim()) return; await addNote(note); setNote(""); }}><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Registrar una novedad, decisión o bloqueo…" /><button className="primary">Añadir nota</button></form></section>
  </div></Modal>{adjustBudgetOpen && <TaskBudgetAdjustmentModal task={value} data={data} act={act} close={() => setAdjustBudgetOpen(false)} />}</>;
}

function TaskBudgetAdjustmentModal({ task, data, act, close }: { task: Task; data: AppData; act: ActionFn; close: () => void }) {
  const links = data.finance.taskBudgetAllocations.filter((item) => item.taskId === task.id);
  const scheduledMonth = task.scheduledDate ? task.scheduledDate.slice(0, 7) : null;
  const isStale = (link: typeof links[number]) => link.month !== scheduledMonth || link.categoryId !== task.expenseCategoryId || link.conceptId !== task.expenseConceptId;
  const staleCounts = new Map<string, number>();
  for (const link of links) if (isStale(link)) staleCounts.set(link.month, (staleCounts.get(link.month) || 0) + 1);
  const linksPerMonth = new Map<string, number>();
  for (const link of links) linksPerMonth.set(link.month, (linksPerMonth.get(link.month) || 0) + 1);
  const spendForMonth = (month: string) => data.finance.taskSpendByMonth[`${task.id}|${month}`] || 0;
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(links.map((link) => {
    const uniqueMonthLink = linksPerMonth.get(link.month) === 1;
    const staleSingleLink = isStale(link) && staleCounts.get(link.month) === 1 && uniqueMonthLink;
    const closedTaskSingleLink = (task.done || task.archived) && uniqueMonthLink;
    const suggested = staleSingleLink || closedTaskSingleLink ? spendForMonth(link.month) : link.amountMinor;
    return [link.id, String(suggested / 100)];
  })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const proposed = (linkId: string) => Math.round((Number(amounts[linkId]) || 0) * 100);
  const totalProposed = links.reduce((sum, link) => sum + proposed(link.id), 0);
  const totalSpent = data.finance.taskSpend[task.id] || 0;
  const monthlyProposed = new Map<string, number>();
  for (const link of links) monthlyProposed.set(link.month, (monthlyProposed.get(link.month) || 0) + proposed(link.id));
  const monthValid = [...monthlyProposed].every(([month, amount]) => amount >= spendForMonth(month));
  const totalValid = task.estimatedExpenseMinor !== null && totalProposed >= totalSpent && totalProposed <= task.estimatedExpenseMinor;
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError("");
    try { await act("finance.task_budget.adjust", { taskId: task.id, adjustments: links.map((link) => ({ allocationId: link.id, amountMinor: proposed(link.id) })) }); close(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudieron ajustar las asignaciones"); setSaving(false); }
  };
  return <Modal title="Revisar presupuesto de la tarea" onClose={close} wide><form className="form" onSubmit={submit}><div className="infoBox"><b>{task.title} · {scheduledMonth || "sin mes programado"}</b><span>Estimado total {task.estimatedExpenseMinor === null ? "—" : money(task.estimatedExpenseMinor)} · ejecutado confirmado {money(totalSpent)}</span><small>El ajuste cambia solo la porción de esta tarea. Las porciones de otras tareas en una asignación compartida permanecen iguales. Puedes fijar una asignación de un mes a lo efectivamente gastado allí; los movimientos no cambian.</small></div>{links.map((link) => { const budget = data.finance.budgetAllocations.find((item) => item.id === link.budgetId); const currentTotal = budget?.assignedMinor || 0; const otherTaskPortions = data.finance.taskBudgetAllocations.filter((item) => item.budgetId === link.budgetId && item.taskId !== task.id).reduce((sum, item) => sum + item.amountMinor, 0); const newTotal = currentTotal - link.amountMinor + proposed(link.id); const stale = isStale(link); return <div className="taskAllocationReview" key={link.id}><div><b>{link.month} · {budget?.concept || "Asignación"}</b><small>{money(link.amountMinor)} asignado a esta tarea · {money(spendForMonth(link.month))} ejecutado en ese mes{stale ? " · asignación anterior a la planificación actual" : ""}</small></div><label>Porción nueva RD$<input type="number" min="0" step="0.01" value={amounts[link.id]} onChange={(event) => setAmounts((current) => ({ ...current, [link.id]: event.target.value }))} /></label><div className="infoBox"><b>Presupuesto total: {money(currentTotal)} → {money(newTotal)}</b><span>Otras tareas conservadas: {money(otherTaskPortions)}</span></div></div>; })}<div className="infoBox"><b>Resumen propuesto</b><span>Asignaciones de esta tarea: {money(totalProposed)} · gasto confirmado: {money(totalSpent)} · estimado total: {task.estimatedExpenseMinor === null ? "—" : money(task.estimatedExpenseMinor)}.</span><small>{monthValid ? "Ningún mes quedará por debajo de los gastos vinculados." : "Aumenta la porción de cada mes para cubrir al menos el gasto confirmado de ese mes."} {totalValid ? "El total queda dentro del estimado y cubre el gasto ejecutado." : "El total debe cubrir el gasto ejecutado y no superar el estimado."}</small></div>{error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving || !monthValid || !totalValid}>{saving ? "Aplicando…" : "Confirmar estos ajustes"}</button></div></form></Modal>;
}

function TaskEditor({ value, data, close, save }: { value: { task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string }; data: AppData; close: () => void; save: (payload: Record<string, unknown>) => Promise<void> }) {
  const t = value.task;
  const parentId = t?.parentId ?? value.parentId ?? null;
  const parentTask = parentId ? data.tasks.find((item) => item.id === parentId) : undefined;
  const directChildren = t ? data.tasks.filter((item) => item.parentId === t.id && !item.archived) : [];
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [f, setF] = useState({ title: t?.title || "", priority: t?.priority || "P", effort: t?.effort || "baja", description: t?.description || "", owner: t?.owner || "", areaId: t?.areaId || parentTask?.areaId || "", projectId: t?.projectId || parentTask?.projectId || "", startDate: t?.startDate || "", scheduledDate: t?.scheduledDate || value.scheduledDate || "", scheduledStartTime: t?.scheduledStartTime || "", scheduledEndTime: t?.scheduledEndTime || "", dueDate: t?.dueDate || "", estimate: t?.estimate?.toString() || "", estimatedExpense: t?.estimatedExpenseMinor == null ? "" : String(t.estimatedExpenseMinor / 100), expenseCategoryId: t?.expenseCategoryId || "", expenseConceptId: t?.expenseConceptId || "", risk: t?.risk || "", tags: t?.tags.join(", ") || "" });
  const change = (field: keyof typeof f, next: string) => { setFormError(""); setF((current) => ({ ...current, [field]: next })); };
  const latest = (...dates: string[]) => dates.filter(Boolean).sort().at(-1) || undefined;
  const earliest = (...dates: string[]) => dates.filter(Boolean).sort()[0] || undefined;
  const descendantsDates = directChildren.flatMap((child) => [child.startDate, child.scheduledDate, child.dueDate]);
  const startMin = parentTask?.startDate || undefined;
  const startMax = earliest(f.scheduledDate, f.dueDate, ...descendantsDates, parentTask?.scheduledDate || "", parentTask?.dueDate || "");
  const scheduledMin = latest(f.startDate, parentTask?.startDate || "", ...directChildren.flatMap((child) => [child.startDate, child.scheduledDate]));
  const scheduledMax = earliest(f.dueDate, parentTask?.scheduledDate || "", parentTask?.dueDate || "");
  const dueMin = latest(f.startDate, f.scheduledDate, parentTask?.startDate || "", ...descendantsDates);
  const dueMax = parentTask?.dueDate || undefined;
  const expenseCategories = data.finance.categories.filter((item) => item.kind === "expense");
  const relatedExpenseConcepts = data.finance.concepts.filter((concept) => concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === f.expenseCategoryId && relation.conceptId === concept.id));
  const financialReady = data.finance.settings.schemaV18Ready === true;
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget).entries()); setSaving(true); setFormError(""); try { await save({ ...fields, parentId, tags: String(fields.tags || "").split(",").map((x) => x.trim()).filter(Boolean), ...(financialReady ? { estimatedExpenseMinor: f.estimatedExpense === "" ? null : Math.round(Number(f.estimatedExpense) * 100), expenseCategoryId: f.expenseCategoryId || null, expenseConceptId: f.expenseConceptId || null } : {}) }); } catch (error) { setFormError(error instanceof Error ? error.message : "No se pudo guardar la tarea"); } finally { setSaving(false); } };
  return <Modal title={t ? "Editar tarea" : value.parentId ? "Nueva subtarea" : "Nueva tarea"} onClose={close} wide><form className="form" onSubmit={submit}>
    <label>Nombre de la tarea*<input name="title" required autoFocus value={f.title} onChange={(e) => change("title", e.target.value)} /></label>
    <div className="formgrid"><label>Prioridad<select name="priority" value={f.priority} onChange={(e) => change("priority", e.target.value)}>{priorities.map((x) => <option key={x}>{x}</option>)}</select></label><label>Complejidad<select name="effort" value={f.effort} onChange={(e) => change("effort", e.target.value)}><option value="baja">Fácil</option><option value="media">Media</option><option value="alta">Compleja</option></select></label></div>
    <div className="formgrid"><label>Área<select name="areaId" value={f.areaId} onChange={(e) => change("areaId", e.target.value)}><option value="">Sin área</option>{data.areas.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Proyecto<select name="projectId" value={f.projectId} onChange={(e) => change("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>
    <label>Descripción<textarea name="description" value={f.description} onChange={(e) => change("description", e.target.value)} /></label>
    <div className="formgrid"><label>Inicio planificado<input name="startDate" type="date" min={startMin} max={startMax} value={f.startDate} onChange={(e) => change("startDate", e.target.value)} /></label><label>Fecha para hacerla<input name="scheduledDate" type="date" min={scheduledMin} max={scheduledMax} value={f.scheduledDate} onChange={(e) => change("scheduledDate", e.target.value)} /></label><label>Hora de inicio<input name="scheduledStartTime" type="time" value={f.scheduledStartTime} onChange={(e) => change("scheduledStartTime", e.target.value)} /></label><label>Hora final<input name="scheduledEndTime" type="time" min={f.scheduledStartTime || undefined} value={f.scheduledEndTime} onChange={(e) => change("scheduledEndTime", e.target.value)} /></label><label>Fecha límite<input name="dueDate" type="date" min={dueMin} max={dueMax} value={f.dueDate} onChange={(e) => change("dueDate", e.target.value)} /></label><label>Responsable<input name="owner" value={f.owner} onChange={(e) => change("owner", e.target.value)} /></label></div>
    <p className="taskDateGuidance">Las fechas de las subtareas deben quedar dentro del período de su tarea madre. Al ajustar una tarea madre, sus fechas también deben abarcar las fechas planificadas de sus subtareas.</p>
    <div className="formgrid"><label>Estimado operativo RD$<input name="estimate" type="number" min="0" step="0.01" value={f.estimate} onChange={(e) => change("estimate", e.target.value)} /></label><label>Etiquetas<input name="tags" value={f.tags} onChange={(e) => change("tags", e.target.value)} placeholder="hogar, compra, urgente" /></label></div>
    <section className="taskExpensePlanning"><div><h3>Planificación financiera</h3><p className="soft">El estimado total se compara con los gastos confirmados vinculados a esta tarea.</p></div>{financialReady ? <><label>Estimado total de gasto RD$<input type="number" min="0" step="0.01" value={f.estimatedExpense} onChange={(e) => change("estimatedExpense", e.target.value)} placeholder="Sin estimado" /></label><div className="formgrid"><label>Partida<select value={f.expenseCategoryId} onChange={(e) => { const next=e.target.value; setF((current)=>({ ...current, expenseCategoryId:next, expenseConceptId:data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===next&&relation.conceptId===current.expenseConceptId)?current.expenseConceptId:"" })); }}><option value="">Por definir</option>{expenseCategories.map((item)=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Concepto<select value={f.expenseConceptId} onChange={(e) => change("expenseConceptId",e.target.value)}><option value="">Por definir</option>{relatedExpenseConcepts.map((item)=><option value={item.id} key={item.id}>{item.concept}</option>)}</select></label></div>{f.expenseCategoryId && !relatedExpenseConcepts.length && <p className="soft">Relaciona un concepto activo con esta partida desde Finanzas → Presupuesto → Gestionar conceptos.</p>}<div className="infoBox"><b>No se incorpora automáticamente al presupuesto</b><span>La previsión aparecerá en el mes de la tarea. Desde Finanzas → Presupuesto puedes incorporar manualmente una parte, elegir el mes y conservar el resto como pendiente.</span><small>Los movimientos confirmados vinculados a esta tarea no se editan al cambiar el estimado. El estimado no puede quedar por debajo del gasto real.</small></div></> : <div className="warningBox"><b>Planificación financiera no disponible todavía</b><span>Se habilitará al instalar el esquema v18 autorizado.</span></div>}</section>
    <label>Riesgo o bloqueo<textarea name="risk" value={f.risk} onChange={(e) => change("risk", e.target.value)} /></label>
    {formError && <p className="taskDateFormError" role="alert">{formError}</p>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar tarea"}</button></div>
  </form></Modal>;
}

function CompleteTask({ value, data, close, save }: { value: Task; data: AppData; close: () => void; save: (date: string) => Promise<void> }) {
  const earliest = latestChildCompletionDate(value.id, data.tasks);
  const created = value.createdAt?.slice(0, 10) || "";
  const minDate = [created, earliest].filter(Boolean).sort().at(-1) || "";
  const [date, setDate] = useState([localToday(), minDate].sort().at(-1) || localToday());
  return <Modal title="Marcar como hecha" onClose={close}><form className="form" onSubmit={(e) => { e.preventDefault(); save(date); }}><p className="soft">Indica cuándo completaste “{value.title}”. La fecha no puede ser anterior a su creación ni a la finalización de sus subtareas.</p><label>Fecha de finalización<input required type="date" min={minDate} max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} /></label><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Confirmar</button></div></form></Modal>;
}
