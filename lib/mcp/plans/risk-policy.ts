import type { FinancialImpact, PlanAction, RowChange } from "./types.ts";

/** Financial amounts are stored in minor units. RD$50,000 is the fixed R3 floor. */
export const R3_FINANCIAL_AMOUNT_MINOR = 5_000_000;
export const R3_LIQUIDITY_CHANGE_RATIO = 0.2;
export const R3_MASS_ACTION_COUNT = 5;
export const R3_MASS_CHANGED_ROWS = 20;

const irreversibleKinds = /(?:^|\.)(?:delete|void|archive|revert)$/;
const sensitiveKinds = new Set([
  "finance.account.update",
  "finance.account.archive",
  "finance.category.delete",
  "finance.budget.delete",
  "finance.transaction.void",
  "finance.goal.entry.revert",
  "finance.settings.update",
  "task.movement.delete",
  "system.reverse_non_financial",
]);
const amountFields = new Set(["amountMinor", "assignedMinor", "openingBalanceMinor", "expectedAmountMinor", "reservedMinor", "targetMinor", "safetyBufferMinor"]);

function numericAmounts(value: unknown): number[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(numericAmounts);
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [
    ...(amountFields.has(key) && typeof child === "number" && Number.isSafeInteger(child) ? [Math.abs(child)] : []),
    ...numericAmounts(child),
  ]);
}

function changedColumns(change: RowChange): string[] {
  const keys=new Set([...Object.keys(change.before??{}),...Object.keys(change.after??{})]);
  return [...keys].filter((key)=>JSON.stringify(change.before?.[key])!==JSON.stringify(change.after?.[key]));
}

/** Recomputed only from server-validated actions, the staged delta, and domain financial impact. */
export function classifyProposalRisk(input: {
  actions: readonly PlanAction[];
  changes: readonly RowChange[];
  financialImpact?: FinancialImpact;
  registryRisk?: readonly ("R1" | "R2" | "R3")[];
}): "R1" | "R2" | "R3" {
  const { actions, changes, financialImpact } = input;
  if ((input.registryRisk ?? []).includes("R3")) return "R3";
  if (actions.length >= R3_MASS_ACTION_COUNT || changes.length >= R3_MASS_CHANGED_ROWS) return "R3";
  if (changes.some(({ before, after }) => before !== null && after === null)) return "R3";
  if (changes.some((change) => change.table === "finance_accounts" && changedColumns(change).some((key)=>["name","type","opening_balance_minor","opening_balance_date","archived","bank_name","safety_buffer_minor"].includes(key)))) return "R3";
  if (changes.some((change) => change.table === "finance_settings" && change.before !== null && changedColumns(change).some((key)=>key!=="updated_at"))) return "R3";
  if (actions.some(({ kind }) => irreversibleKinds.test(kind) || sensitiveKinds.has(kind))) return "R3";
  const amounts = actions.flatMap(({ input: actionInput }) => numericAmounts(actionInput));
  if (amounts.some((amount) => amount >= R3_FINANCIAL_AMOUNT_MINOR)) return "R3";
  if (amounts.reduce((sum, amount) => sum + amount, 0) >= R3_FINANCIAL_AMOUNT_MINOR) return "R3";
  if (financialImpact) {
    const liquidBefore = Math.abs(financialImpact.before.liquidMinor ?? 0);
    const liquidDelta = Math.abs((financialImpact.after.liquidMinor ?? 0) - (financialImpact.before.liquidMinor ?? 0));
    if (liquidDelta > 0 && liquidDelta / Math.max(1, liquidBefore) >= R3_LIQUIDITY_CHANGE_RATIO) return "R3";
    for (const key of ["committedMinor", "uncommittedMinor", "goalReservedMinor", "obligationReservedMinor", "safetyBufferMinor"]) {
      const delta = Math.abs((financialImpact.after[key] ?? 0) - (financialImpact.before[key] ?? 0));
      if (delta >= R3_FINANCIAL_AMOUNT_MINOR) return "R3";
    }
  }
  if (actions.some(({ kind }) => kind.startsWith("finance.")) || changes.some(({ table }) => table.startsWith("finance_") || table === "home_movements")) return "R2";
  if ((input.registryRisk ?? []).includes("R2")) return "R2";
  return "R1";
}
