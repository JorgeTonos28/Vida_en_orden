import { readPaymentCoverageSnapshot, type BudgetCoverageScope, type PaymentCoverageSnapshot } from "./budget-coverage.ts";

export type BalanceTransaction = {
  type: string;
  accountId: string;
  destinationAccountId: string | null;
  amountMinor: number;
  feeMinor?: number;
  rechargeTaxMinor?: number;
  occurredOn: string;
  status: string;
};

export type TransferFeeSettings = {
  transferSameBankRateBps: number;
  transferAchRateBps: number;
  transferLbtrSurchargeMinor: number;
  transferBankFees: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }>;
  bankTransferFees?: Record<string, { sameBankRateBps?: number; default?: { achRateBps: number; lbtrSurchargeMinor: number }; destinations?: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }> }>;
};

export type TransferFeeTerms = { rateBps: number; surchargeMinor: number };

export function normalizeBankName(value: string | null | undefined) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
}

export function transferFeeTermsFor(
  mode: string,
  sourceBank: string | null | undefined,
  destinationBank: string | null | undefined,
  settings: TransferFeeSettings,
  sourceBankId?: string | null,
  destinationBankId?: string | null,
): TransferFeeTerms {
  const source = sourceBankId ? settings.bankTransferFees?.[sourceBankId] : undefined;
  const destinationOverride = destinationBankId ? source?.destinations?.[destinationBankId] : undefined;
  if (mode === "same_bank") return { rateBps: Math.max(0, source?.sameBankRateBps ?? settings.transferSameBankRateBps), surchargeMinor: 0 };
  const profile = Object.entries(settings.transferBankFees || {}).find(([name]) => normalizeBankName(name) === normalizeBankName(destinationBank));
  const bankProfile = destinationOverride ?? source?.default;
  const achRateBps = bankProfile?.achRateBps ?? profile?.[1].achRateBps ?? settings.transferAchRateBps ?? 0;
  const surchargeMinor = mode === "lbtr" ? Math.max(0, bankProfile?.lbtrSurchargeMinor ?? profile?.[1].lbtrSurchargeMinor ?? settings.transferLbtrSurchargeMinor ?? 0) : 0;
  return { rateBps: Math.max(0, achRateBps), surchargeMinor };
}

export function transferFeeFromTerms(amountMinor: number, terms: TransferFeeTerms) {
  const amount = Math.max(0, Math.round(amountMinor || 0));
  const percentageMinor = Math.max(0, Math.round(amount * Math.max(0, terms.rateBps || 0) / 10_000));
  return percentageMinor + Math.max(0, Math.round(terms.surchargeMinor || 0));
}

export function transferFeeFor(
  mode: string,
  sourceBank: string | null | undefined,
  destinationBank: string | null | undefined,
  amountMinor: number,
  settings: TransferFeeSettings,
  sourceBankId?: string | null,
  destinationBankId?: string | null,
) {
  return transferFeeFromTerms(amountMinor, transferFeeTermsFor(mode, sourceBank, destinationBank, settings, sourceBankId, destinationBankId));
}

/** Parse user-entered DOP amounts without binary-float rounding. */
export function decimalToMinor(value: string) {
  const normalized = value.trim();
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(normalized);
  if (!match) return 0;
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || "").padEnd(2, "0") || "0");
  const minor = whole * BigInt(100) + fraction;
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : Number.MAX_SAFE_INTEGER;
}

/** Parse a percentage with up to two decimal places into integer basis points. */
export function percentToBasisPoints(value: string) {
  return decimalToMinor(value);
}

/** Apply basis points to integer centavos using explicit half-up centavo rounding. */
export function calculateRateMinor(amountMinor: number, rateBps: number) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || !Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10_000) return 0;
  return Number((BigInt(amountMinor) * BigInt(rateBps) + BigInt(5_000)) / BigInt(10_000));
}

