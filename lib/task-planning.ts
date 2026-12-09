import type { Task } from "./app-types.ts";
import { assertTaskDateRelations, type TaskDateNode } from "./task-date-rules.ts";

export type TaskScheduleNode = { task: Task; children: TaskScheduleNode[]; hiddenAncestorTitles: string[] };
export type TaskScheduleValidation = { blockers: string[]; warnings: string[] };

function compareTaskOrder(a: Task, b: Task) {
  return a.order - b.order || a.title.localeCompare(b.title, "es");
}

function dateNode(task: Task, scheduledDate = task.scheduledDate): TaskDateNode {
  return { id: task.id, parentId: task.parentId, title: task.title, startDate: task.startDate,
    scheduledDate, dueDate: task.dueDate, completedAt: task.completedAt, done: task.done };
}

/** Resolves area/project labels with the same ancestor inheritance used by task reads. */
export function effectiveTaskContext(tasks: Task[], task: Task) {
  let areaId = task.areaId;
  let projectId = task.projectId;
  let parentId = task.parentId;
  const seen = new Set<string>([task.id]);
  while (parentId && (!areaId || !projectId) && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = tasks.find((item) => item.id === parentId);
    if (!parent) break;
    if (!areaId) areaId = parent.areaId;
    if (!projectId) projectId = parent.projectId;
    parentId = parent.parentId;
  }
  return { areaId, projectId };
}

/** Builds a filtered tree without changing parent IDs; completed/archived tasks never become candidates. */
export function buildTaskScheduleTree(tasks: Task[], query = "", contextByTaskId: ReadonlyMap<string, string> = new Map()): TaskScheduleNode[] {
  const candidates = tasks.filter((task) => !task.done && !task.archived);
  const allById = new Map(tasks.map((task) => [task.id, task]));
  const candidateIds = new Set(candidates.map((task) => task.id));
  const normalizedQuery = query.trim().toLocaleLowerCase("es");
  const matchingIds = new Set(candidates.filter((task) => !normalizedQuery
    || `${task.title} ${contextByTaskId.get(task.id) || ""} ${task.priority} ${task.scheduledDate || "sin fecha"}`.toLocaleLowerCase("es").includes(normalizedQuery))
    .map((task) => task.id));

  const effectiveParentByTaskId = new Map<string, string | null>();
  const childrenByParent = new Map<string, Task[]>();
  for (const task of candidates) {
    let parentId = task.parentId;
    const seen = new Set<string>();
    while (parentId && !candidateIds.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      parentId = allById.get(parentId)?.parentId || null;
    }
    const effectiveParentId = parentId && candidateIds.has(parentId) ? parentId : null;
    effectiveParentByTaskId.set(task.id, effectiveParentId);
    if (!effectiveParentId) continue;
    const siblings = childrenByParent.get(effectiveParentId) || [];
    siblings.push(task);
    childrenByParent.set(effectiveParentId, siblings);
  }

  const includedIds = new Set<string>();
  const keepAncestors = (id: string) => {
    let current = allById.get(id);
    const seen = new Set<string>();
    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      if (candidateIds.has(current.parentId)) includedIds.add(current.parentId);
      current = allById.get(current.parentId);
    }
  };
  if (!normalizedQuery) candidates.forEach((task) => includedIds.add(task.id));
  else for (const id of matchingIds) { includedIds.add(id); keepAncestors(id); }

  const hiddenAncestorsFor = (task: Task) => {
    const hidden: string[] = [];
    let parentId = task.parentId;
    const seen = new Set<string>();
    while (parentId && !candidateIds.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = allById.get(parentId);
      if (!parent) break;
      hidden.unshift(parent.title);
      parentId = parent.parentId;
    }
    return hidden;
  };
  const build = (task: Task, path: Set<string>): TaskScheduleNode => {
    if (path.has(task.id)) return { task, children: [], hiddenAncestorTitles: hiddenAncestorsFor(task) };
    const nextPath = new Set(path).add(task.id);
    const children = (childrenByParent.get(task.id) || []).filter((child) => includedIds.has(child.id))
      .sort(compareTaskOrder).map((child) => build(child, nextPath));
    return { task, children, hiddenAncestorTitles: hiddenAncestorsFor(task) };
  };
  return candidates.filter((task) => includedIds.has(task.id) && !effectiveParentByTaskId.get(task.id))
    .sort(compareTaskOrder).map((task) => build(task, new Set()));
}

export function tasksWithPendingExpenseEstimate(tasks: Task[], query = "", contextByTaskId: ReadonlyMap<string, string> = new Map()) {
  const normalizedQuery = query.trim().toLocaleLowerCase("es");
  return tasks.filter((task) => !task.done && !task.archived && Number.isSafeInteger(task.estimatedExpenseMinor)
    && (task.estimatedExpenseMinor || 0) > 0
    && (!normalizedQuery || `${task.title} ${contextByTaskId.get(task.id) || ""} ${task.scheduledDate || "sin fecha"}`.toLocaleLowerCase("es").includes(normalizedQuery)))
    .sort((a, b) => (a.scheduledDate || "9999-99-99").localeCompare(b.scheduledDate || "9999-99-99") || compareTaskOrder(a, b));
}

/** Preview of the date/dependency rules that are also enforced by the domain write path. */
export function validateTaskSchedule(tasks: Task[], taskId: string, targetDate: string): TaskScheduleValidation {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return { blockers: ["La tarea ya no está disponible."], warnings: [] };
  if (task.done || task.archived) return { blockers: ["Solo se pueden programar tareas pendientes."], warnings: [] };
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || Number.isNaN(Date.parse(`${targetDate}T12:00:00Z`))
    || new Date(`${targetDate}T12:00:00Z`).toISOString().slice(0, 10) !== targetDate) {
    blockers.push("La fecha seleccionada no es válida.");
    return { blockers, warnings };
  }
  if (task.startDate && targetDate < task.startDate) blockers.push(`La fecha seleccionada es anterior al inicio de «${task.title}».`);
  if (task.dueDate && targetDate > task.dueDate) blockers.push(`La fecha seleccionada supera la fecha límite de «${task.title}».`);
  try {
    assertTaskDateRelations(dateNode(task, targetDate), tasks.map((item) => dateNode(item)));
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "La fecha entra en conflicto con la jerarquía de la tarea.");
  }

  const dependencies = task.dependencies || [];
  for (const dependencyId of dependencies) {
    const dependency = tasks.find((item) => item.id === dependencyId);
    if (!dependency) {
      blockers.push("Una dependencia de la tarea ya no existe.");
      continue;
    }
    if (dependency.done) continue;
    if (!dependency.scheduledDate) warnings.push(`La dependencia «${dependency.title}» todavía no tiene fecha.`);
    else if (dependency.scheduledDate > targetDate) blockers.push(`La fecha debe ser igual o posterior a la dependencia «${dependency.title}» (${dependency.scheduledDate}).`);
    else if (dependency.scheduledDate === targetDate) warnings.push(`La dependencia «${dependency.title}» está programada para el mismo día; revisa el orden de ejecución.`);
  }
  return { blockers, warnings };
}
