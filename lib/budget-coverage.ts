export type BudgetCoverageScope = "general" | "additional" | null;
export type PaymentCoverageSnapshot = "specific" | "general" | "additional" | "unknown";

export function readBudgetCoverageScope(value: unknown): BudgetCoverageScope {
  return value === "general" || value === "additional" ? value : null;
}

export function readPaymentCoverageSnapshot(value: unknown): PaymentCoverageSnapshot {
  return value === "specific" || value === "general" || value === "additional" ? value : "unknown";
}

export function paymentCoverageSnapshot(scope: BudgetCoverageScope, conceptId: string | null): PaymentCoverageSnapshot {
  return scope === "additional" ? "additional" : scope === "general" ? "general" : conceptId ? "specific" : "unknown";
}