export type IncomeBudgetObligation = { id: string; title: string; kind: string; categoryId: string | null; active?: boolean; stoppedFromMonth?: string | null; incomePaymentMode?: string; expensePaymentMode?: string };
export type IncomeBudgetOccurrence = { id: string; obligationId: string; dueDate: string; expectedMinor: number; paidMinor: number; status?: string };
export type IncomeBudgetRow = {
  id: string; month: string; obligationId: string; title: string; categoryId: string | null;
  expectedMinor: number; receivedMinor: number; remainingMinor: number; paymentMode: string; status: string; stoppedFromMonth: string | null;
};

export function calculateIncomeBudgetRows(obligations: IncomeBudgetObligation[], occurrences: IncomeBudgetOccurrence[]): IncomeBudgetRow[] {
  const byId = new Map(obligations.map((obligation) => [obligation.id, obligation]));
  return occurrences.flatMap((occurrence) => {
    const obligation = byId.get(occurrence.obligationId);
    if (!obligation || obligation.kind !== "income") return [];
    const month = occurrence.dueDate.slice(0, 7);
    const historicalReceipt = occurrence.status === "paid" || occurrence.status === "cancelled" && occurrence.paidMinor > 0;
    if (!obligationActiveForMonth({ active: obligation.active ?? true, stoppedFromMonth: obligation.stoppedFromMonth }, month) && !historicalReceipt) return [];
    if (occurrence.status === "cancelled" && occurrence.paidMinor <= 0) return [];
    const expectedMinor = Math.max(0, occurrence.expectedMinor);
    const receivedMinor = Math.max(0, occurrence.paidMinor);
    return [{
      id: `income-${occurrence.id}`,
      month: occurrence.dueDate.slice(0, 7),
      obligationId: occurrence.obligationId,
      title: obligation.title,
      categoryId: obligation.categoryId,
      expectedMinor,
      receivedMinor,
      remainingMinor: occurrence.status === "paid" || occurrence.status === "cancelled" ? 0 : Math.max(0, expectedMinor - receivedMinor),
      paymentMode: obligation.incomePaymentMode === "variable" ? "variable" : "fixed",
      status: String(occurrence.status || (receivedMinor ? "partial" : "pending")),
      stoppedFromMonth: obligation.stoppedFromMonth || null,
    }];
  });
}

/** Remaining income expected for a given month, excluding amounts already received. */
export function calculateRemainingIncomeForMonth(rows: Pick<IncomeBudgetRow, "month" | "remainingMinor">[], month: string) {
  return rows
    .filter((row) => row.month === month)
    .reduce((sum, row) => sum + Math.max(0, row.remainingMinor), 0);
}

export type BudgetCommitment = { id?: string; categoryId: string; assignedMinor: number; allocationType?: "base" | "additional"; conceptId?: string | null; spaceId?: string | null };
export type ObligationCommitment = {
  id: string;
  kind: string;
  active: boolean;
  reservedMinor: number;
  categoryId: string | null;
  conceptId?: string | null;
  /** Explicit category-wide eligibility; null with no concept remains unclassified. */
  budgetCoverageScope?: BudgetCoverageScope;
  spaceId?: string | null;
  coveredByBudget: boolean;
  reserveMonth: string;
  stoppedFromMonth?: string | null;
};
export type ObligationOccurrenceCommitment = {
  id: string;
  obligationId: string;
  dueDate: string;
  expectedMinor: number;
  paidMinor: number;
  status: string;
};
export type ObligationPayment = { occurrenceId: string; amountMinor: number; occurredOn: string; status: string; categoryId?: string | null; conceptId?: string | null; spaceId?: string | null; taskId?: string | null; coverageSnapshot?: PaymentCoverageSnapshot | null };
export type BudgetExpenseCommitment = { categoryId: string; amountMinor: number; conceptId?: string | null; spaceId?: string | null; taskId?: string | null; obligationOccurrenceId?: string | null; goalSpendMinor?: number };
export type TaskBudgetCommitment = { taskId: string; budgetId: string; amountMinor: number };
export type GoalCommitment = {
  id: string;
  status: string;
  reservedMinor: number;
  categoryId: string | null;
  spaceId?: string | null;
  coveredByBudget: boolean;
};
export type GoalContribution = { goalId: string; amountMinor: number; occurredOn: string; spaceId?: string | null };

