import type { FinanceState } from "./app-types.ts";
import { fundFlowAccountingForFinance } from "./finance-funds-in-transit.ts";
import { economicMovementAmounts } from "./finance-economic-movements.ts";
import { calculateAccountBalance, calculateCommitments, dateInTimeZone, obligationActiveForMonth } from "./finance-math.ts";
import { effectiveTransactionDistributions } from "./domain/transaction-distribution.ts";
import { calculateSafetyBuffer } from "./finance-safety-buffer.ts";
import { calculateCashflowProjectionThroughDate, calculateExpectedIncomeDetailsThroughDate, type CashflowEvent, type ExpectedIncomeItem } from "./finance-projection.ts";

export type FinanceAvailabilityBudgetRow = {
  categoryId: string;
  manualAssignedMinor: number;
  manualBaseMinor: number;
  manualAdditionalMinor: number;
  obligationPlannedMinor: number;
  effectiveAssignedMinor: number;
  spentMinor: number;
  goalAllocatedMinor: number;
  remainingMinor: number;
  netRemainingMinor: number;
  excessMinor: number;
  taskAllocatedMinor: number;
  taskRemainderMinor: number;
  obligationCoveredRemainingMinor: number;
  obligationUncoveredRemainingMinor: number;
  obligationCoverageUnknownMinor: number;
  obligationCoverageUnknownRemainingMinor: number;
  freeRemainderMinor: number;
  conceptBreakdown: Array<Record<string, unknown>>;
};
export type FinanceAvailabilityExpenseObligation = {
  occurrenceId: string;
  obligationId: string;
  categoryId: string | null;
  dueDate: string;
  expectedMinor: number;
  paidMinor: number;
  remainingMinor: number;
  status: string;
  commitmentTreatment: "monthly_category_envelope" | "monthly_uncategorized_envelope" | "prior_month_arrears_envelope" | "excluded_closed";
};

