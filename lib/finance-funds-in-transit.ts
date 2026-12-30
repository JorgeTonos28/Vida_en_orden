/**
 * Reconciliation of explicitly linked principal movements. This pure model does
 * not change bank balances or infer links from descriptions. Consumers must
 * validate ownership and persist links atomically before enabling it in the app.
 */
export type FundFlowKind = "own_transit" | "third_party";
export type FundFlow = {
  id: string;
  kind: FundFlowKind;
  currency: string;
  spaceId: string;
  createdAt?: string; updatedAt?: string;
};
export type FundMovement = {
  transactionId: string;
  flowId: string;
  role: "origin" | "settlement";
  type: string;
  status: string;
  amountMinor: number;
  occurredOn: string;
  currency: string;
  spaceId: string;
};
export type FundFlowResult = {
  flowId: string;
  kind: FundFlowKind;
  outstandingMinor: number;
  /** Exclude only the principal from economic income/expense. Fees remain separate. */
  principalTransactionIds: string[];
};

export function reconcileFundFlows(
  flows: FundFlow[],
  movements: FundMovement[],
  throughDate: string,
): FundFlowResult[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(throughDate)) throw new Error("Invalid cutoff date");
  const byId = new Map<string, FundFlow>();
  for (const flow of flows) {
    if (!flow.id || !flow.spaceId || !flow.currency || !["own_transit", "third_party"].includes(flow.kind) || byId.has(flow.id)) {
      throw new Error("Invalid or duplicate fund flow");
    }
    byId.set(flow.id, flow);
  }
  const seen = new Set<string>();
  const entries = new Map<string, FundMovement[]>();
  for (const movement of movements) {
    const flow = byId.get(movement.flowId);
    if (!flow || !movement.transactionId || seen.has(movement.transactionId)) throw new Error("Invalid or duplicate movement link");
    seen.add(movement.transactionId);
    if (movement.status !== "confirmed" || !Number.isSafeInteger(movement.amountMinor) || movement.amountMinor <= 0 ||
        movement.currency !== flow.currency || movement.spaceId !== flow.spaceId ||
        !/^\d{4}-\d{2}-\d{2}$/.test(movement.occurredOn) || !["origin", "settlement"].includes(movement.role)) {
      throw new Error("Invalid linked principal");
    }
    const expected = flow.kind === "own_transit"
      ? (movement.role === "origin" ? "expense" : "income")
      : (movement.role === "origin" ? "income" : "expense");
    if (movement.type !== expected) throw new Error("Movement direction does not match fund flow");
    const list = entries.get(flow.id) || [];
    list.push(movement);
    entries.set(flow.id, list);
  }
  return flows.map((flow) => {
    const allRows = entries.get(flow.id) || [];
    if (allRows.length && allRows.filter(row => row.role === "origin").length !== 1)
      throw new Error("A fund flow requires exactly one origin");
    const rows = allRows.filter((row) => row.occurredOn <= throughDate);
    // Dates are the ledger's available resolution. Aggregate each day before
    // checking for over-settlement so same-day ordering is immaterial.
    const daily = new Map<string, number>();
    for (const row of rows) {
      const amount = (daily.get(row.occurredOn) || 0) + (row.role === "origin" ? row.amountMinor : -row.amountMinor);
      if (!Number.isSafeInteger(amount)) throw new Error("Fund amount exceeds safe integer range");
      daily.set(row.occurredOn, amount);
    }
    let outstandingMinor = 0;
    for (const [, change] of [...daily].sort(([a], [b]) => a.localeCompare(b))) {
      outstandingMinor += change;
      if (!Number.isSafeInteger(outstandingMinor) || outstandingMinor < 0) throw new Error("Settlement exceeds available principal");
    }
    return { flowId: flow.id, kind: flow.kind, outstandingMinor, principalTransactionIds: rows.map((row) => row.transactionId) };
  });
}

export type FundLedgerTransaction = {
  id: string; type: string; status: string; amountMinor: number; occurredOn: string;
  currency: string; spaceId: string | null;
  accountType?: string; paymentMethod?: string | null; rechargeTaxMinor?: number; feeMinor?: number;
  obligationOccurrenceId?: string | null; taskId?: string | null; projectId?: string | null;
  goalId?: string | null; distributions?: readonly unknown[];
};
export type FundHistory = {
  obligations: readonly { id: string; kind: string; frequency: string; active: boolean; reservedMinor: number; spaceId?: string | null }[];
  occurrences: readonly { id: string; obligationId: string; status: string; expectedMinor: number; paidMinor: number; transactionId?: string | null }[];
};