export function obligationActiveForMonth(obligation: { active: boolean; stoppedFromMonth?: string | null }, month: string) {
  if (obligation.stoppedFromMonth) return month < obligation.stoppedFromMonth;
  return obligation.active;
}

export function dateInTimeZone(value = new Date(), timeZone = "America/Santo_Domingo") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function nextRecurringDate(source: string, frequency: string) {
  const [year, month, day] = source.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Fecha de recurrencia inválida");
  if (frequency === "weekly") {
    const date = new Date(Date.UTC(year, month - 1, day + 7, 12));
    return date.toISOString().slice(0, 10);
  }
  const targetYear = frequency === "yearly" ? year + 1 : year + Math.floor(month / 12);
  const targetMonthIndex = frequency === "yearly" ? month - 1 : month % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0, 12)).getUTCDate();
  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

export function calculateAccountBalance(
  accountId: string,
  openingBalanceMinor: number,
  openingBalanceDate: string,
  asOfDate: string,
  transactions: BalanceTransaction[],
) {
  let balance = openingBalanceMinor;
  for (const transaction of transactions) {
    if (transaction.status !== "confirmed" || transaction.occurredOn < openingBalanceDate || transaction.occurredOn > asOfDate) continue;
    if (transaction.type === "income" && transaction.accountId === accountId) balance += transaction.amountMinor;
    if (transaction.type === "expense" && transaction.accountId === accountId) balance -= transaction.amountMinor + (transaction.rechargeTaxMinor || 0) + (transaction.feeMinor || 0);
    if (transaction.type === "adjustment" && transaction.accountId === accountId) balance += transaction.amountMinor;
    if (transaction.type === "transfer" && transaction.accountId === accountId) balance -= transaction.amountMinor + (transaction.feeMinor || 0);
    if (transaction.type === "transfer" && transaction.destinationAccountId === accountId) balance += transaction.amountMinor;
  }
  return balance;
}

export function consumeReservation(reservedMinor: number, paidMinor: number) {
  const consumedMinor = Math.min(Math.max(0, reservedMinor), Math.max(0, paidMinor));
  return { consumedMinor, remainingReservedMinor: Math.max(0, reservedMinor - consumedMinor) };
}

