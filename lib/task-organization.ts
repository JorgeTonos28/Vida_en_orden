import type { Task } from "./app-types.ts";

export type OrganizationMode = "strict" | "next_actions";
export type OrganizationField = "priority" | "due_date" | "scheduled_date" | "start_date" | "effort" | "estimated_cost" | "dependency_state" | "status" | "last_activity" | "direct_children" | "descendants_total" | "descendants_pending" | "descendants_executable" | "descendants_blocked" | "descendants_deferred" | "descendants_unknown" | "completion_progress" | "pending_workload" | "manual_order";
export type OrganizationLayer = { id: string; field: OrganizationField; active: boolean; direction: "asc" | "desc"; unknown: "first" | "last" | "separate" };
export type OrganizationFilter = { status: "open" | "done" | "all" | "late"; showCompleted: boolean; areaIds: string[]; projectIds: string[]; favoritesOnly: boolean };
export type OrganizationProfile = { id: string; name: string; layers: OrganizationLayer[]; filter: OrganizationFilter; horizonDays: number; viabilityOrder: Array<"executable" | "unknown" | "deferred" | "blocked" | "completed"> };
export type TaskOrganizationConfig = {
  version: 1;
  activeMode: OrganizationMode;
  activeProfileId: Record<OrganizationMode, string>;
  profiles: Record<OrganizationMode, OrganizationProfile[]>;
  favorites: { areaIds: string[]; projectIds: string[] };
};

const fields = new Set<OrganizationField>(["priority", "due_date", "scheduled_date", "start_date", "effort", "estimated_cost", "dependency_state", "status", "last_activity", "direct_children", "descendants_total", "descendants_pending", "descendants_executable", "descendants_blocked", "descendants_deferred", "descendants_unknown", "completion_progress", "pending_workload", "manual_order"]);
const defaultFilter = (): OrganizationFilter => ({ status: "open", showCompleted: true, areaIds: [], projectIds: [], favoritesOnly: false });
const layer = (field: OrganizationField, direction: OrganizationLayer["direction"] = "asc", active = true): OrganizationLayer => ({ id: `${field}-default-${direction}-${active ? "active" : "inactive"}`, field, active, direction, unknown: "last" });
const profile = (id: string, name: string, layers: OrganizationLayer[], horizonDays = 14): OrganizationProfile => ({ id, name, layers, filter: defaultFilter(), horizonDays, viabilityOrder: ["executable", "unknown", "deferred", "blocked", "completed"] });
export function defaultTaskOrganizationConfig(): TaskOrganizationConfig {
  const strict = profile("strict-default", "Prioridad estricta", [layer("priority"), layer("due_date"), layer("scheduled_date", "asc", false), layer("manual_order")]);
  const strictManual = profile("strict-manual", "Manual", [layer("manual_order")]);
  const next = profile("next-default", "Próximas acciones", [layer("priority"), layer("due_date"), layer("effort"), layer("descendants_executable", "desc"), layer("pending_workload"), layer("estimated_cost", "asc", false)]);
  const quick = profile("next-quick", "Acciones rápidas", [layer("effort"), layer("priority"), layer("due_date"), layer("manual_order")]);
  return { version: 1, activeMode: "strict", activeProfileId: { strict: strict.id, next_actions: next.id }, profiles: { strict: [strict, strictManual], next_actions: [next, quick] }, favorites: { areaIds: [], projectIds: [] } };
}