export type FinanceAvailabilityAtDate = {
  status: "available" | "insufficient_history";
  asOfDate: string;
  includeUncertain: boolean;
  liquidMinor: number | null;
  committedMinor: number | null;
  uncommittedMinor: number | null;
  afterIncomeMinor: number | null;
  excludedIncomeMinor: number;
  budgetRemainingMinor: number | null;
  obligationReservedMinor: number | null;
  goalReservedMinor: number | null;
  safetyMinor: number | null;
  flowMinor: number | null;
  confirmedIncomeMinor: number | null;
  confirmedExpenseDebitMinor: number | null;
  budgetMonth: string;
  coveredByBudgetMinor: number | null;
  obligationCoverageMinor: number | null;
  obligationUncoveredMinor: number | null;
  obligationCoverageUnknownMinor: number | null;
  budgetBreakdown: FinanceAvailabilityBudgetRow[];
  expenseObligations: FinanceAvailabilityExpenseObligation[];
  expectedIncome: ExpectedIncomeItem[];
  excludedIncome: ExpectedIncomeItem[];
  closedIncome: ExpectedIncomeItem[];
  cashflowMode: "confirmed_history" | "projected" | null;
  cashflowProjectedMinor: number | null;
  cashflowOwnProjectedMinor: number | null;
  ownTransitMinor: number | null;
  thirdPartyOutstandingMinor: number | null;
  cashflowChangeMinor: number | null;
  cashflowEvents: CashflowEvent[];
  cashflowDetailsTruncated: boolean;
  reason?: string;
};

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`))
    && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}

function day(value: string | null | undefined) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? "" : dateInTimeZone(instant, "America/Santo_Domingo");
}
function isBeforeCutoff(value: string | null | undefined, asOfDate: string) {
  const date = day(value || "");
  return validDate(date) && date <= asOfDate;
}

function historicalLimitation(finance: FinanceState, asOfDate: string, today: string) {
  const accounts = finance.accounts.filter((account) => !account.archived && account.type !== "credit");
  if (accounts.length === 0) return "No hay cuentas líquidas para reconstruir el saldo.";
  if (accounts.some((account) => !validDate(account.openingBalanceDate))) {
    return "Una cuenta no conserva una fecha de saldo inicial válida.";
  }
  if (asOfDate < today && accounts.some((account) => !validDate(day(account.createdAt)) || day(account.createdAt) > asOfDate)) {
    return "Una cuenta se incorporó después de la fecha consultada; su saldo histórico no puede reconstruirse con certeza.";
  }
  if (asOfDate < today && finance.accounts.some((account) => account.type !== "credit"
    && day(account.createdAt) <= asOfDate && account.openingBalanceDate <= asOfDate
    && !isBeforeCutoff(account.updatedAt, asOfDate))) {
    return "Una cuenta cambió después de la fecha consultada y no hay una versión histórica del saldo inicial.";
  }
  if (accounts.some((account) => account.openingBalanceDate <= asOfDate && account.currency !== "DOP")) {
    return "Hay cuentas líquidas en una moneda distinta de DOP y el sistema no dispone de una conversión histórica para esa fecha.";
  }

  // Current rows are not historical snapshots. If a relevant row changed after the
  // requested day, fail closed instead of presenting today's configuration as past truth.
  if (asOfDate < today) {
    const archivedAccountsWithoutDate = finance.accounts.filter((account) => account.archived && account.type !== "credit"
      && day(account.createdAt) <= asOfDate && account.openingBalanceDate <= asOfDate)
      .some((account) => !finance.audits.some((audit) => audit.entityType === "account" && audit.entityId === account.id && audit.action === "archived"));
    if (archivedAccountsWithoutDate) return "No se conoce la fecha de archivo de una cuenta líquida.";
    if (!isBeforeCutoff(finance.settings.updatedAt, asOfDate)) {
      return "La configuración financiera cambió después de la fecha consultada.";
    }
    if (finance.budgetAllocations.some((row) => row.month === asOfDate.slice(0, 7)
      && (!isBeforeCutoff(row.createdAt, asOfDate) || !isBeforeCutoff(row.updatedAt, asOfDate)))) {
      return "Una asignación presupuestaria del mes se creó o modificó después de la fecha consultada.";
    }
    const relevantOccurrences = finance.occurrences.filter((row) => row.dueDate <= asOfDate || row.dueDate.startsWith(asOfDate.slice(0, 7)));
    const occurrenceIds = new Set(relevantOccurrences.map((row) => row.id));
    const relevantObligationIds = new Set([
      ...relevantOccurrences.map((row) => row.obligationId),
      ...finance.obligations.filter((row) => row.kind === "expense" && row.active && row.reservedMinor > 0).map((row) => row.id),
    ]);
    if (finance.obligations.some((row) => relevantObligationIds.has(row.id)
      && !isBeforeCutoff(row.updatedAt, asOfDate))) {
      return "Una obligación con vencimientos aplicables cambió después de la fecha consultada.";
    }
    if (finance.occurrences.some((row) => occurrenceIds.has(row.id)
      && ((!isBeforeCutoff(row.createdAt, asOfDate)) || (!isBeforeCutoff(row.updatedAt, asOfDate))))) {
      return "Un vencimiento aplicable se creó o modificó después de la fecha consultada.";
    }
    if (finance.goals.some((row) => !isBeforeCutoff(row.updatedAt, asOfDate))) {
      return "Una meta cambió después de la fecha consultada y no hay una versión histórica completa.";
    }
    if (finance.goalEntries.some((row) => row.occurredOn <= asOfDate && !isBeforeCutoff(row.updatedAt, asOfDate))) {
      return "Un aporte aplicable a una meta se modificó después de la fecha consultada.";
    }
    if (finance.transactions.some((row) => row.occurredOn <= asOfDate
      && (!validDate(day(row.createdAt)) || day(row.createdAt) > asOfDate))) {
      return "Hay movimientos fechados antes del corte, pero registrados después; no se puede afirmar el saldo histórico exacto.";
    }
    if (finance.transactions.some((row) => row.occurredOn <= asOfDate && row.status !== "voided"
      && !isBeforeCutoff(row.updatedAt, asOfDate))) {
      return "Un movimiento anterior al corte se editó después y no hay una versión histórica completa.";
    }
    if (finance.transactions.some((row) => row.occurredOn <= asOfDate && row.status === "voided" && !row.voidedAt)) {
      return "Un movimiento anulado no conserva la fecha de anulación necesaria para reconstruir el corte.";
    }
    if (finance.audits.some((audit) => day(audit.occurredAt) > asOfDate
      && ((audit.entityType === "transaction" && ["updated", "reclassified", "concept_reclassified", "voided"].includes(audit.action))
        || (audit.entityType === "budget" && ["set", "updated", "addition_created", "reconciled", "deleted"].includes(audit.action))))) {
      return "Hay cambios financieros posteriores que pueden alterar la clasificación o asignación histórica.";
    }
  }
  return null;
}

/**
 * Reconstructs available funds at a calendar-day cutoff using the same balance,
 * budget, obligation, goal, and income functions used by Finance. Task estimates
 * are intentionally absent: only ledger entries and real commitments participate.
 */
export function calculateFinanceAvailabilityAtDate(
  finance: FinanceState,
  asOfDate: string,
  includeUncertain = true,
  today = asOfDate,
): FinanceAvailabilityAtDate {
  const unavailable = (reason: string): FinanceAvailabilityAtDate => ({
    status: "insufficient_history", asOfDate, includeUncertain, liquidMinor: null, committedMinor: null,
    uncommittedMinor: null, afterIncomeMinor: null, excludedIncomeMinor: 0,
    budgetRemainingMinor: null, obligationReservedMinor: null, goalReservedMinor: null, safetyMinor: null,
    flowMinor: null, confirmedIncomeMinor: null, confirmedExpenseDebitMinor: null, budgetMonth: asOfDate.slice(0, 7), coveredByBudgetMinor: null,
    obligationCoverageMinor: null, obligationUncoveredMinor: null, obligationCoverageUnknownMinor: null, budgetBreakdown: [], expenseObligations: [],
    expectedIncome: [], excludedIncome: [], closedIncome: [], cashflowMode: null, cashflowProjectedMinor: null,
    cashflowOwnProjectedMinor: null, ownTransitMinor: null, thirdPartyOutstandingMinor: null,
    cashflowChangeMinor: null, cashflowEvents: [], cashflowDetailsTruncated: false, reason,
  });
  if (!validDate(asOfDate)) return unavailable("La fecha consultada no es válida.");
  const limitation = historicalLimitation(finance, asOfDate, today);
  if (limitation) return unavailable(limitation);

  let fundFlows: ReturnType<typeof fundFlowAccountingForFinance>;
  try { fundFlows = fundFlowAccountingForFinance(finance, asOfDate); }
  catch { return unavailable("Los vínculos de fondos requieren revisión antes de calcular la disponibilidad."); }
  const principalIds = new Set(fundFlows?.principalTransactionIds || []);
  const month = asOfDate.slice(0, 7);
  const allTransactions = finance.transactions.map((transaction) => {
    const voidedAfterCutoff = transaction.status === "voided" && transaction.voidedAt && day(transaction.voidedAt) > asOfDate;
    return { ...transaction, asOfStatus: transaction.status === "confirmed" || voidedAfterCutoff ? "confirmed" : transaction.status };
  }).filter((transaction) => transaction.occurredOn <= asOfDate && transaction.asOfStatus === "confirmed");
  const balanceTransactions = allTransactions.map((transaction) => ({
    type: transaction.type, accountId: transaction.accountId, destinationAccountId: transaction.destinationAccountId,
    amountMinor: transaction.amountMinor, rechargeTaxMinor: transaction.rechargeTaxMinor || 0,
    feeMinor: transaction.feeMinor, occurredOn: transaction.occurredOn, status: transaction.asOfStatus,
  }));
  const eligibleAccounts = finance.accounts.filter((account) => {
    if (account.type === "credit" || account.openingBalanceDate > asOfDate || day(account.createdAt) > asOfDate) return false;
    if (!account.archived) return true;
    const archivedAt = finance.audits.find((audit) => audit.entityType === "account" && audit.entityId === account.id && audit.action === "archived")?.occurredAt;
    return Boolean(archivedAt && day(archivedAt) > asOfDate);
  });
  const liquidMinor = eligibleAccounts.reduce((sum, account) => sum + calculateAccountBalance(
    account.id, account.openingBalanceMinor, account.openingBalanceDate, asOfDate, balanceTransactions,
  ), 0);

  const paidByOccurrence = new Map<string, number>();
  const allPaidByOccurrence = new Map<string, number>();
  for (const transaction of allTransactions) {
    if (!transaction.obligationOccurrenceId || (transaction.type !== "income" && transaction.type !== "expense")) continue;
    paidByOccurrence.set(transaction.obligationOccurrenceId, (paidByOccurrence.get(transaction.obligationOccurrenceId) || 0) + transaction.amountMinor);
  }
  for (const transaction of finance.transactions) {
    if (transaction.status !== "confirmed" || !transaction.obligationOccurrenceId || (transaction.type !== "income" && transaction.type !== "expense")) continue;
    allPaidByOccurrence.set(transaction.obligationOccurrenceId, (allPaidByOccurrence.get(transaction.obligationOccurrenceId) || 0) + transaction.amountMinor);
  }
  if (finance.occurrences.some((occurrence) => (allPaidByOccurrence.get(occurrence.id) || 0) !== Math.max(0, occurrence.paidMinor))) {
    return unavailable("El importe pagado de un vencimiento no concilia con sus movimientos confirmados vinculados.");
  }
  const occurrencesAtCutoff = finance.occurrences.map((occurrence) => {
    const paidMinor = paidByOccurrence.get(occurrence.id) || 0;
    const isCancelled = occurrence.status === "cancelled";
    // A persisted paid state is a closed business decision. A shortfall remains
    // historical variance; it must not reopen the occurrence as a forecast.
    const status = isCancelled ? "cancelled" : occurrence.status === "paid" ? "paid"
      : paidMinor >= occurrence.expectedMinor ? "paid" : paidMinor > 0 ? "partial" : "pending";
    return { ...occurrence, paidMinor, status };
  });

  const periodTransactions = allTransactions.filter((transaction) => transaction.occurredOn.startsWith(month));
  const spend = new Map<string, number>();
  const goalSpend = new Map<string, number>();
  const expenseSpends: Array<{ categoryId: string; amountMinor: number; conceptId?: string | null; spaceId?: string | null; taskId?: string | null; obligationOccurrenceId?: string | null; goalSpendMinor?: number }> = [];
  const spaceByAccount = new Map<string, string>();
  for (const space of finance.spaces) for (const accountId of space.accountIds) spaceByAccount.set(accountId, space.id);
  const selectedAccountIds = new Set(finance.accounts.map((account) => account.id));
  const addSpend = (id: string | null, amount: number) => {
    if (id === null) return;
    spend.set(id, (spend.get(id) || 0) + amount);
  };
  for (const transaction of periodTransactions) {
    if (!selectedAccountIds.has(transaction.accountId)) continue;
    if (transaction.type === "expense" && principalIds.has(transaction.id)) {
      addSpend(transaction.feeCategoryId, transaction.feeMinor);
      if (transaction.feeCategoryId && transaction.feeMinor > 0) expenseSpends.push({ categoryId: transaction.feeCategoryId, amountMinor: transaction.feeMinor, spaceId: spaceByAccount.get(transaction.accountId) || null });
      continue;
    }
    if (transaction.type === "expense") {
      const lines = effectiveTransactionDistributions(transaction, transaction.distributions);
      const taxMinor = Math.max(0, transaction.rechargeTaxMinor || 0);
      let goalLeft = transaction.goalReservationConsumedMinor || 0;
      for (const line of lines) {
        addSpend(line.categoryId, line.amountMinor);
        const goalSpendMinor = transaction.categoryId === line.categoryId ? Math.min(goalLeft, line.amountMinor) : 0;
        goalLeft -= goalSpendMinor;
        if (line.categoryId) expenseSpends.push({ categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: line.amountMinor,
          spaceId: spaceByAccount.get(transaction.accountId) || null, taskId: line.taskId,
          obligationOccurrenceId: transaction.obligationOccurrenceId, goalSpendMinor });
      }
      if (lines.length === 0 && transaction.categoryId) {
        expenseSpends.push({ categoryId: transaction.categoryId, conceptId: transaction.conceptId, amountMinor: transaction.amountMinor,
          spaceId: spaceByAccount.get(transaction.accountId) || null, taskId: transaction.taskId,
          obligationOccurrenceId: transaction.obligationOccurrenceId,
          goalSpendMinor: Math.min(transaction.amountMinor, transaction.goalReservationConsumedMinor || 0) });
      }
      addSpend(transaction.categoryId, taxMinor);
      addSpend(transaction.feeCategoryId, transaction.feeMinor);
      if (transaction.categoryId && taxMinor > 0) expenseSpends.push({ categoryId: transaction.categoryId,
        conceptId: transaction.conceptId, amountMinor: taxMinor, spaceId: spaceByAccount.get(transaction.accountId) || null,
        taskId: transaction.taskId, obligationOccurrenceId: transaction.obligationOccurrenceId });
      if (transaction.feeCategoryId && transaction.feeMinor > 0) expenseSpends.push({ categoryId: transaction.feeCategoryId,
        amountMinor: transaction.feeMinor, spaceId: spaceByAccount.get(transaction.accountId) || null });
      if (transaction.goalReservationConsumedMinor > 0 && transaction.categoryId) {
        goalSpend.set(transaction.categoryId, (goalSpend.get(transaction.categoryId) || 0) + transaction.goalReservationConsumedMinor);
      }
    } else if (transaction.type === "transfer") {
      addSpend(transaction.feeCategoryId || transaction.categoryId, transaction.feeMinor);
      const feeCategoryId = transaction.feeCategoryId || transaction.categoryId;
      if (feeCategoryId && transaction.feeMinor > 0) expenseSpends.push({ categoryId: feeCategoryId, amountMinor: transaction.feeMinor,
        spaceId: spaceByAccount.get(transaction.accountId) || null });
    }
  }

  const obligations = finance.obligations.filter((obligation) => !obligation.createdAt || day(obligation.createdAt) <= asOfDate);
  const obligationById = new Map(obligations.map((obligation) => [obligation.id, obligation]));
  const obligationPayments = periodTransactions.filter((transaction) => transaction.obligationOccurrenceId)
    .map((transaction) => ({ occurrenceId: transaction.obligationOccurrenceId!, amountMinor: transaction.amountMinor,
      occurredOn: transaction.occurredOn, status: "confirmed", categoryId: transaction.categoryId, conceptId: transaction.conceptId,
      spaceId: spaceByAccount.get(transaction.accountId) || null, taskId: transaction.taskId, coverageSnapshot: transaction.obligationCoverageSnapshot }));

  // Unpaid prior-month expense occurrences remain real liabilities. Add their
  // portion to this snapshot's commitment calculation without creating a budget row.
  const arrearsByBucket = new Map<string, { categoryId: string; conceptId: string | null; spaceId: string | null; amountMinor: number }>();
  for (const occurrence of occurrencesAtCutoff) {
    if (occurrence.dueDate >= `${month}-01` || occurrence.dueDate > asOfDate || occurrence.status === "cancelled") continue;
    const obligation = obligationById.get(occurrence.obligationId);
    if (!obligation || obligation.kind !== "expense" || !obligationActiveForMonth(obligation, occurrence.dueDate.slice(0, 7))) continue;
    const paidBeforeMonth = allTransactions.filter((transaction) => transaction.obligationOccurrenceId === occurrence.id
      && transaction.type === "expense" && transaction.occurredOn < `${month}-01`).reduce((sum, transaction) => sum + transaction.amountMinor, 0);
    const amountToCoverInCurrentMonth = Math.max(0, occurrence.expectedMinor - paidBeforeMonth);
    const categoryId = obligation.categoryId || "";
    const conceptId = obligation.conceptId || null;
    const spaceId = obligation.effectiveSpaceId || obligation.spaceId || null;
    const key = JSON.stringify([categoryId, spaceId, conceptId]);
    const bucket = arrearsByBucket.get(key) || { categoryId, conceptId, spaceId, amountMinor: 0 };
    bucket.amountMinor += amountToCoverInCurrentMonth;
    arrearsByBucket.set(key, bucket);
  }
  const budgets = finance.budgetAllocations.filter((allocation) => allocation.month === month)
    .map((allocation) => ({ id: allocation.id, categoryId: allocation.categoryId, assignedMinor: allocation.assignedMinor,
      allocationType: allocation.allocationType, conceptId: allocation.conceptId, spaceId: allocation.spaceId }));
  for (const [index, bucket] of [...arrearsByBucket.values()].entries()) budgets.push({ id: `arrears-${index}`, categoryId: bucket.categoryId,
    assignedMinor: bucket.amountMinor, allocationType: "additional" as const, conceptId: bucket.conceptId, spaceId: bucket.spaceId });

  const goalReservedById = new Map<string, number>();
  for (const entry of finance.goalEntries) {
    if (entry.occurredOn > asOfDate) continue;
    const voidedBeforeOrOnCutoff = entry.voidedAt && day(entry.voidedAt) <= asOfDate;
    if (!voidedBeforeOrOnCutoff) goalReservedById.set(entry.goalId, (goalReservedById.get(entry.goalId) || 0) + entry.amountMinor);
  }
  for (const transaction of allTransactions) {
    if (transaction.type === "expense" && transaction.goalId && transaction.goalReservationConsumedMinor > 0) {
      goalReservedById.set(transaction.goalId, Math.max(0, (goalReservedById.get(transaction.goalId) || 0) - transaction.goalReservationConsumedMinor));
    }
  }
  const goals = finance.goals.filter((goal) => !goal.createdAt || day(goal.createdAt) <= asOfDate).map((goal) => {
    const reservedMinor = goalReservedById.get(goal.id) || 0;
    return { id: goal.id, status: reservedMinor > 0 ? "active" : goal.status, reservedMinor, categoryId: goal.categoryId, spaceId: goal.effectiveSpaceId || goal.spaceId, coveredByBudget: goal.coveredByBudget };
  });
  const goalSpaceById = new Map(goals.map((goal) => [goal.id, goal.spaceId || null]));
  const goalContributions = finance.goalEntries.filter((entry) => entry.occurredOn <= asOfDate && (!entry.voidedAt || day(entry.voidedAt) > asOfDate))
    .map((entry) => ({ goalId: entry.goalId, amountMinor: entry.amountMinor, occurredOn: entry.occurredOn, spaceId: goalSpaceById.get(entry.goalId) || null }));
  const safetyMinor = calculateSafetyBuffer({ accounts: finance.accounts, spaces: finance.spaces, selectedSpaceId: finance.selectedSpaceId, legacyMinor: finance.legacySafetyBufferMinor ?? finance.settings.safetyBufferMinor });
  const result = calculateCommitments({
    // Availability protects the selected month's full budget horizon. Due dates
    // shape cashflow, but do not make already-committed funds temporarily free.
    month, liquidMinor, safetyMinor, thirdPartyOutstandingMinor: fundFlows?.thirdPartyOutstandingMinor || 0,
    budgets, expenseSpendByCategory: spend, expenseSpends, goalSpendByCategory: goalSpend,
    taskBudgetAllocations: finance.taskBudgetAllocations.filter((item) => item.month === month).map((item) => ({ taskId: item.taskId, budgetId: item.budgetId, amountMinor: item.amountMinor })),
    obligations: obligations.map((item) => ({ id: item.id, kind: item.kind, active: item.active, stoppedFromMonth: item.stoppedFromMonth, reservedMinor: item.reservedMinor, categoryId: item.categoryId, conceptId: item.conceptId || null, budgetCoverageScope: item.budgetCoverageScope || null, spaceId: item.effectiveSpaceId || item.spaceId || null, coveredByBudget: item.coveredByBudget, reserveMonth: item.reserveMonth })),
    obligationOccurrences: occurrencesAtCutoff.map((item) => ({ id: item.id, obligationId: item.obligationId, dueDate: item.dueDate, expectedMinor: item.expectedMinor, paidMinor: item.paidMinor, status: item.status })),
    obligationPayments, goals, goalContributions,
  });
  const expectedIncome = calculateExpectedIncomeDetailsThroughDate(
    obligations, occurrencesAtCutoff, asOfDate, includeUncertain,
  );
  const cashflow = calculateCashflowProjectionThroughDate(finance, asOfDate, today, includeUncertain, liquidMinor, 100);
  const flowMinor = periodTransactions.reduce((sum, transaction) => {
    if (!selectedAccountIds.has(transaction.accountId)) return sum;
    const amounts = economicMovementAmounts(transaction, principalIds);
    return sum + amounts.incomeMinor - amounts.expenseMinor;
  }, 0);
  const confirmedIncomeMinor = allTransactions.reduce((sum, transaction) => sum + economicMovementAmounts(transaction, principalIds).incomeMinor, 0);
  const confirmedExpenseDebitMinor = allTransactions.filter((transaction) => transaction.type === "expense")
    .reduce((sum, transaction) => sum + transaction.amountMinor + (transaction.rechargeTaxMinor || 0) + transaction.feeMinor, 0);
  const expenseObligations: FinanceAvailabilityExpenseObligation[] = occurrencesAtCutoff.flatMap((occurrence) => {
    const obligation = obligationById.get(occurrence.obligationId);
    const dueMonth = occurrence.dueDate.slice(0, 7);
    if (!obligation || obligation.kind !== "expense" || !obligationActiveForMonth(obligation, dueMonth) || dueMonth > month) return [];
    const remainingMinor = occurrence.status === "paid" || occurrence.status === "cancelled" ? 0 : Math.max(0, occurrence.expectedMinor - occurrence.paidMinor);
    const commitmentTreatment = occurrence.status === "paid" || occurrence.status === "cancelled" ? "excluded_closed"
      : dueMonth < month ? "prior_month_arrears_envelope"
        : obligation.categoryId ? "monthly_category_envelope" : "monthly_uncategorized_envelope";
    return [{ occurrenceId: occurrence.id, obligationId: obligation.id, categoryId: obligation.categoryId, dueDate: occurrence.dueDate,
      expectedMinor: occurrence.expectedMinor, paidMinor: occurrence.paidMinor, remainingMinor, status: occurrence.status, commitmentTreatment }];
  });

  return {
    status: "available", asOfDate, includeUncertain, liquidMinor, committedMinor: result.committedMinor,
    uncommittedMinor: result.uncommittedMinor, afterIncomeMinor: result.uncommittedMinor + expectedIncome.remainingMinor,
    excludedIncomeMinor: expectedIncome.excludedMinor, budgetRemainingMinor: result.budgetRemainingMinor,
    obligationReservedMinor: result.obligationReservedMinor, goalReservedMinor: result.goalReservedMinor,
    safetyMinor, flowMinor, confirmedIncomeMinor, confirmedExpenseDebitMinor, budgetMonth: month,
    coveredByBudgetMinor: result.coveredByBudgetMinor, obligationCoverageMinor: result.obligationCoverageMinor,
    obligationUncoveredMinor: result.obligationUncoveredMinor, obligationCoverageUnknownMinor: result.obligationCoverageUnknownMinor, budgetBreakdown: result.budgetRows, expenseObligations,
    expectedIncome: expectedIncome.considered, excludedIncome: expectedIncome.excluded, closedIncome: expectedIncome.closed,
    cashflowMode: cashflow.mode, cashflowProjectedMinor: cashflow.balanceMinor, cashflowChangeMinor: cashflow.changeMinor,
    cashflowOwnProjectedMinor: cashflow.balanceMinor - (fundFlows?.thirdPartyOutstandingMinor || 0),
    ownTransitMinor: fundFlows?.ownTransitMinor || 0, thirdPartyOutstandingMinor: fundFlows?.thirdPartyOutstandingMinor || 0,
    cashflowEvents: cashflow.events, cashflowDetailsTruncated: cashflow.truncated,
  };
}