/** Only a closed, single-use obligation with one exact confirmed payment may be superseded. */
export function eligibleHistoricalFundPayments(history: FundHistory, transactions: readonly FundLedgerTransaction[]) {
  const obligations = new Map(history.obligations.map(row => [row.id, row]));
  const occurrencesByObligation = new Map<string, FundHistory["occurrences"][number][]>();
  const paymentsByOccurrence = new Map<string, FundLedgerTransaction[]>();
  for (const row of history.occurrences) {
    const list = occurrencesByObligation.get(row.obligationId) || [];
    list.push(row); occurrencesByObligation.set(row.obligationId, list);
  }
  for (const row of transactions) if (row.status === "confirmed" && row.obligationOccurrenceId) {
    const list = paymentsByOccurrence.get(row.obligationOccurrenceId) || [];
    list.push(row); paymentsByOccurrence.set(row.obligationOccurrenceId, list);
  }
  const eligible = new Map<string, string>();
  for (const occurrence of history.occurrences) {
    const obligation = obligations.get(occurrence.obligationId);
    const payments = paymentsByOccurrence.get(occurrence.id) || [];
    const payment = payments[0];
    if (!obligation || obligation.frequency !== "once" || obligation.active || obligation.reservedMinor !== 0 ||
        !obligation.spaceId || occurrencesByObligation.get(obligation.id)?.length !== 1 || occurrence.status !== "paid" ||
        payments.length !== 1 || !payment || payment.spaceId !== obligation.spaceId ||
        !["income", "expense"].includes(obligation.kind) || payment.type !== obligation.kind ||
        !Number.isSafeInteger(occurrence.expectedMinor) || occurrence.expectedMinor <= 0 ||
        occurrence.expectedMinor !== occurrence.paidMinor || payment.amountMinor !== occurrence.paidMinor ||
        (occurrence.transactionId && occurrence.transactionId !== payment.id)) continue;
    eligible.set(payment.id, occurrence.id);
  }
  return eligible;
}

export type FundFlowLink = { id: string; flowId: string; transactionId: string; role: FundMovement["role"]; createdAt?: string };

/** Shared read model. Never infer links, and fail closed if persisted links are invalid. */
export function fundFlowAccounting(
  flows: FundFlow[], links: FundFlowLink[], transactions: FundLedgerTransaction[], throughDate: string, history?: FundHistory,
) {
  const eligible = history ? eligibleHistoricalFundPayments(history, transactions) : new Map<string, string>();
  const historicalOccurrenceIds = new Set<string>();
  const byId = new Map(transactions.map(t => [t.id, t]));
  const movements = links.map(link => {
    const transaction = byId.get(link.transactionId);
    if (!transaction || !transaction.spaceId || transaction.accountType === "credit" || transaction.paymentMethod === "recharge" ||
        (transaction.rechargeTaxMinor || 0) !== 0 || (transaction.type === "income" && (transaction.feeMinor || 0) !== 0) ||
        (transaction.obligationOccurrenceId && !eligible.has(transaction.id)) || transaction.taskId ||
        transaction.projectId || transaction.goalId || transaction.distributions?.length) {
      throw new Error("Linked principal has an incompatible financial relationship");
    }
    const historicalOccurrence = eligible.get(transaction.id);
    if (historicalOccurrence && transaction.occurredOn <= throughDate) historicalOccurrenceIds.add(historicalOccurrence);
    return { transactionId: transaction.id, flowId: link.flowId, role: link.role, type: transaction.type,
      status: transaction.status, amountMinor: transaction.amountMinor, occurredOn: transaction.occurredOn,
      currency: transaction.currency, spaceId: transaction.spaceId };
  });
  const results = reconcileFundFlows(flows, movements, throughDate);
  const principalTransactionIds = results.flatMap(result => result.principalTransactionIds);
  const ownTransitMinor = results.filter(result => result.kind === "own_transit").reduce((sum, result) => sum + result.outstandingMinor, 0);
  const thirdPartyOutstandingMinor = results.filter(result => result.kind === "third_party").reduce((sum, result) => sum + result.outstandingMinor, 0);
  if (!Number.isSafeInteger(ownTransitMinor) || !Number.isSafeInteger(thirdPartyOutstandingMinor)) throw new Error("Fund amount exceeds safe integer range");
  return { flows, links, results, principalTransactionIds, historicalOccurrenceIds: [...historicalOccurrenceIds], ownTransitMinor, thirdPartyOutstandingMinor };
}


export function fundHistoryForFinance(finance: import("./app-types.ts").FinanceState): FundHistory {
  const accountSpace = new Map(finance.spaces.filter(space => space.active).flatMap(space => space.accountIds.map(id => [id, space.id] as const)));
  return {
    obligations: (finance.spaceObligations || finance.obligations).map(o => ({ ...o, spaceId: o.effectiveSpaceId || o.spaceId || (o.accountId ? accountSpace.get(o.accountId) : null) || null })),
    occurrences: finance.occurrences,
  };
}

/** Recompute the same ledger at any requested cutoff without changing bank balances. */
export function fundFlowAccountingForFinance(finance: import("./app-types.ts").FinanceState, throughDate: string) {
  const stored = finance.fundFlowAccounting;
  if (!stored) return undefined;
  const accounts = new Map(finance.accounts.map(account => [account.id, account]));
  const accountSpace = new Map<string, string>();
  for (const space of finance.spaces) for (const id of space.accountIds) accountSpace.set(id, space.id);
  const ledger = finance.transactions.map(transaction => ({
    ...transaction, currency: accounts.get(transaction.accountId)?.currency || "", accountType: accounts.get(transaction.accountId)?.type,
    spaceId: accountSpace.get(transaction.accountId) || null,
  }));
  return fundFlowAccounting(stored.flows, stored.links, ledger, throughDate, fundHistoryForFinance(finance));
}