const cleanId = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 160 ? value : "";
function normalizeFilter(value: unknown): OrganizationFilter {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const ids = (input: unknown) => [...new Set(Array.isArray(input) ? input.map(cleanId).filter(Boolean) : [])].slice(0, 250);
  return { status: item.status === "done" || item.status === "all" || item.status === "late" ? item.status : "open", showCompleted: item.showCompleted !== false, areaIds: ids(item.areaIds), projectIds: ids(item.projectIds), favoritesOnly: item.favoritesOnly === true };
}
function normalizeLayer(value: unknown): OrganizationLayer | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (!fields.has(item.field as OrganizationField)) return null;
  return { id: cleanId(item.id) || crypto.randomUUID(), field: item.field as OrganizationField, active: item.active !== false, direction: item.direction === "desc" ? "desc" : "asc", unknown: item.unknown === "first" || item.unknown === "separate" ? item.unknown : "last" };
}
function normalizeProfile(value: unknown, mode: OrganizationMode, index: number): OrganizationProfile | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const name = typeof item.name === "string" ? item.name.trim().slice(0, 80) : "";
  if (!name) return null;
  const layers = Array.isArray(item.layers) ? item.layers.map(normalizeLayer).filter((entry): entry is OrganizationLayer => !!entry).slice(0, 20) : [];
  const viability = Array.isArray(item.viabilityOrder) ? item.viabilityOrder.filter((entry): entry is OrganizationProfile["viabilityOrder"][number] => ["executable", "unknown", "deferred", "blocked", "completed"].includes(String(entry))) : [];
  const defaultValue = defaultTaskOrganizationConfig().profiles[mode][0];
  return { id: cleanId(item.id) || `${mode}-profile-${index + 1}`, name, layers, filter: normalizeFilter(item.filter), horizonDays: Number.isInteger(item.horizonDays) ? Math.max(0, Math.min(365, Number(item.horizonDays))) : defaultValue.horizonDays, viabilityOrder: [...new Set(viability)].length === 5 ? [...new Set(viability)] : defaultValue.viabilityOrder };
}
export function normalizeTaskOrganizationConfig(value: unknown): TaskOrganizationConfig {
  const fallback = defaultTaskOrganizationConfig();
  if (!value || typeof value !== "object") return fallback;
  const item = value as Record<string, unknown>;
  const rawProfiles = item.profiles && typeof item.profiles === "object" ? item.profiles as Record<string, unknown> : {};
  const profiles = {} as TaskOrganizationConfig["profiles"];
  for (const mode of ["strict", "next_actions"] as const) {
    const raw = Array.isArray(rawProfiles[mode]) ? (rawProfiles[mode] as unknown[]).map((entry, index) => normalizeProfile(entry, mode, index)).filter((entry): entry is OrganizationProfile => !!entry).slice(0, 20) : [];
    profiles[mode] = raw.length ? raw : fallback.profiles[mode];
  }
  const rawActive = item.activeProfileId && typeof item.activeProfileId === "object" ? item.activeProfileId as Record<string, unknown> : {};
  const activeId = (mode: OrganizationMode) => profiles[mode].some((entry) => entry.id === rawActive[mode]) ? String(rawActive[mode]) : profiles[mode][0].id;
  const rawFavorites = item.favorites && typeof item.favorites === "object" ? item.favorites as Record<string, unknown> : {};
  const favorites = (input: unknown) => [...new Set(Array.isArray(input) ? input.map(cleanId).filter(Boolean) : [])].slice(0, 1000);
  return { version: 1, activeMode: item.activeMode === "next_actions" ? "next_actions" : "strict", activeProfileId: { strict: activeId("strict"), next_actions: activeId("next_actions") }, profiles, favorites: { areaIds: favorites(rawFavorites.areaIds), projectIds: favorites(rawFavorites.projectIds) } };
}

