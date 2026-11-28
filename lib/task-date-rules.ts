export type TaskDateNode = {
  id: string;
  parentId: string | null;
  title: string;
  startDate: string;
  scheduledDate: string;
  dueDate: string;
  completedAt: string | null;
  done: boolean;
};

export type TaskDateIssue = {
  key: string;
  violationDays: number;
  message: string;
};

const day = (value: string | null | undefined) => value ? value.slice(0, 10) : "";
const daysApart = (earlier: string, later: string) => Math.max(0, Math.round((Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`)) / 86_400_000));

export function taskDateRelationIssues(parent: TaskDateNode, child: TaskDateNode): TaskDateIssue[] {
  const issues: TaskDateIssue[] = [];
  const before = (key: string, field: string, value: string, boundary: string) => {
    if (value && boundary && value < boundary) issues.push({
      key,
      violationDays: daysApart(value, boundary),
      message: `${field} de «${child.title}» (${value}) es anterior al inicio de su tarea madre «${parent.title}» (${boundary}).`,
    });
  };
  const after = (key: string, field: string, value: string, boundary: string, boundaryName: "fecha para hacerla" | "fecha límite") => {
    if (value && boundary && value > boundary) issues.push({
      key,
      violationDays: daysApart(boundary, value),
      message: `${field} de «${child.title}» (${value}) es posterior a la ${boundaryName} de su tarea madre «${parent.title}» (${boundary}).`,
    });
  };

  before("child-start-before-parent-start", "El inicio", day(child.startDate), day(parent.startDate));
  before("child-scheduled-before-parent-start", "La fecha para hacerla", day(child.scheduledDate), day(parent.startDate));
  before("child-deadline-before-parent-start", "La fecha límite", day(child.dueDate), day(parent.startDate));
  after("child-start-after-parent-scheduled", "El inicio", day(child.startDate), day(parent.scheduledDate), "fecha para hacerla");
  after("child-scheduled-after-parent-scheduled", "La fecha para hacerla", day(child.scheduledDate), day(parent.scheduledDate), "fecha para hacerla");
  after("child-start-after-parent-deadline", "El inicio", day(child.startDate), day(parent.dueDate), "fecha límite");
  after("child-scheduled-after-parent-deadline", "La fecha para hacerla", day(child.scheduledDate), day(parent.dueDate), "fecha límite");
  after("child-deadline-after-parent-deadline", "La fecha límite", day(child.dueDate), day(parent.dueDate), "fecha límite");

  const parentCompletion = day(parent.completedAt);
  const childCompletion = day(child.completedAt);
  if (parent.done && child.done && childCompletion && parentCompletion && childCompletion > parentCompletion) {
    issues.push({
      key: "child-completed-after-parent",
      violationDays: daysApart(parentCompletion, childCompletion),
      message: `«${child.title}» figura completada el ${childCompletion}, después de su tarea madre «${parent.title}» (${parentCompletion}).`,
    });
  }
  return issues;
}

function relatedEdges(task: TaskDateNode, tasks: TaskDateNode[]) {
  return [
    ...tasks.filter((item) => item.id === task.parentId).map((parent) => [parent, task] as const),
    ...tasks.filter((item) => item.parentId === task.id).map((child) => [task, child] as const),
  ];
}

function issueMap(task: TaskDateNode, tasks: TaskDateNode[]) {
  const result = new Map<string, TaskDateIssue>();
  for (const [parent, child] of relatedEdges(task, tasks)) {
    for (const issue of taskDateRelationIssues(parent, child)) result.set(`${parent.id}/${child.id}/${issue.key}`, issue);
  }
  return result;
}

/** Prevents a create/update from introducing or worsening an existing hierarchy date mismatch. */
export function assertTaskDateRelations(candidate: TaskDateNode, tasks: TaskDateNode[]) {
  const current = tasks.find((item) => item.id === candidate.id);
  const before = current ? issueMap(current, tasks) : new Map<string, TaskDateIssue>();
  const proposedTasks = current
    ? tasks.map((item) => item.id === candidate.id ? candidate : item)
    : [...tasks, candidate];
  for (const [key, issue] of issueMap(candidate, proposedTasks)) {
    const previous = before.get(key);
    if (!previous || issue.violationDays > previous.violationDays) throw new Error(issue.message);
  }
}

/** Returns all direct mother/child date mismatches for the task-list tooltip. */
export function taskDateIssuesForTask(task: TaskDateNode, tasks: TaskDateNode[]) {
  return relatedEdges(task, tasks).flatMap(([parent, child]) => taskDateRelationIssues(parent, child));
}

export function latestChildCompletionDate(taskId: string, tasks: TaskDateNode[]) {
  return tasks
    .filter((item) => item.parentId === taskId && item.done && item.completedAt)
    .map((item) => day(item.completedAt))
    .sort()
    .at(-1) || "";
}
