import type { FinanceTransaction } from "@/lib/app-types";

export type MovementDirection = "all" | "debit" | "credit";

export type MovementFilters = {
  query: string;
  dateFrom: string;
  dateTo: string;
  accountId: string;
  direction: MovementDirection;
  categoryId?: string;
  conceptId?: string;
};

export type MovementSearchContext = Record<string, unknown>;

const normalizeSearch = (value: string) => value
  .toLocaleLowerCase("es-DO")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "");

export function movementDirections(transaction: FinanceTransaction, accountId = ""): MovementDirection[] {
  if (transaction.type === "income") return ["credit"];
  if (transaction.type === "expense") return ["debit"];
  if (transaction.type === "transfer") {
    if (accountId) {
      return [
        ...(transaction.accountId === accountId ? ["debit" as const] : []),
        ...(transaction.destinationAccountId === accountId ? ["credit" as const] : []),
      ];
    }
    return ["debit", "credit"];
  }
  return ["debit", "credit"];
}

export function movementSearchText(transaction: FinanceTransaction, context: MovementSearchContext = {}) {
  return normalizeSearch(JSON.stringify({ transaction, context }));
}

export function movementMatchedAmountMinor(transaction: FinanceTransaction, filters: MovementFilters): number | null {
  const categoryId = filters.categoryId || "";
  const conceptId = filters.conceptId || "";
  if (!categoryId && !conceptId) return transaction.amountMinor;
  const lines = transaction.distributions || [];
  const matches = (line: { categoryId: string | null; conceptId: string | null }) =>
    (!categoryId || line.categoryId === categoryId) && (!conceptId || line.conceptId === conceptId);
  if (lines.length) {
    const matchingLines = lines.filter(matches);
    const headerMatches = matches({ categoryId: transaction.categoryId, conceptId: transaction.conceptId });
    const principal = matchingLines.reduce((sum, line) => sum + line.amountMinor, 0);
    const tax = headerMatches ? transaction.rechargeTaxMinor || 0 : 0;
    const fee = !conceptId && categoryId && transaction.feeCategoryId === categoryId ? transaction.feeMinor : 0;
    const matched = principal + tax + fee;
    return matched > 0 ? matched : null;
  }
  if (!matches({ categoryId: transaction.categoryId, conceptId: transaction.conceptId })) {
    return !conceptId && categoryId && transaction.feeCategoryId === categoryId && transaction.feeMinor > 0 ? transaction.feeMinor : null;
  }
  const principal = transaction.type === "transfer" ? 0 : transaction.amountMinor;
  const tax = transaction.type === "expense" ? transaction.rechargeTaxMinor || 0 : 0;
  const fee = !conceptId && categoryId && transaction.feeCategoryId === categoryId ? transaction.feeMinor : 0;
  return principal + tax + fee;
}

export function matchesMovementFilters(
  transaction: FinanceTransaction,
  filters: MovementFilters,
  context: MovementSearchContext = {},
) {
  const query = normalizeSearch(filters.query.trim());
  if (query && !movementSearchText(transaction, context).includes(query)) return false;

  if (filters.dateFrom || filters.dateTo) {
    if (filters.dateFrom && filters.dateTo) {
      const start = filters.dateFrom <= filters.dateTo ? filters.dateFrom : filters.dateTo;
      const end = filters.dateFrom <= filters.dateTo ? filters.dateTo : filters.dateFrom;
      if (transaction.occurredOn < start || transaction.occurredOn > end) return false;
    } else if (transaction.occurredOn !== (filters.dateFrom || filters.dateTo)) {
      return false;
    }
  }

  if (filters.accountId && transaction.accountId !== filters.accountId && transaction.destinationAccountId !== filters.accountId) return false;
  if (filters.direction !== "all" && !movementDirections(transaction, filters.accountId).includes(filters.direction)) return false;
  if ((filters.categoryId || filters.conceptId) && movementMatchedAmountMinor(transaction, filters) === null) return false;
  return true;
}
