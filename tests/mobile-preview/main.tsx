import { createRoot } from "react-dom/client";
import Page from "../../app/page";
import { emptyData, type Task, type FinanceBudget } from "../../lib/app-types";
import "../../app/globals.css";

// Isolated browser fixture. No calls to an application server or persistent storage.
const month = new Date().toISOString().slice(0, 7);
const task: Task = {
  id: "task-1", parentId: null, title: "Preparar materiales para reunión de planificación mensual",
  description: "Revisar materiales y organizar la entrega", priority: "P++", effort: "Media", owner: "Equipo",
  areaId: null, projectId: null, startDate: "", scheduledDate: month + "-15", scheduledStartTime: "",
  scheduledEndTime: "", dueDate: month + "-20", createdAt: null, updatedAt: new Date().toISOString(), completedAt: null,
  done: false, archived: false, estimate: null, estimatedExpenseMinor: 12345678,
  expenseCategoryId: "cat-1", expenseConceptId: "concept-1", financeSpaceId: "space-1",
  expenseAdjustmentPending: false, actual: null, tags: [], risk: "", order: 0,
};
const budget: FinanceBudget = {
  id: "budget-1", month, categoryId: "cat-1", manualAssignedMinor: 15000000, manualBaseMinor: 15000000,
  manualAdditionalMinor: 0, obligationPlannedMinor: 0, effectiveAssignedMinor: 15000000,
  spentMinor: 12345678, goalAllocatedMinor: 0, remainingMinor: 2654322,
  conceptBreakdown: [{
    categoryId: "cat-1", spaceId: "space-1", conceptId: "concept-1",
    assignedMinor: 15000000, baseAssignedMinor: 15000000, additionalAssignedMinor: 0,
    obligationPlannedMinor: 0, obligationCoveredMinor: 0, obligationUncoveredMinor: 0,
    obligationCoveredRemainingMinor: 0, obligationUncoveredRemainingMinor: 0,
    taskAllocatedMinor: 0, taskRemainderMinor: 0, freeRemainderMinor: 2654322,
    assignmentRemainingMinor: 2654322, effectiveAssignedMinor: 15000000,
    spentMinor: 12345678, goalAllocatedMinor: 0, remainingMinor: 2654322, netRemainingMinor: 2654322, excessMinor: 0,
  }],
};
const data = structuredClone(emptyData);
data.tasks = [task, { ...task, id: "task-2", title: "Completar actividad con un nombre excepcionalmente largo para probar el ajuste", done: true, completedAt: month + "-15", estimatedExpenseMinor: 18000, order: 1 },
  { ...task, id: "task-3", title: "Actividad con revisión pendiente", expenseAdjustmentPending: true, order: 2 }];
Object.assign(data.finance, {
  spaces: [{ id: "space-1", name: "Personal", active: true, safetyBufferMinor: 0, accountIds: [] }],
  selectedSpaceId: "space-1", defaultSpaceId: "space-1", spaceSchemaReady: true,
  categories: [{ id: "cat-1", name: "Categoría de presupuesto de prueba", kind: "expense", color: "#4681b5" }],
  concepts: [{ id: "concept-1", concept: "Concepto de prueba de longitud considerable", active: true }],
  conceptCategories: [{ id: "link-1", categoryId: "cat-1", conceptId: "concept-1", active: true }],
  budgets: [budget],
  taskSpend: { "task-2": 18000 },
  taskSpendByMonth: { ["task-2|" + month]: 18000 },
  budgetAllocations: [{ id: "alloc-1", month, categoryId: "cat-1", assignedMinor: 15000000, concept: "Concepto de prueba de longitud considerable", conceptId: "concept-1", sourceTaskId: null, allocationType: "base", spaceId: "space-1" }],
  summary: { ...data.finance.summary, liquidMinor: 10798270, budgetRemainingMinor: 6969778, committedMinor: 6969778, uncommittedMinor: 3828492 },
});
const privacy = {
  settings: { appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 15, financeIdleMinutes: 15, appLockOnBackground: false, financeLockOnBackground: false },
  appUnlocked: true, financeUnlocked: true, appLocked: false, financeLocked: false,
  credentialCount: 0, privacyReady: true, schemaReady: true, csrfToken: "local-fixture", recoveryCodesRemaining: 0, authenticators: [],
};
const originalFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof Request ? input.url : input.toString(), location.origin);
  if (url.origin === location.origin && url.pathname.startsWith("/api/")) {
    if (init?.method && init.method !== "GET") return new Response(JSON.stringify({ error: "Fixture is read-only" }), { status: 405 });
    if (url.pathname === "/api/privacy") return Response.json(privacy);
    if (url.pathname === "/api/state") return Response.json(data);
    return Response.json({ error: "Fixture endpoint unavailable" }, { status: 404 });
  }
  return originalFetch(input, init);
};
createRoot(document.getElementById("root")!).render(<Page />);
