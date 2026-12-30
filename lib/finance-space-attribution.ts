import type { FinanceState, FinanceObligation, FinanceOccurrence, FinanceTransaction } from "./app-types.ts";

/** Explicit economic ownership wins. An unassigned record follows its configured
 * account, if any; records without either stay unassigned. */
export function economicRecordSpace(
  explicit: string | null | undefined, accountId: string | null | undefined,
  accountSpaces: ReadonlyMap<string, string>, activeSpaces?: ReadonlySet<string>,
) {
  if (explicit && (!activeSpaces || activeSpaces.has(explicit))) return explicit;
  return accountId ? accountSpaces.get(accountId) || null : null;
}

export function accountSpaceMap(finance: Pick<FinanceState, "spaces">) {
  return new Map(finance.spaces.filter(space => space.active).flatMap(space => space.accountIds.map(id => [id, space.id] as const)));
}

export type FinanceScopeContext = {
  obligations: FinanceObligation[];
  occurrences: FinanceOccurrence[];
  transactions: FinanceTransaction[];
  economicSpaceByOccurrence: Record<string, string | null>;
};

/** Keep cash accounts and economically owned commitments separate. Cross-space
 * payments are retained only as calculation evidence for the scoped obligations. */
export function financeScopeContext(
  obligations: FinanceObligation[], occurrences: FinanceOccurrence[], transactions: FinanceTransaction[],
  accountSpaces: ReadonlyMap<string, string>, spaceId: string | null,
): FinanceScopeContext | undefined {
  if (!spaceId) return undefined;
  const mapped = obligations.map(row => ({ ...row, effectiveSpaceId: economicRecordSpace(row.spaceId, row.accountId, accountSpaces) }));
  const relevant = mapped.filter(row => row.effectiveSpaceId === spaceId || !!row.accountId && accountSpaces.get(row.accountId) === spaceId);
  const ids = new Set(relevant.map(row => row.id));
  const allById = new Map(mapped.map(row => [row.id, row.effectiveSpaceId || null]));
  const economicSpaceByOccurrence = Object.fromEntries(occurrences.map(row => [row.id, allById.get(row.obligationId) || null]));
  const scopedOccurrences = occurrences.filter(row => ids.has(row.obligationId));
  const occurrenceIds = new Set(scopedOccurrences.map(row => row.id));
  return { obligations: relevant, occurrences: scopedOccurrences,
    transactions: transactions.filter(row => !!row.obligationOccurrenceId && occurrenceIds.has(row.obligationOccurrenceId)),
    economicSpaceByOccurrence };
}

export function calculationTransactions(finance: FinanceState) {
  const transactions = new Map(finance.transactions.map(row => [row.id, row]));
  for (const row of finance.projectionContext?.transactions || []) transactions.set(row.id, row);
  return [...transactions.values()];
}

export function transactionEconomicSpace(
  transaction: Pick<FinanceTransaction, "accountId" | "obligationOccurrenceId">,
  accountSpaces: ReadonlyMap<string, string>, occurrenceSpaces: ReadonlyMap<string, string | null>,
) {
  if (transaction.obligationOccurrenceId && occurrenceSpaces.has(transaction.obligationOccurrenceId)) {
    return occurrenceSpaces.get(transaction.obligationOccurrenceId) || null;
  }
  return accountSpaces.get(transaction.accountId) || null;
}

/** Produce the same scoped state for the API and the UI. The account ledger is
 * scoped by bank ownership; obligations and goals are scoped by economic ownership. */
