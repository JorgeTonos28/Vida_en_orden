import { calculationTransactions, cashflowScope } from "./finance-space-attribution.ts";
import type { CashflowPoint, FinanceObligation, FinanceOccurrence, FinanceState } from "./app-types.ts";
import { fundFlowAccountingForFinance } from "./finance-funds-in-transit.ts";
import { obligationActiveForMonth } from "./finance-math.ts";

export type ProjectionScenario = {
  cashflow: CashflowPoint[];
  excludedIncomeMinor: number;
  excludedIncomeThisMonthMinor: number;
  remainingIncomeThisMonthMinor: number;
  projectedBalanceMinor: number;
  projectedOwnBalanceMinor?: number;
  unclassifiedObligationCount: number;
};

export type ExpectedIncomeItem = {
  occurrenceId: string | null;
  obligationId: string;
  dueDate: string;
  expectedMinor: number;
  receivedMinor: number;
  remainingMinor: number;
  reliable: boolean | null;
  status: string;
};
export type ExpectedIncomeThroughMonth = {
  remainingMinor: number;
  excludedMinor: number;
};
export type ExpectedIncomeDetails = ExpectedIncomeThroughMonth & {
  considered: ExpectedIncomeItem[];
  excluded: ExpectedIncomeItem[];
  closed: ExpectedIncomeItem[];
};
export type ExpectedIncomeThroughDate = ExpectedIncomeThroughMonth;
type IncomeOccurrenceInput = Pick<FinanceOccurrence, "obligationId" | "dueDate" | "expectedMinor" | "paidMinor" | "status">
  & Partial<Pick<FinanceOccurrence, "id">>;

/**
 * Income still expected by the end of a month, including overdue occurrences.
 * Due dates remain historical; overdue balances are only assumed collectible in
 * the selected period for this availability indicator.
 */
function calculateExpectedIncomeDetailsThroughMonth(
  obligations: Pick<FinanceObligation, "id" | "kind" | "active" | "stoppedFromMonth" | "incomeReliable">[],
  occurrences: IncomeOccurrenceInput[],
  month: string,
  includeUncertain: boolean,
): ExpectedIncomeDetails {
  const obligationsById = new Map(obligations.map((obligation) => [obligation.id, obligation]));
  let remainingMinor = 0;
  let excludedMinor = 0;
  const considered: ExpectedIncomeItem[] = [];
  const excluded: ExpectedIncomeItem[] = [];
  const closed: ExpectedIncomeItem[] = [];

  for (const occurrence of occurrences) {
    const dueMonth = occurrence.dueDate.slice(0, 7);
    if (dueMonth > month) continue;
    const obligation = obligationsById.get(occurrence.obligationId);
    if (!obligation || obligation.kind !== "income" || !obligationActiveForMonth(obligation, dueMonth)) continue;

    if (occurrence.status === "paid" || occurrence.status === "cancelled") {
      closed.push({ occurrenceId: occurrence.id ?? null, obligationId: occurrence.obligationId, dueDate: occurrence.dueDate, expectedMinor: occurrence.expectedMinor,
        receivedMinor: occurrence.paidMinor, remainingMinor: 0, reliable: obligation.incomeReliable, status: occurrence.status });
      continue;
    }

    const outstandingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor);
    if (outstandingMinor === 0) continue;
    const item: ExpectedIncomeItem = { occurrenceId: occurrence.id ?? null, obligationId: occurrence.obligationId, dueDate: occurrence.dueDate, expectedMinor: occurrence.expectedMinor,
      receivedMinor: occurrence.paidMinor, remainingMinor: outstandingMinor, reliable: obligation.incomeReliable, status: occurrence.status };
    if (!includeUncertain && obligation.incomeReliable !== true) { excludedMinor += outstandingMinor; excluded.push(item); }
    else { remainingMinor += outstandingMinor; considered.push(item); }
  }

  return { remainingMinor, excludedMinor, considered, excluded, closed };
}