export function calculateCommitments(input: {
  month: string;
  /** Optional due-date cutoff for consumers that explicitly model a partial-period envelope. */
  throughDate?: string;
  liquidMinor: number;
  safetyMinor: number;
  thirdPartyOutstandingMinor?: number;
  budgets: BudgetCommitment[];
  expenseSpendByCategory?: Map<string, number>;
  expenseSpends?: BudgetExpenseCommitment[];
  taskBudgetAllocations?: TaskBudgetCommitment[];
  goalSpendByCategory?: Map<string, number>;
  obligations: ObligationCommitment[];
  obligationOccurrences: ObligationOccurrenceCommitment[];
  obligationPayments: ObligationPayment[];
  goals: GoalCommitment[];
  goalContributions: GoalContribution[];
}) {
  type BudgetGroup = {
    categoryId: string; spaceId: string | null; conceptId: string | null;
    assignedMinor: number; baseMinor: number; additionalMinor: number; taskAllocatedMinor: number;
    taskAllocationByTask: Map<string, number>; spentMinor: number; goalSpentMinor: number;
    taskSpentByTask: Map<string, number>; taskNonObligationSpentByTask: Map<string, number>;
    ordinarySpendMinor: number; linkedTaskPaidByTask: Map<string, number>;
    obligationPlannedMinor: number; obligationEligiblePaidMinor: number; obligationEligiblePendingMinor: number;
    obligationCoverageUnknownPaidMinor: number; obligationCoverageUnknownPendingMinor: number;
    obligationPaidMinor: number; linkedTaskPaidMinor: number; directCoverageMinor: number;
    genericCoverageMinor: number; genericCoverageOutMinor: number; goalAllocatedMinor: number;
  };
  const groupKey = (categoryId: string, spaceId?: string | null, conceptId?: string | null) =>
    JSON.stringify([categoryId, spaceId || null, conceptId || null]);
  const groups = new Map<string, BudgetGroup>();
  const getGroup = (categoryId: string, spaceId?: string | null, conceptId?: string | null) => {
    const key = groupKey(categoryId, spaceId, conceptId);
    let group = groups.get(key);
    if (!group) {
      group = { categoryId, spaceId: spaceId || null, conceptId: conceptId || null, assignedMinor: 0, baseMinor: 0,
        additionalMinor: 0, taskAllocatedMinor: 0, taskAllocationByTask: new Map(), spentMinor: 0, goalSpentMinor: 0,
        taskSpentByTask: new Map(), taskNonObligationSpentByTask: new Map(), ordinarySpendMinor: 0, linkedTaskPaidByTask: new Map(),
        obligationPlannedMinor: 0, obligationEligiblePaidMinor: 0, obligationEligiblePendingMinor: 0,
        obligationCoverageUnknownPaidMinor: 0, obligationCoverageUnknownPendingMinor: 0,
        obligationPaidMinor: 0, linkedTaskPaidMinor: 0, directCoverageMinor: 0, genericCoverageMinor: 0,
        genericCoverageOutMinor: 0, goalAllocatedMinor: 0 };
      groups.set(key, group);
    }
    return group;
  };

  const budgetById = new Map<string, BudgetCommitment>();
  for (const budget of input.budgets) {
    const group = getGroup(budget.categoryId, budget.spaceId, budget.conceptId);
    const amount = Math.max(0, budget.assignedMinor);
    group.assignedMinor += amount;
    if (budget.allocationType === "additional") group.additionalMinor += amount;
    else group.baseMinor += amount;
    if (budget.id) budgetById.set(budget.id, budget);
  }
  for (const allocation of input.taskBudgetAllocations || []) {
    const budget = budgetById.get(allocation.budgetId);
    if (!budget || allocation.amountMinor <= 0) continue;
    const group = getGroup(budget.categoryId, budget.spaceId, budget.conceptId);
    group.taskAllocatedMinor += allocation.amountMinor;
    group.taskAllocationByTask.set(allocation.taskId, (group.taskAllocationByTask.get(allocation.taskId) || 0) + allocation.amountMinor);
  }

  const expenses: BudgetExpenseCommitment[] = input.expenseSpends || [...(input.expenseSpendByCategory || new Map<string, number>()).entries()].map(([categoryId, amountMinor]) => ({ categoryId, amountMinor }));
  const rawCategorySpend = new Map<string, number>();
  for (const expense of expenses) {
    const amount = Math.max(0, expense.amountMinor);
    if (amount <= 0) continue;
    const group = getGroup(expense.categoryId, expense.spaceId, expense.conceptId);
    const goalSpent = Math.min(amount, Math.max(0, expense.goalSpendMinor || 0));
    group.spentMinor += amount;
    group.goalSpentMinor += goalSpent;
    if (expense.taskId) {
      group.taskSpentByTask.set(expense.taskId, (group.taskSpentByTask.get(expense.taskId) || 0) + amount);
      if (!expense.obligationOccurrenceId) group.taskNonObligationSpentByTask.set(expense.taskId,
        (group.taskNonObligationSpentByTask.get(expense.taskId) || 0) + Math.max(0, amount - goalSpent));
    }
    if (!expense.taskId && !expense.obligationOccurrenceId) group.ordinarySpendMinor += Math.max(0, amount - goalSpent);
    rawCategorySpend.set(expense.categoryId, (rawCategorySpend.get(expense.categoryId) || 0) + amount);
  }
  if (!input.expenseSpends) {
    for (const [categoryId, amount] of input.expenseSpendByCategory || []) rawCategorySpend.set(categoryId, Math.max(0, amount));
  }

  const obligationById = new Map(input.obligations.map((obligation) => [obligation.id, obligation]));
  const obligationsDueThisMonth = new Set<string>();
  const paymentsByOccurrence = new Map<string, ObligationPayment[]>();
  for (const payment of input.obligationPayments) {
    if (payment.status !== "confirmed" || !payment.occurredOn.startsWith(input.month)) continue;
    const list = paymentsByOccurrence.get(payment.occurrenceId) || [];
    list.push(payment);
    paymentsByOccurrence.set(payment.occurrenceId, list);
  }
  for (const occurrence of input.obligationOccurrences) {
    const obligation = obligationById.get(occurrence.obligationId);
    if (!obligation || obligation.kind !== "expense") continue;
    const dueThisMonth = occurrence.dueDate.startsWith(input.month);
    const currentPayments = paymentsByOccurrence.get(occurrence.id) || [];
    const paidThisMonth = currentPayments.reduce((sum, payment) => sum + Math.max(0, payment.amountMinor), 0);
    const activeForDueMonth = dueThisMonth && obligationActiveForMonth(obligation, input.month);
    const overdue = occurrence.dueDate.slice(0, 7) < input.month &&
      obligationActiveForMonth(obligation, occurrence.dueDate.slice(0, 7)) &&
      occurrence.status !== "paid" && occurrence.status !== "cancelled";
    const settledHistory = occurrence.paidMinor > 0 && (occurrence.status === "paid" || occurrence.status === "cancelled");
    if (!activeForDueMonth && !overdue && !settledHistory && paidThisMonth <= 0) continue;
    if (activeForDueMonth || overdue) obligationsDueThisMonth.add(obligation.id);
    if (input.throughDate && dueThisMonth && occurrence.dueDate > input.throughDate && paidThisMonth <= 0) continue;
    const pending = (activeForDueMonth || overdue) && occurrence.status !== "paid" && occurrence.status !== "cancelled"
      ? Math.max(0, occurrence.expectedMinor - occurrence.paidMinor) : 0;
    const categoryId = obligation.categoryId || "";
    const classifiedForBudget = !!obligation.conceptId || obligation.budgetCoverageScope === "general" || obligation.budgetCoverageScope === "additional";
    if (pending > 0) {
      const group = getGroup(categoryId, obligation.spaceId, obligation.conceptId);
      group.obligationPlannedMinor += pending;
      if (!classifiedForBudget) group.obligationCoverageUnknownPendingMinor += pending;
      else if (obligation.coveredByBudget && obligation.budgetCoverageScope !== "additional") group.obligationEligiblePendingMinor += pending;
    }
    for (const payment of currentPayments) {
      const amount = Math.max(0, payment.amountMinor);
      if (amount <= 0) continue;
      const snapshot = readPaymentCoverageSnapshot(payment.coverageSnapshot);
      const paymentCategoryId = payment.categoryId || obligation.categoryId || "";
      const paymentSpaceId = obligation.spaceId || payment.spaceId || null;
      const paymentConceptId = snapshot === "general" ? null : payment.conceptId || null;
      const group = getGroup(paymentCategoryId, paymentSpaceId, paymentConceptId);
      group.obligationPlannedMinor += amount;
      group.obligationPaidMinor += amount;
      if (snapshot === "unknown" || (snapshot === "specific" && !paymentConceptId)) {
        group.obligationCoverageUnknownPaidMinor += amount;
      } else if (snapshot === "specific" || snapshot === "general") {
        group.obligationEligiblePaidMinor += amount;
        if (payment.taskId) group.linkedTaskPaidByTask.set(payment.taskId,
          (group.linkedTaskPaidByTask.get(payment.taskId) || 0) + amount);
      }
    }
  }

  const goalById = new Map(input.goals.map((goal) => [goal.id, goal]));
  for (const contribution of input.goalContributions) {
    const goal = goalById.get(contribution.goalId);
    if (!goal || !goal.coveredByBudget || !goal.categoryId || !contribution.occurredOn.startsWith(input.month)) continue;
    const group = getGroup(goal.categoryId, contribution.spaceId || goal.spaceId, null);
    group.goalAllocatedMinor += Math.max(0, contribution.amountMinor);
  }
  if (!input.expenseSpends) {
    for (const [categoryId, amount] of input.goalSpendByCategory || []) {
      const group = getGroup(categoryId, null, null);
      group.goalSpentMinor = Math.max(group.goalSpentMinor, Math.max(0, amount));
      group.ordinarySpendMinor = Math.max(0, group.ordinarySpendMinor - Math.max(0, amount));
    }
  }

  const taskMetrics = new Map<string, { taskRemainder: number; taskOverrun: number; taskOverrunNonObligation: number; unallocatedTaskSpend: number; taskPaidCoverage: number; available: number }>();
  for (const [key, group] of groups) {
    let taskRemainder = 0;
    let taskOverrun = 0;
    let taskOverrunNonObligation = 0;
    let taskPaidCoverage = 0;
    for (const [taskId, allocatedMinor] of group.taskAllocationByTask) {
      const taskSpentMinor = group.taskSpentByTask.get(taskId) || 0;
      taskRemainder += Math.max(0, allocatedMinor - taskSpentMinor);
      const overrun = Math.max(0, taskSpentMinor - allocatedMinor);
      const paidMinor = group.linkedTaskPaidByTask.get(taskId) || 0;
      const paidOverrun = Math.min(overrun, Math.max(0, paidMinor - allocatedMinor));
      taskOverrun += overrun;
      taskOverrunNonObligation += overrun - paidOverrun;
      taskPaidCoverage += Math.min(allocatedMinor, paidMinor);
    }
    const unallocatedTaskSpend = [...group.taskNonObligationSpentByTask].reduce((sum, [taskId, amount]) =>
      sum + (group.taskAllocationByTask.has(taskId) ? 0 : amount), 0);
    const taskAllocatedMinor = Math.min(group.assignedMinor, group.taskAllocatedMinor);
    const unallocatedAssignedMinor = Math.max(0, group.assignedMinor - taskAllocatedMinor);
    const available = Math.max(0, unallocatedAssignedMinor - group.ordinarySpendMinor - unallocatedTaskSpend - taskOverrunNonObligation);
    taskMetrics.set(key, { taskRemainder, taskOverrun, taskOverrunNonObligation, unallocatedTaskSpend, taskPaidCoverage, available });
  }

  // Only unlinked portions can normally cover obligations. A task-linked portion
  // can cover the paid part of an obligation only when the same task is explicitly
  // linked to that payment; one task's excess never consumes another task's portion.
  for (const group of groups.values()) {
    const metrics = taskMetrics.get(groupKey(group.categoryId, group.spaceId, group.conceptId))!;
    const taskPaidCoverage = metrics.taskPaidCoverage;
    group.directCoverageMinor = Math.min(group.obligationEligiblePaidMinor, taskPaidCoverage)
      + Math.min(group.obligationEligiblePendingMinor + Math.max(0, group.obligationEligiblePaidMinor - taskPaidCoverage), metrics.available);
  }

  // A no-concept allocation is a general pool, scoped strictly to its category
  // and space. It covers unclassified obligations first, then concept obligations
  // in stable concept-ID order. Free-text obligation labels are never matched.
  const genericPool = new Map<string, number>();
  for (const group of groups.values()) {
    if (group.conceptId !== null) continue;
    const available = taskMetrics.get(groupKey(group.categoryId, group.spaceId, group.conceptId))!.available;
    const poolKey = JSON.stringify([group.categoryId, group.spaceId]);
    genericPool.set(poolKey, Math.max(0, available - group.directCoverageMinor));
  }
  const specificGroups = [...groups.values()].filter((group) => group.conceptId !== null)
    .sort((a, b) => a.categoryId.localeCompare(b.categoryId) || (a.spaceId || "").localeCompare(b.spaceId || "") || String(a.conceptId).localeCompare(String(b.conceptId)));
  for (const group of specificGroups) {
    const poolKey = JSON.stringify([group.categoryId, group.spaceId]);
    const available = genericPool.get(poolKey) || 0;
    const need = Math.max(0, group.obligationEligiblePendingMinor + group.obligationEligiblePaidMinor - group.directCoverageMinor);
    const coverage = Math.min(need, available);
    if (coverage <= 0) continue;
    group.genericCoverageMinor = coverage;
    const source = groups.get(groupKey(group.categoryId, group.spaceId, null));
    if (source) source.genericCoverageOutMinor += coverage;
    genericPool.set(poolKey, available - coverage);
  }

  const categoryIds = new Set([...groups.values()].map((group) => group.categoryId));
  const conceptRows = [...groups.values()].map((group) => {
    const covered = group.directCoverageMinor + group.genericCoverageMinor;
    const coverageUnknown = group.obligationCoverageUnknownPaidMinor + group.obligationCoverageUnknownPendingMinor;
    const obligationUncovered = Math.max(0, group.obligationPlannedMinor - covered - coverageUnknown);
    const coveredPaid = Math.min(group.obligationEligiblePaidMinor, covered);
    const obligationOpen = Math.max(0, group.obligationPlannedMinor - group.obligationPaidMinor);
    const coveredOpen = Math.max(0, covered - coveredPaid);
    const unknownOpen = Math.min(obligationOpen, group.obligationCoverageUnknownPendingMinor);
    const uncoveredOpen = Math.max(0, obligationOpen - coveredOpen - unknownOpen);
    const spendForBudget = Math.max(0, group.spentMinor - group.goalSpentMinor);
    const taskAllocated = Math.min(group.assignedMinor, group.taskAllocatedMinor);
    const metrics = taskMetrics.get(groupKey(group.categoryId, group.spaceId, group.conceptId))!;
    const taskRemainder = metrics.taskRemainder;
    // A task allocation remains attached to its task. Actual overrun is reported
    // separately and cannot silently consume another task's linked remainder.
    const coveredPaidFromFree = Math.max(0, coveredPaid - metrics.taskPaidCoverage);
    const freeAssignmentRemaining = Math.max(0, group.assignedMinor - taskAllocated - group.ordinarySpendMinor
      - metrics.unallocatedTaskSpend - metrics.taskOverrunNonObligation - coveredPaidFromFree);
    const freeRemainder = Math.max(0, freeAssignmentRemaining - coveredOpen - group.genericCoverageOutMinor);
    // The budget assignment remains committed in full. Coverage explains which
    // portion is reserved for obligations; only known uncovered/unknown amounts
    // are added beyond that assignment in remainingMinor.
    const assignmentRemaining = metrics.taskRemainder + freeAssignmentRemaining;
    const effectiveAssignedMinor = group.assignedMinor + group.obligationPlannedMinor - covered + group.goalAllocatedMinor;
    const netRemainingMinor = effectiveAssignedMinor - group.goalAllocatedMinor - spendForBudget;
    const freeOverrun = Math.max(0, group.ordinarySpendMinor + metrics.unallocatedTaskSpend + metrics.taskOverrunNonObligation
      + coveredPaidFromFree - Math.max(0, group.assignedMinor - taskAllocated));
    const excessMinor = freeOverrun;
    // Unknown legacy classification is kept separate from known uncovered need,
    // but reserved here so an absent relation cannot inflate available cash.
    const remainingMinor = assignmentRemaining + uncoveredOpen + unknownOpen;
    return { categoryId: group.categoryId, spaceId: group.spaceId, conceptId: group.conceptId,
      assignedMinor: group.assignedMinor, baseAssignedMinor: group.baseMinor, additionalAssignedMinor: group.additionalMinor,
      obligationPlannedMinor: group.obligationPlannedMinor, obligationCoveredMinor: covered,
      obligationUncoveredMinor: obligationUncovered, obligationCoverageUnknownMinor: coverageUnknown,
      obligationCoverageUnknownRemainingMinor: unknownOpen, obligationCoveredRemainingMinor: coveredOpen,
      obligationUncoveredRemainingMinor: uncoveredOpen, taskAllocatedMinor: taskAllocated,
      taskRemainderMinor: taskRemainder, freeRemainderMinor: freeRemainder, assignmentRemainingMinor: assignmentRemaining,
      effectiveAssignedMinor, spentMinor: group.spentMinor, goalAllocatedMinor: group.goalAllocatedMinor,
      remainingMinor, netRemainingMinor, excessMinor };
  });
  const rowsByCategory = new Map<string, typeof conceptRows>();
  for (const row of conceptRows) {
    const rows = rowsByCategory.get(row.categoryId) || [];
    rows.push(row);
    rowsByCategory.set(row.categoryId, rows);
  }
  const budgetRows = [...categoryIds].map((categoryId) => {
    const rows = rowsByCategory.get(categoryId) || [];
    const manualBaseMinor = rows.reduce((sum, row) => sum + row.baseAssignedMinor, 0);
    const manualAdditionalMinor = rows.reduce((sum, row) => sum + row.additionalAssignedMinor, 0);
    const manualAssignedMinor = manualBaseMinor + manualAdditionalMinor;
    const obligationPlannedMinor = rows.reduce((sum, row) => sum + row.obligationPlannedMinor, 0);
    const obligationCoveredMinor = rows.reduce((sum, row) => sum + row.obligationCoveredMinor, 0);
    const obligationCoverageUnknownMinor = rows.reduce((sum, row) => sum + row.obligationCoverageUnknownMinor, 0);
    const goalAllocatedMinor = rows.reduce((sum, row) => sum + row.goalAllocatedMinor, 0);
    const spentMinor = rawCategorySpend.has(categoryId) ? rawCategorySpend.get(categoryId)! : rows.reduce((sum, row) => sum + row.spentMinor, 0);
    return { categoryId, manualAssignedMinor, manualBaseMinor, manualAdditionalMinor, obligationPlannedMinor,
      obligationCoveredMinor, obligationUncoveredMinor: rows.reduce((sum, row) => sum + row.obligationUncoveredMinor, 0),
      effectiveAssignedMinor: rows.reduce((sum, row) => sum + row.effectiveAssignedMinor, 0),
      spentMinor, goalAllocatedMinor,
      remainingMinor: rows.reduce((sum, row) => sum + row.remainingMinor, 0),
      netRemainingMinor: rows.reduce((sum, row) => sum + row.netRemainingMinor, 0),
      excessMinor: rows.reduce((sum, row) => sum + row.excessMinor, 0),
      taskAllocatedMinor: rows.reduce((sum, row) => sum + row.taskAllocatedMinor, 0),
      taskRemainderMinor: rows.reduce((sum, row) => sum + row.taskRemainderMinor, 0),
      obligationCoveredRemainingMinor: rows.reduce((sum, row) => sum + row.obligationCoveredRemainingMinor, 0),
      obligationUncoveredRemainingMinor: rows.reduce((sum, row) => sum + row.obligationUncoveredRemainingMinor, 0),
      obligationCoverageUnknownMinor,
      obligationCoverageUnknownRemainingMinor: rows.reduce((sum, row) => sum + row.obligationCoverageUnknownRemainingMinor, 0),
      assignmentRemainingMinor: rows.reduce((sum, row) => sum + row.assignmentRemainingMinor, 0),
      freeRemainderMinor: rows.reduce((sum, row) => sum + row.freeRemainderMinor, 0), conceptBreakdown: rows };
  });
  const budgetRemainingMinor = budgetRows.reduce((sum, row) => sum + row.remainingMinor, 0);

  const obligationReservedMinor = input.obligations
    .filter((item) => obligationActiveForMonth(item, input.month) && item.kind === "expense" && !obligationsDueThisMonth.has(item.id))
    .reduce((sum, item) => sum + item.reservedMinor, 0);
  const goalReservedMinor = input.goals
    .filter((item) => item.status === "active" || item.status === "funded")
    .reduce((sum, item) => sum + item.reservedMinor, 0);
  const committedMinor = budgetRemainingMinor + obligationReservedMinor + goalReservedMinor + input.safetyMinor + Math.max(0, input.thirdPartyOutstandingMinor || 0);

  return {
    budgetRemainingMinor,
    obligationReservedMinor,
    goalReservedMinor,
    coveredByBudgetMinor: conceptRows.reduce((sum, row) => sum + row.obligationPlannedMinor, 0)
      + conceptRows.reduce((sum, row) => sum + row.goalAllocatedMinor, 0),
    obligationCoverageMinor: conceptRows.reduce((sum, row) => sum + row.obligationCoveredMinor, 0),
    obligationUncoveredMinor: conceptRows.reduce((sum, row) => sum + row.obligationUncoveredMinor, 0),
    obligationCoverageUnknownMinor: conceptRows.reduce((sum, row) => sum + row.obligationCoverageUnknownMinor, 0),
    budgetRows,
    committedMinor,
    uncommittedMinor: input.liquidMinor - committedMinor,
  };
}