export function scopeFinanceState(finance: FinanceState, spaceId: string | null): FinanceState {
  if (!spaceId) return { ...finance, selectedSpaceId: null };
  const accountSpaces = accountSpaceMap(finance);
  const accountIds = new Set([...accountSpaces].filter(([, id]) => id === spaceId).map(([id]) => id));
  const obligations = finance.obligations.map(row => ({ ...row, effectiveSpaceId: economicRecordSpace(row.spaceId, row.accountId, accountSpaces) }));
  const scopedObligations = obligations.filter(row => row.effectiveSpaceId === spaceId);
  const obligationIds = new Set(scopedObligations.map(row => row.id));
  const goals = finance.goals.filter(row => economicRecordSpace(row.spaceId, row.accountId, accountSpaces) === spaceId);
  const goalIds = new Set(goals.map(row => row.id));
  const balance = finance.accounts.filter(row => accountIds.has(row.id) && !row.archived && row.type !== "credit")
    .reduce((sum, row) => sum + row.balanceMinor, 0);
  const storedFlows = finance.fundFlowAccounting;
  const flows = storedFlows?.flows.filter(row => row.spaceId === spaceId) || [];
  const flowIds = new Set(flows.map(row => row.id));
  const links = storedFlows?.links.filter(row => flowIds.has(row.flowId)) || [];
  const principalIds = new Set(links.map(row => row.transactionId));
  const results = storedFlows?.results.filter(row => flowIds.has(row.flowId)) || [];
  const fundFlowAccounting = storedFlows ? { flows, links, results,
    principalTransactionIds: storedFlows.principalTransactionIds.filter(id => principalIds.has(id)),
    historicalOccurrenceIds: storedFlows.historicalOccurrenceIds?.filter(id => finance.transactions.some(t => principalIds.has(t.id) && t.obligationOccurrenceId === id)),
    ownTransitMinor: results.filter(row => row.kind === "own_transit").reduce((sum, row) => sum + row.outstandingMinor, 0),
    thirdPartyOutstandingMinor: results.filter(row => row.kind === "third_party").reduce((sum, row) => sum + row.outstandingMinor, 0),
  } : undefined;
  return { ...finance, selectedSpaceId: spaceId,
    fundFlowAccounting,
    accounts: finance.accounts.filter(row => accountIds.has(row.id)),
    transactions: finance.transactions.filter(row => accountIds.has(row.accountId) || !!row.destinationAccountId && accountIds.has(row.destinationAccountId)),
    obligations: scopedObligations, occurrences: finance.occurrences.filter(row => obligationIds.has(row.obligationId)),
    goals, goalEntries: finance.goalEntries.filter(row => goalIds.has(row.goalId)),
    budgetAllocations: finance.budgetAllocations.filter(row => row.spaceId === spaceId),
    projectionContext: financeScopeContext(obligations, finance.occurrences, finance.transactions, accountSpaces, spaceId),
    summary: { ...finance.summary, liquidMinor: balance },
  };
}

export function cashflowScope(finance: FinanceState) {
  const context = finance.projectionContext;
  if (!finance.selectedSpaceId || !context) return { obligations: finance.obligations, occurrences: finance.occurrences };
  const accountSpaces = accountSpaceMap(finance);
  const obligations = context.obligations.filter(row =>
    (row.accountId ? accountSpaces.get(row.accountId) || null : row.effectiveSpaceId || row.spaceId || null) === finance.selectedSpaceId);
  const ids = new Set(obligations.map(row => row.id));
  return { obligations, occurrences: context.occurrences.filter(row => ids.has(row.obligationId)) };
}

export function economicTransactionsForSpace(finance: FinanceState) {
  const transactions = calculationTransactions(finance);
  if (!finance.selectedSpaceId) return transactions;
  const spaces = accountSpaceMap(finance);
  const occurrenceSpaces = new Map(Object.entries(finance.projectionContext?.economicSpaceByOccurrence || {}));
  for (const occurrence of finance.occurrences) {
    if (occurrenceSpaces.has(occurrence.id)) continue;
    const obligation = finance.obligations.find(row => row.id === occurrence.obligationId);
    if (obligation) occurrenceSpaces.set(occurrence.id, economicRecordSpace(obligation.spaceId, obligation.accountId, spaces));
  }
  return transactions.filter(row => transactionEconomicSpace(row, spaces, occurrenceSpaces) === finance.selectedSpaceId);
}