/** Public aggregate keeps the established monthly contract stable. */
export function calculateExpectedIncomeThroughMonth(
  obligations: Pick<FinanceObligation, "id" | "kind" | "active" | "stoppedFromMonth" | "incomeReliable">[],
  occurrences: IncomeOccurrenceInput[],
  month: string,
  includeUncertain: boolean,
): ExpectedIncomeThroughMonth {
  const result = calculateExpectedIncomeDetailsThroughMonth(obligations, occurrences, month, includeUncertain);
  return { remainingMinor: result.remainingMinor, excludedMinor: result.excludedMinor };
}

/** Remaining income expected through an exact calendar day, including eligible arrears. */
export function calculateExpectedIncomeDetailsThroughDate(
  obligations: Pick<FinanceObligation, "id" | "kind" | "active" | "stoppedFromMonth" | "incomeReliable">[],
  occurrences: IncomeOccurrenceInput[],
  asOfDate: string,
  includeUncertain: boolean,
): ExpectedIncomeDetails {
  const obligationsById = new Map(obligations.map((obligation) => [obligation.id, obligation]));
  let remainingMinor = 0;
  let excludedMinor = 0;
  const considered: ExpectedIncomeItem[] = [];
  const excluded: ExpectedIncomeItem[] = [];
  const closed: ExpectedIncomeItem[] = [];

  for (const occurrence of occurrences) {
    if (occurrence.dueDate > asOfDate) continue;
    const obligation = obligationsById.get(occurrence.obligationId);
    const dueMonth = occurrence.dueDate.slice(0, 7);
    if (!obligation || obligation.kind !== "income" || !obligationActiveForMonth(obligation, dueMonth)) continue;

    if (occurrence.status === "paid" || occurrence.status === "cancelled") {
      closed.push({ occurrenceId: occurrence.id ?? null, obligationId: occurrence.obligationId, dueDate: occurrence.dueDate, expectedMinor: occurrence.expectedMinor,
        receivedMinor: occurrence.paidMinor, remainingMinor: 0, reliable: obligation.incomeReliable, status: occurrence.status });
      continue;
    }

    const outstandingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor);
    if (outstandingMinor === 0) continue;
    const item: ExpectedIncomeItem = { occurrenceId: occurrence.id ?? null, obligationId: occurrence.obligationId, dueDate: occurrence.dueDate, expectedMinor: occurrence.expectedMinor,
      receivedMinor: occurrence.paidMinor, remainingMinor: outstandingMinor, reliable: obligation.incomeReliable, status: occurrence.status };
    if (!includeUncertain && obligation.incomeReliable !== true) { excludedMinor += outstandingMinor; excluded.push(item); }
    else { remainingMinor += outstandingMinor; considered.push(item); }
  }

  return { remainingMinor, excludedMinor, considered, excluded, closed };
}

/** Public daily aggregate remains stable for existing consumers. */
export function calculateExpectedIncomeThroughDate(
  obligations: Pick<FinanceObligation, "id" | "kind" | "active" | "stoppedFromMonth" | "incomeReliable">[],
  occurrences: IncomeOccurrenceInput[],
  asOfDate: string,
  includeUncertain: boolean,
): ExpectedIncomeThroughDate {
  const result = calculateExpectedIncomeDetailsThroughDate(obligations, occurrences, asOfDate, includeUncertain);
  return { remainingMinor: result.remainingMinor, excludedMinor: result.excludedMinor };
}

export type CashflowEvent = { date: string; kind: "income" | "expense" | "transfer_fee" | "adjustment"; amountMinor: number; sourceId: string; source: "obligation" | "transaction" };
export type CashflowProjectionThroughDate = {
  status: "available";
  mode: "confirmed_history" | "projected";
  asOfDate: string;
  openingLiquidMinor: number;
  changeMinor: number;
  balanceMinor: number;
  events: CashflowEvent[];
  truncated: boolean;
};

/**
 * Dated cash-flow estimate. Available-to-spend commitments are deliberately not
 * included here: this is a separate metric for the account balance path.
 */
