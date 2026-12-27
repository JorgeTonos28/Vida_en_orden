import { fundFlowAccounting, type FundFlow, type FundFlowLink, type FundLedgerTransaction } from "../finance-funds-in-transit.ts";

type Row = Record<string, unknown>;
export type FundFlowQuery = (sql: string, ...bindings: unknown[]) => Promise<Row[]>;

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
  return fundFlowAccounting(flows, flowLinks, ledger, throughDate);
}
