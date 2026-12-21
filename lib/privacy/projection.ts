import { emptyFinance, type AppData } from "../app-types.ts";

/**
 * Project the application state for a session whose general privacy gate is
 * open but whose independent Finance gate is closed.
 *
 * Ordinary-domain records deliberately retain their source fields, text,
 * estimates, dates, and relationships. The Finance domain and accounting
 * links are removed structurally; free text is not classified or rewritten.
 */
export function withoutFinancialAccess(data: AppData): AppData & { financeLocked: true } {
  return {
    budgetLimit: null,
    sort: data.sort,
    taskOrganization: structuredClone(data.taskOrganization),
    taskOrganizationReady: data.taskOrganizationReady,
    tasks: data.tasks.map(task => ({
      ...task,
      // Actual execution and budget classification belong to Finance.
      // Operational and expense estimates remain available to ordinary tasks.
      actual: null,
      expenseCategoryId: null,
      expenseConceptId: null,
      expenseAdjustmentPending: false,
    })),
    notes: structuredClone(data.notes),
    movements: [],
    areas: structuredClone(data.areas),
    projects: data.projects.map(project => ({ ...project, budgetMinor: null, spentMinor: 0 })),
    events: structuredClone(data.events),
    finance: {
      ...structuredClone(emptyFinance),
      settings: { ...structuredClone(emptyFinance.settings), schemaV18Ready: data.finance.settings.schemaV18Ready },
    },
    shopping: {
      ...structuredClone(data.shopping),
      // Shopping prices, receipts, lists, and purchase estimates are ordinary
      // commercial data. Only the link to a bookkeeping transaction is gated.
      financeLinks: [],
    },
    financeLocked: true,
  };
}
