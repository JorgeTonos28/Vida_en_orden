import { fundFlowAccounting, type FundFlow, type FundFlowLink, type FundLedgerTransaction, type FundHistory } from "../finance-funds-in-transit.ts";

type Row = Record<string, unknown>;
export type FundFlowQuery = (sql: string, ...bindings: unknown[]) => Promise<Row[]>;

/** Shared normalization for the R3 validator, read model and backup validation. */
export function fundHistoryFromRows(obligations: Row[], occurrences: Row[], accountSpaces: ReadonlyMap<string, string>, activeSpaces: ReadonlySet<string>): FundHistory {
  return {
    obligations: obligations.map(row => ({
      id: String(row.id), kind: String(row.kind), frequency: String(row.frequency), active: Number(row.active) === 1,
      reservedMinor: Number(row.reserved_minor || 0),
      spaceId: activeSpaces.has(String(row.space_id || "")) ? String(row.space_id) : accountSpaces.get(String(row.account_id || "")) || null,
    })),
    occurrences: occurrences.map(row => ({
      id: String(row.id), obligationId: String(row.obligation_id), status: String(row.status),
      expectedMinor: Number(row.expected_minor), paidMinor: Number(row.paid_minor),
      transactionId: row.transaction_id ? String(row.transaction_id) : null,
    })),
  };
}

export async function readFundFlowHistory(query: FundFlowQuery, ownerId: string, accountSpaces: ReadonlyMap<string, string>) {
  const [obligations, occurrences, spaces] = await Promise.all([
    query("SELECT id,kind,frequency,active,reserved_minor,space_id,account_id FROM finance_obligations WHERE owner_id=?", ownerId),
    query("SELECT id,obligation_id,status,expected_minor,paid_minor,transaction_id FROM finance_obligation_occurrences WHERE owner_id=?", ownerId),
    query("SELECT id FROM finance_spaces WHERE owner_id=? AND active=1", ownerId),
  ]);
  return fundHistoryFromRows(obligations, occurrences, accountSpaces, new Set(spaces.map(row => String(row.id))));
}

/** Reads only owner-scoped records. No matching by amount or description. */
export async function readFundFlowAccounting(query: FundFlowQuery, ownerId: string, spaceId: string | null, throughDate: string) {
  const columns = await query("PRAGMA table_info(finance_fund_flows)");
  if (!columns.some(column => column.name === "space_id")) return undefined;
  const flowRows = await query(
    `SELECT * FROM finance_fund_flows WHERE owner_id=?${spaceId ? " AND space_id=?" : ""} ORDER BY id`,
    ownerId, ...(spaceId ? [spaceId] : []),
  );
  if (!flowRows.length) return fundFlowAccounting([], [], [], throughDate);
  // Restrict links in memory after the owner-scoped read; avoid unbounded IN parameters.
  const [links, transactions, accounts, assignments, distributions] = await Promise.all([
    query("SELECT * FROM finance_fund_flow_links WHERE owner_id=? ORDER BY id", ownerId),
    query("SELECT * FROM finance_transactions WHERE owner_id=? ORDER BY id", ownerId),
    query("SELECT id,currency,type FROM finance_accounts WHERE owner_id=?", ownerId),
    query("SELECT account_id,space_id FROM finance_space_accounts WHERE owner_id=?", ownerId),
    query("SELECT transaction_id FROM finance_transaction_distributions WHERE owner_id=?", ownerId),
  ]);
  const flows = flowRows.map(row => ({ id: String(row.id), kind: String(row.kind) as FundFlow["kind"],
    currency: String(row.currency), spaceId: String(row.space_id), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }));
  const flowIds = new Set(flows.map(flow => flow.id));
  const flowLinks = links.filter(row => flowIds.has(String(row.flow_id))).map(row => ({
    id: String(row.id), flowId: String(row.flow_id), transactionId: String(row.transaction_id), role: String(row.role) as FundFlowLink["role"], createdAt: String(row.created_at),
  }));
  const accountById = new Map(accounts.map(row => [String(row.id), row]));
  const spaceByAccount = new Map(assignments.map(row => [String(row.account_id), String(row.space_id)]));
  const distributed = new Set(distributions.map(row => String(row.transaction_id)));
  const ledger: FundLedgerTransaction[] = transactions.map(row => ({
    id: String(row.id), type: String(row.type), status: String(row.status), amountMinor: Number(row.amount_minor),
    occurredOn: String(row.occurred_on), currency: String(accountById.get(String(row.account_id))?.currency || ""),
    accountType: String(accountById.get(String(row.account_id))?.type || ""), paymentMethod: String(row.payment_method || "standard"),
    rechargeTaxMinor: Number(row.recharge_tax_minor || 0), feeMinor: Number(row.fee_minor || 0),
    spaceId: spaceByAccount.get(String(row.account_id)) || null,
    obligationOccurrenceId: row.obligation_occurrence_id ? String(row.obligation_occurrence_id) : null,
    taskId: row.task_id ? String(row.task_id) : null, projectId: row.project_id ? String(row.project_id) : null,
    goalId: row.goal_id ? String(row.goal_id) : null, distributions: distributed.has(String(row.id)) ? [true] : [],
  }));
  const history = ledger.some(row => row.obligationOccurrenceId) ? await readFundFlowHistory(query, ownerId, spaceByAccount) : undefined;
  return fundFlowAccounting(flows, flowLinks, ledger, throughDate, history);
}