type TaskMetric = { task: Task; viability: "executable" | "unknown" | "deferred" | "blocked" | "completed"; reason: string; descendantCount: number; directChildCount: number; completedDescendantCount: number; pendingDescendantCount: number; executableDescendantCount: number; blockedDescendantCount: number; deferredDescendantCount: number; unknownDescendantCount: number; pendingWorkload: number };
const priorityRank = (value: string) => { const rank = ["P+++", "P++", "P+", "P", "NP++", "NP+", "NP"].indexOf(value); return rank < 0 ? null : rank; };
const effortRank = (value: string) => ({ baja: 1, media: 2, alta: 3 } as Record<string, number>)[value] ?? null;
const validDate = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) ? value : null;
function metricsFor(tasks: Task[], today: string, financialAvailable: boolean, horizonDays: number, costFactorActive: boolean) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const children = new Map<string | null, Task[]>();
  for (const task of tasks) { const list = children.get(task.parentId) || []; list.push(task); children.set(task.parentId, list); }
  const base = new Map<string, Pick<TaskMetric, "task" | "viability" | "reason">>();
  for (const task of tasks) {
    if (task.done || task.archived) { base.set(task.id, { task, viability: "completed", reason: "Tarea cerrada." }); continue; }
    const dependencies = task.dependencies || [];
    if (dependencies.some((id) => !byId.has(id))) { base.set(task.id, { task, viability: "blocked", reason: "Hay dependencias que no están disponibles." }); continue; }
    if (dependencies.some((id) => !byId.get(id)?.done)) { base.set(task.id, { task, viability: "blocked", reason: "Falta completar una dependencia." }); continue; }
    const start = validDate(task.startDate), scheduled = validDate(task.scheduledDate);
    const horizonDate = new Date(`${today}T12:00:00Z`); horizonDate.setUTCDate(horizonDate.getUTCDate() + horizonDays); const horizon = horizonDate.toISOString().slice(0, 10);
    if (start && start > today) { base.set(task.id, { task, viability: "deferred", reason: start > horizon ? `El inicio está más allá del horizonte de ${horizonDays} días (${start}).` : `No puede iniciarse antes de ${start}.` }); continue; }
    if (scheduled && scheduled > today) { base.set(task.id, { task, viability: "deferred", reason: scheduled > horizon ? `Está programada para ${scheduled}, más allá del horizonte de ${horizonDays} días.` : `Está programada para ${scheduled}; aún no es ejecutable hoy.` }); continue; }
    const missing = !effortRank(task.effort) || !validDate(task.startDate) && !validDate(task.scheduledDate) || (costFactorActive && (!financialAvailable || task.estimatedExpenseMinor == null));
    const late = validDate(task.dueDate) && task.dueDate < today;
    base.set(task.id, missing ? { task, viability: "unknown", reason: "Faltan datos de esfuerzo, inicio o programación, o del estimado financiero configurado para valorar la viabilidad." } : { task, viability: "executable", reason: late ? `Está vencida desde ${task.dueDate}, pero no tiene bloqueos conocidos y puede ejecutarse hoy.` : "No tiene dependencias pendientes ni bloqueos de fecha conocidos; esfuerzo y fechas requeridos están informados." });
  }
  const cache = new Map<string, TaskMetric>();
  const visit = (task: Task, path: Set<string>): TaskMetric => {
    const cached = cache.get(task.id); if (cached) return cached;
    if (path.has(task.id)) throw new Error("La jerarquía contiene un ciclo y no puede ordenarse.");
    const direct = children.get(task.id) || [], next = new Set(path).add(task.id), directMetrics = direct.map((child) => visit(child, next));
    const descendantCount = directMetrics.reduce((sum, entry) => sum + 1 + entry.descendantCount, 0);
    const completedDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "completed" ? 1 : 0) + entry.completedDescendantCount, 0);
    const pendingDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "completed" ? 0 : 1) + entry.pendingDescendantCount, 0);
    const executableDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "executable" ? 1 : 0) + entry.executableDescendantCount, 0);
    const blockedDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "blocked" ? 1 : 0) + entry.blockedDescendantCount, 0);
    const deferredDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "deferred" ? 1 : 0) + entry.deferredDescendantCount, 0);
    const unknownDescendantCount = directMetrics.reduce((sum, entry) => sum + (entry.viability === "unknown" ? 1 : 0) + entry.unknownDescendantCount, 0);
    const pendingWorkload = directMetrics.reduce((sum, entry) => sum + (entry.viability === "completed" ? 0 : 1) + entry.pendingWorkload, 0);
    const result = { ...base.get(task.id)!, directChildCount: direct.length, descendantCount, completedDescendantCount, pendingDescendantCount, executableDescendantCount, blockedDescendantCount, deferredDescendantCount, unknownDescendantCount, pendingWorkload };
    cache.set(task.id, result); return result;
  };
  return { byId, children, metric: (task: Task) => visit(task, new Set()) };
}