export function calculateCashflowProjectionThroughDate(
  finance: FinanceState,
  asOfDate: string,
  today: string,
  includeUncertain: boolean,
  historicalLiquidMinor: number,
  detailLimit = 100,
): CashflowProjectionThroughDate {
  if (asOfDate < today) return { status: "available", mode: "confirmed_history", asOfDate,
    openingLiquidMinor: historicalLiquidMinor, changeMinor: 0, balanceMinor: historicalLiquidMinor, events: [], truncated: false };

  const scope = cashflowScope(finance);
  const obligations = new Map(scope.obligations.map((obligation) => [obligation.id, obligation]));
  const occurrences = new Map(scope.occurrences.map((occurrence) => [occurrence.id, occurrence]));
  const futureLinkedPayments = new Map<string, number>();
  for (const transaction of calculationTransactions(finance)) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today || transaction.occurredOn > asOfDate || !transaction.obligationOccurrenceId) continue;
    const occurrence = occurrences.get(transaction.obligationOccurrenceId);
    const obligation = occurrence && obligations.get(occurrence.obligationId);
    if (!occurrence || !obligation || !((obligation.kind === "income" && transaction.type === "income")
      || (obligation.kind === "expense" && transaction.type === "expense"))) continue;
    futureLinkedPayments.set(occurrence.id, (futureLinkedPayments.get(occurrence.id) || 0) + transaction.amountMinor);
  }

  const events: CashflowEvent[] = [];
  for (const occurrence of scope.occurrences) {
    const obligation = obligations.get(occurrence.obligationId);
    if (!obligation || occurrence.status === "paid" || occurrence.status === "cancelled") continue;
    const dueMonth = occurrence.dueDate.slice(0, 7);
    if (!obligationActiveForMonth(obligation, dueMonth)) continue;
    const outstandingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor - (futureLinkedPayments.get(occurrence.id) || 0));
    if (!outstandingMinor) continue;
    if (obligation.kind === "income") {
      if (!includeUncertain && obligation.incomeReliable !== true) continue;
      events.push({ date: occurrence.dueDate < today ? today : occurrence.dueDate, kind: "income", amountMinor: outstandingMinor,
        sourceId: occurrence.id, source: "obligation" });
    } else {
      events.push({ date: occurrence.dueDate < today ? today : occurrence.dueDate, kind: "expense", amountMinor: -outstandingMinor,
        sourceId: occurrence.id, source: "obligation" });
    }
  }

  for (const transaction of finance.transactions) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today || transaction.occurredOn > asOfDate) continue;
    if (transaction.type === "income") events.push({ date: transaction.occurredOn, kind: "income", amountMinor: transaction.amountMinor, sourceId: transaction.id, source: "transaction" });
    else if (transaction.type === "expense") events.push({ date: transaction.occurredOn, kind: "expense", amountMinor: -(transaction.amountMinor + (transaction.rechargeTaxMinor || 0) + transaction.feeMinor), sourceId: transaction.id, source: "transaction" });
    else if (transaction.type === "transfer" && transaction.feeMinor) events.push({ date: transaction.occurredOn, kind: "transfer_fee", amountMinor: -transaction.feeMinor, sourceId: transaction.id, source: "transaction" });
    else if (transaction.type === "adjustment") events.push({ date: transaction.occurredOn, kind: "adjustment", amountMinor: transaction.amountMinor, sourceId: transaction.id, source: "transaction" });
  }

  const included = events.filter((event) => event.date <= asOfDate).sort((a, b) => a.date.localeCompare(b.date) || a.sourceId.localeCompare(b.sourceId));
  const changeMinor = included.reduce((sum, event) => sum + event.amountMinor, 0);
  const bounded = included.slice(0, Math.max(0, detailLimit));
  return { status: "available", mode: "projected", asOfDate, openingLiquidMinor: finance.summary.liquidMinor,
    changeMinor, balanceMinor: finance.summary.liquidMinor + changeMinor, events: bounded, truncated: bounded.length < included.length };
}

/** The "Después de ingresos" availability indicator always uses the complete scenario. */
export function calculateAfterIncomeAvailabilityMinor(
  uncommittedMinor: number,
  obligations: Pick<FinanceObligation, "id" | "kind" | "active" | "stoppedFromMonth" | "incomeReliable">[],
  occurrences: Pick<FinanceOccurrence, "obligationId" | "dueDate" | "expectedMinor" | "paidMinor" | "status">[],
  month: string,
): number {
  return uncommittedMinor + calculateExpectedIncomeThroughMonth(obligations, occurrences, month, true).remainingMinor;
}