function fieldValue(metric: TaskMetric, field: OrganizationField, financialAvailable: boolean): number | string | null {
  const task = metric.task;
  switch (field) {
    case "priority": return priorityRank(task.priority);
    case "due_date": return validDate(task.dueDate);
    case "scheduled_date": return validDate(task.scheduledDate);
    case "start_date": return validDate(task.startDate);
    case "effort": return effortRank(task.effort);
    case "estimated_cost": return financialAvailable ? task.estimatedExpenseMinor : null;
    // `blocked` is assigned only when a dependency is missing or unfinished;
    // unknown dates or cost estimates do not change dependency ordering.
    case "dependency_state": return task.done ? 2 : metric.viability === "blocked" ? 1 : 0;
    case "status": return task.archived ? 2 : task.done ? 1 : 0;
    case "last_activity": return validDate(task.updatedAt.slice(0, 10));
    case "direct_children": return metric.directChildCount;
    case "descendants_total": return metric.descendantCount;
    case "descendants_pending": return metric.pendingDescendantCount;
    case "descendants_executable": return metric.executableDescendantCount;
    case "descendants_blocked": return metric.blockedDescendantCount;
    case "descendants_deferred": return metric.deferredDescendantCount;
    case "descendants_unknown": return metric.unknownDescendantCount;
    case "completion_progress": return metric.descendantCount ? metric.completedDescendantCount / metric.descendantCount : null;
    case "pending_workload": return metric.pendingWorkload;
    case "manual_order": return task.order;
  }
}
function compareValue(a: number | string, b: number | string) { return typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "es", { numeric: true }); }
function compareLayer(a: TaskMetric, b: TaskMetric, item: OrganizationLayer, financialAvailable: boolean): number {
  const av = fieldValue(a, item.field, financialAvailable), bv = fieldValue(b, item.field, financialAvailable);
  if (av === null || bv === null) {
    // “separate” keeps missing values in their own end group, then allows
    // later configured layers to order tasks within that group.
    if (av === null && bv === null) return 0;
    const unknownOrder = item.unknown === "first" ? -1 : 1;
    return av === null ? unknownOrder : -unknownOrder;
  }
  return compareValue(av, bv) * (item.direction === "desc" ? -1 : 1);
}
export type OrganizedTask = { task: Task; reason: string; metrics: Omit<TaskMetric, "task">; children: OrganizedTask[] };
export function organizationChildrenMap(tree: OrganizedTask[]) {
  const result = new Map<string | null, Task[]>();
  const visit = (items: OrganizedTask[], parentId: string | null) => {
    result.set(parentId, items.map((item) => item.task));
    for (const item of items) visit(item.children, item.task.id);
  };
  visit(tree, null);
  return result;
}
export function organizeTaskTree(input: { tasks: Task[]; profile: OrganizationProfile; mode: OrganizationMode; today: string; financialAvailable?: boolean }): OrganizedTask[] {
  const financialAvailable = input.financialAvailable === true;
  const ids = new Set(input.tasks.map((task) => task.id));
  if (ids.size !== input.tasks.length) throw new Error("La jerarquía contiene identificadores repetidos.");
  // Treat an unavailable parent as a root. The task list can intentionally
  // omit archived parents while keeping their active children visible.
  // Fail closed for disconnected cycles too; they must not silently disappear
  // just because no node in the cycle has a root ancestor.
  const parentById = new Map(input.tasks.map((task) => [task.id, task.parentId]));
  const effectiveParentById = new Map<string, string | null>();
  for (const task of input.tasks) {
    const seen = new Set<string>([task.id]); let parent = task.parentId;
    while (parent) {
      if (!ids.has(parent)) break;
      if (seen.has(parent)) throw new Error("La jerarquía contiene un ciclo y no puede ordenarse.");
      seen.add(parent);
      parent = parentById.get(parent) || null;
    }
    effectiveParentById.set(task.id, task.parentId && ids.has(task.parentId) ? task.parentId : null);
  }
  const activeLayers = input.profile.layers.filter((entry) => entry.active);
  const { byId, metric } = metricsFor(input.tasks, input.today, financialAvailable, input.profile.horizonDays, activeLayers.some((entry) => entry.field === "estimated_cost"));
  const children = new Map<string | null, Task[]>();
  for (const task of input.tasks) {
    const parentId = effectiveParentById.get(task.id) || null;
    const siblings = children.get(parentId) || [];
    siblings.push(task);
    children.set(parentId, siblings);
  }
  const viabilityRank = (value: TaskMetric["viability"]) => input.profile.viabilityOrder.indexOf(value);
  const sortSiblings = (items: Task[]) => [...items].sort((left, right) => {
    const a = metric(left), b = metric(right);
    if (input.mode === "next_actions") {
      const status = viabilityRank(a.viability) - viabilityRank(b.viability);
      if (status) return status;
    }
    for (const item of activeLayers) { const compared = compareLayer(a, b, item, financialAvailable); if (compared) return compared; }
    return left.order - right.order || left.title.localeCompare(right.title, "es", { sensitivity: "base" }) || left.id.localeCompare(right.id);
  });
  const build = (items: Task[], path: Set<string>): OrganizedTask[] => sortSiblings(items).map((task) => {
    if (path.has(task.id)) throw new Error("La jerarquía contiene un ciclo y no puede ordenarse.");
    const taskMetric = metric(task), explain = input.mode === "next_actions" ? `${taskMetric.viability}: ${taskMetric.reason}` : `Orden lexicográfico por ${activeLayers.map((entry) => entry.field).join(" → ") || "orden manual"}; prioridad ${task.priority || "desconocida"}, límite ${task.dueDate || "sin fecha"}, orden manual ${task.order}.`;
    const { task: excludedTask, ...metrics } = taskMetric;
    void excludedTask;
    return { task, reason: explain, metrics, children: build(children.get(task.id) || [], new Set(path).add(task.id)) };
  });
  return build((children.get(null) || []).filter((task) => byId.has(task.id)), new Set());
}