/** Builds the display-only forecast used by both Finance Summary and Reports. */
export function calculateProjectionScenario(finance: FinanceState, today: string, includeUncertain: boolean): ProjectionScenario {
  const scope = cashflowScope(finance);
  const obligations = new Map(scope.obligations.map((obligation) => [obligation.id, obligation]));
  const occurrences = new Map(scope.occurrences.map(row => [row.id, row]));
  const projected = new Map<string, number>();
  const unclassified = new Set<string>();
  const futureLinkedPayments = new Map<string, number>();
  let excludedIncomeMinor = 0;

  const add = (date: string, amount: number) => {
    if (amount) projected.set(date, (projected.get(date) || 0) + amount);
  };

  for (const transaction of calculationTransactions(finance)) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today || !transaction.obligationOccurrenceId) continue;
    const occurrence = occurrences.get(transaction.obligationOccurrenceId);
    const obligation = occurrence && obligations.get(occurrence.obligationId);
    const matchesObligationKind = (obligation?.kind === "income" && transaction.type === "income")
      || (obligation?.kind === "expense" && transaction.type === "expense");
    if (!occurrence || !matchesObligationKind) continue;
    futureLinkedPayments.set(occurrence.id, (futureLinkedPayments.get(occurrence.id) || 0) + transaction.amountMinor);
  }

  for (const occurrence of scope.occurrences) {
    if (occurrence.status === "paid" || occurrence.status === "cancelled") continue;
    const obligation = obligations.get(occurrence.obligationId);
    if (!obligation) continue;
    const month = occurrence.dueDate.slice(0, 7);
    if (!obligationActiveForMonth(obligation, month)) continue;

    const remainingMinor = Math.max(0, occurrence.expectedMinor - occurrence.paidMinor - (futureLinkedPayments.get(occurrence.id) || 0));
    if (remainingMinor === 0) continue;
    const due = occurrence.dueDate < today ? today : occurrence.dueDate;
    if (obligation.kind === "income") {
      if (obligation.incomeReliable == null) unclassified.add(obligation.id);
      if (obligation.incomeReliable !== true && !includeUncertain) {
        excludedIncomeMinor += remainingMinor;
        continue;
      }
      add(due, remainingMinor);
    } else {
      add(due, -remainingMinor);
    }
  }

  // Confirmed future-dated movements remain real forecast inputs in either scenario.
  for (const transaction of finance.transactions) {
    if (transaction.status !== "confirmed" || transaction.occurredOn <= today) continue;
    const signed = transaction.type === "income" || transaction.type === "adjustment"
      ? transaction.amountMinor
      : transaction.type === "expense"
        ? -(transaction.amountMinor + (transaction.rechargeTaxMinor || 0) + transaction.feeMinor)
        : transaction.type === "transfer" ? -transaction.feeMinor : 0;
    add(transaction.occurredOn, signed);
  }

  let running = finance.summary.liquidMinor;
  const cashflow = [...projected.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, changeMinor]) => {
    running += changeMinor;
    return { date, changeMinor, balanceMinor: running };
  });

  const expectedIncome = calculateExpectedIncomeThroughMonth(
    finance.obligations,
    finance.occurrences,
    today.slice(0, 7),
    includeUncertain,
  );

  return {
    cashflow,
    excludedIncomeMinor,
    excludedIncomeThisMonthMinor: expectedIncome.excludedMinor,
    remainingIncomeThisMonthMinor: expectedIncome.remainingMinor,
    projectedBalanceMinor: cashflow.at(-1)?.balanceMinor ?? finance.summary.liquidMinor,
    ...(finance.fundFlowAccounting?.links.length ? { projectedOwnBalanceMinor:
      (cashflow.at(-1)?.balanceMinor ?? finance.summary.liquidMinor) -
      (fundFlowAccountingForFinance(finance, cashflow.at(-1)?.date || today)?.thirdPartyOutstandingMinor || 0) } : {}),
    unclassifiedObligationCount: unclassified.size,
  };
}
