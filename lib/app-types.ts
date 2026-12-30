import { defaultTaskOrganizationConfig, type TaskOrganizationConfig } from "./task-organization.ts";

export type Task = {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  priority: string;
  effort: string;
  owner: string;
  areaId: string | null;
  projectId: string | null;
  startDate: string;
  scheduledDate: string;
  scheduledStartTime: string;
  scheduledEndTime: string;
  dueDate: string;
  createdAt: string | null;
  updatedAt: string;
  completedAt: string | null;
  done: boolean;
  archived: boolean;
  estimate: number | null;
  estimatedExpenseMinor: number | null;
  expenseCategoryId: string | null;
  expenseConceptId: string | null;
  financeSpaceId?: string | null;
  expenseAdjustmentPending: boolean;
  actual: number | null;
  dependencies?: string[];
  tags: string[];
  risk: string;
  order: number;
};

export type Note = { id: string; taskId: string; text: string; author: string; createdAt: string };
export type LegacyMovement = { id: string; taskId: string; amount: number; description: string; date: string };
export type Area = { id: string; name: string; color: string; order: number };
export type Project = {
  id: string; areaId: string | null; name: string; description: string; status: string;
  startDate: string; targetDate: string; budgetMinor: number | null; spentMinor: number;
};
export type CalendarEvent = {
  id: string; title: string; description: string; location: string; startDate: string; endDate: string;
  startTime: string; endTime: string; allDay: boolean; timezone: string; status: string; recurrence: string;
  recurrenceUntil: string; areaId: string | null; projectId: string | null; linkedTaskId: string | null; notes: string;
};
export type FinanceAccount = {
  id: string; name: string; type: string; bankName: string; currency: string; openingBalanceMinor: number;
  openingBalanceDate: string; archived: boolean; balanceMinor: number; createdAt: string; updatedAt?: string;
  bankId?: string | null; holderName?: string; holderIdentification?: string; accountNumber?: string; accountType?: string;
  safetyBufferMinor?: number | null;
};
export type FinanceBank = { id: string; displayName: string; active: boolean; transferFees: { sameBankRateBps?: number; default?: { achRateBps: number; lbtrSurchargeMinor: number }; destinations?: Record<string,{achRateBps:number;lbtrSurchargeMinor:number}> } };
export type FinanceSpace = { id: string; name: string; active: boolean; safetyBufferMinor: number | null; accountIds: string[] };
export type FinanceSpaceAccount = { id: string; name: string; type: string; bankName: string; bankId: string | null; archived: boolean; currency: string };
export type FinanceCategory = { id: string; name: string; kind: string; color: string };
export type FinanceConcept = { id: string; concept: string; active: boolean };
export type FinanceConceptCategory = { id: string; conceptId: string; categoryId: string; active: boolean };
export type FinanceDistributionLine = { id: string; categoryId: string; conceptId: string; amountMinor: number; detail: string; taskId: string | null; projectId: string | null; position?: number };
export type FinanceTaskBudgetAllocation = { id: string; taskId: string; budgetId: string; amountMinor: number; month: string; categoryId: string; conceptId: string | null; allocationType?: "base" | "additional"; spaceId?: string | null };
export type FinanceTransaction = {
  id: string; type: string; accountId: string; destinationAccountId: string | null; amountMinor: number;
  transferMode: string | null; feeMinor: number; rechargeTaxMinor?: number; paymentMethod: string; counterpartyBank: string; feeCategoryId: string | null;
  sourceAccountNameSnapshot?: string | null; sourceBankNameSnapshot?: string | null; sourceBankIdSnapshot?: string | null;
  destinationAccountNameSnapshot?: string | null; destinationBankNameSnapshot?: string | null; destinationBankIdSnapshot?: string | null;
  transferFeeRateBpsSnapshot?: number | null; transferFeeSurchargeMinorSnapshot?: number | null;
  occurredOn: string; status: string; categoryId: string | null; taskId: string | null; projectId: string | null;
  description: string; voidedAt: string | null; createdAt: string; updatedAt?: string;
  obligationOccurrenceId: string | null; obligationCoverageSnapshot?: "specific" | "general" | "additional" | "unknown" | null; reservationConsumedMinor: number; reservationMonth: string;
  goalId: string | null; goalReservationConsumedMinor: number;
  conceptId: string | null; detail: string; conceptReviewStatus: "pending" | "reviewed";
  distributions?: FinanceDistributionLine[]; distributionRevision?: string;
};
export type FinanceBudget = {
  id: string; month: string; categoryId: string; manualAssignedMinor: number; manualBaseMinor: number; manualAdditionalMinor: number; obligationPlannedMinor: number;
  effectiveAssignedMinor: number; spentMinor: number; goalAllocatedMinor: number; remainingMinor: number;
  /** Positive bucket balance; can differ from the net when another concept/space has an excess. */
  netRemainingMinor?: number; excessMinor?: number; assignmentRemainingMinor?: number; taskAllocatedMinor?: number;
  taskRemainderMinor?: number; obligationCoveredRemainingMinor?: number; obligationUncoveredRemainingMinor?: number; freeRemainderMinor?: number;
  conceptBreakdown?: Array<{ categoryId: string; spaceId: string | null; conceptId: string | null; assignedMinor: number; baseAssignedMinor: number; additionalAssignedMinor: number; obligationPlannedMinor: number; obligationCoveredMinor: number; obligationUncoveredMinor: number; obligationCoveredRemainingMinor: number; obligationUncoveredRemainingMinor: number; taskAllocatedMinor: number; taskRemainderMinor: number; freeRemainderMinor: number; assignmentRemainingMinor: number; effectiveAssignedMinor: number; spentMinor: number; goalAllocatedMinor: number; remainingMinor: number; netRemainingMinor: number; excessMinor: number }>;
  spaceId?: string | null;
};
export type FinanceBudgetAllocation = {
  id: string; month: string; categoryId: string; assignedMinor: number; concept: string; conceptId: string | null; sourceTaskId: string | null; allocationType: "base" | "additional";
  createdAt?: string; updatedAt?: string; spaceId?: string | null; allocationDetail?: string;
};
export type FinanceIncomeBudget = {
  id: string; month: string; obligationId: string; title: string; categoryId: string | null;
  expectedMinor: number; receivedMinor: number; remainingMinor: number;
};
export type FinanceObligation = {
  id: string; title: string; concept: string; kind: string; expectedAmountMinor: number; reservedMinor: number;
  accountId: string | null; categoryId: string | null; conceptId?: string | null; budgetCoverageScope?: "general" | "additional" | null; spaceId?: string | null; effectiveSpaceId?: string | null; frequency: string; coveredByBudget: boolean; reserveMonth: string; incomePaymentMode: "fixed" | "variable"; expensePaymentMode: "fixed" | "variable"; incomeReliable: boolean | null; nextDueDate: string; active: boolean; stoppedFromMonth: string | null;
  createdAt?: string; updatedAt?: string;
};
export type FinanceOccurrence = {
  id: string; obligationId: string; dueDate: string; expectedMinor: number; paidMinor: number;
  status: string; transactionId: string | null;
  createdAt?: string; updatedAt?: string;
};
export type FinanceGoal = {
  id: string; title: string; targetMinor: number; reservedMinor: number; usedMinor: number; targetDate: string; priority: string;
  accountId: string | null; categoryId: string | null; spaceId?: string | null; effectiveSpaceId?: string | null; coveredByBudget: boolean; linkedTaskId: string | null; linkedProjectId: string | null; status: string;
  createdAt?: string; updatedAt?: string;
};
export type FinanceGoalEntry = { id: string; goalId: string; amountMinor: number; occurredOn: string; concept: string; note: string; voidedAt: string | null; createdAt?: string; updatedAt?: string };
export type AuditItem = { id: string; entityType: string; entityId: string; action: string; metadata: string; occurredAt: string };
export type CashflowPoint = { date: string; changeMinor: number; balanceMinor: number };
export type FinanceState = {
  accounts: FinanceAccount[];
  spaceAccounts: FinanceSpaceAccount[];
  spaceBudgetAllocations: FinanceBudgetAllocation[];
  banks: FinanceBank[];
  spaces: FinanceSpace[];
  selectedSpaceId: string | null;
  defaultSpaceId: string | null;
  spaceSchemaReady: boolean;
  accountBufferSchemaReady?: boolean;
  legacySafetyBufferMinor?: number;
  unassignedSpaceCounts: { accounts: number; budgets: number; obligations: number; goals: number; taskForecasts: number };
  spaceObligations?: FinanceObligation[];
  projectionContext?: import("./finance-space-attribution.ts").FinanceScopeContext;
  spaceGoals?: FinanceGoal[];
  categories: FinanceCategory[];
  concepts: FinanceConcept[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  budgetAllocations: FinanceBudgetAllocation[];
  conceptCategories: FinanceConceptCategory[];
  taskBudgetAllocations: FinanceTaskBudgetAllocation[];
  obligations: FinanceObligation[];
  occurrences: FinanceOccurrence[];
  incomeBudgets: FinanceIncomeBudget[];
  goals: FinanceGoal[];
  goalEntries: FinanceGoalEntry[];
  settings: {
    currency: string; timezone: string; safetyBufferMinor: number;
    distributionSchemaReady?: boolean;
    transferSameBankRateBps: number; transferAchRateBps: number; transferLbtrSurchargeMinor: number; rechargeTaxRateBps?: number;
    rechargeSchemaReady?: boolean;
    schemaV18Ready?: boolean;
    obligationConceptSchemaReady?: boolean;
    updatedAt?: string;
    transferBankFees: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }>;
    bankTransferFees?: Record<string, { sameBankRateBps?: number; default?: { achRateBps: number; lbtrSurchargeMinor: number }; destinations?: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }> }>;
  };
  fundFlowAccounting?: { flows: import("./finance-funds-in-transit.ts").FundFlow[]; links: import("./finance-funds-in-transit.ts").FundFlowLink[]; results: Array<{ flowId: string; kind: "own_transit" | "third_party"; outstandingMinor: number; principalTransactionIds: string[] }>; principalTransactionIds: string[]; historicalOccurrenceIds?: string[]; ownTransitMinor: number; thirdPartyOutstandingMinor: number };
  summary: {
    liquidMinor: number; budgetRemainingMinor: number; obligationReservedMinor: number;
    goalReservedMinor: number; coveredByBudgetMinor: number; obligationCoverageMinor: number; obligationUncoveredMinor: number; obligationCoverageUnknownMinor: number;
    committedMinor: number; safetyBufferMinor: number; uncommittedMinor: number;
  };
  taskSpend: Record<string, number>;
  taskSpendByMonth: Record<string, number>;
  projectSpend: Record<string, number>;
  cashflow: CashflowPoint[];
  audits: AuditItem[];
};
export type AppData = {
  budgetLimit: number | null;
  sort: string;
  taskOrganization: TaskOrganizationConfig;
  taskOrganizationReady: boolean;
  tasks: Task[];
  notes: Note[];
  movements: LegacyMovement[];
  areas: Area[];
  projects: Project[];
  events: CalendarEvent[];
  finance: FinanceState;
  shopping: ShoppingState;
  financeLocked?: boolean;
};

export type ShoppingRecord = Record<string, unknown>;
export type ShoppingState = {
  available: boolean;
  products: ShoppingRecord[]; brands: ShoppingRecord[]; variants: ShoppingRecord[]; presentations: ShoppingRecord[];
  terms: ShoppingRecord[]; termLinks: ShoppingRecord[]; categories: ShoppingRecord[]; establishments: ShoppingRecord[];
  branches: ShoppingRecord[]; taxRules: ShoppingRecord[]; priceObservations: ShoppingRecord[]; lists: ShoppingRecord[];
  listItems: ShoppingRecord[]; sessions: ShoppingRecord[]; aisles: ShoppingRecord[]; locations: ShoppingRecord[];
  sessionItems: ShoppingRecord[]; receipts: ShoppingRecord[]; receiptLines: ShoppingRecord[]; financeLinks: ShoppingRecord[];
  importBatches: ShoppingRecord[];
};

export const emptyShopping: ShoppingState = {
  available: false,
  products: [], brands: [], variants: [], presentations: [], terms: [], termLinks: [], categories: [], establishments: [],
  branches: [], taxRules: [], priceObservations: [], lists: [], listItems: [], sessions: [], aisles: [], locations: [],
  sessionItems: [], receipts: [], receiptLines: [], financeLinks: [], importBatches: [],
};

export const emptyFinance: FinanceState = {
  accounts: [], spaceAccounts: [], spaceBudgetAllocations: [], banks: [], spaces: [], selectedSpaceId: null, defaultSpaceId: null, spaceSchemaReady: false, unassignedSpaceCounts: { accounts: 0, budgets: 0, obligations: 0, goals: 0, taskForecasts: 0 }, categories: [], concepts: [], transactions: [], budgets: [], budgetAllocations: [], conceptCategories: [], taskBudgetAllocations: [], obligations: [], occurrences: [], incomeBudgets: [], goals: [], goalEntries: [],
  settings: { currency: "DOP", timezone: "America/Santo_Domingo", safetyBufferMinor: 0, transferSameBankRateBps: 0, transferAchRateBps: 0, transferLbtrSurchargeMinor: 0, rechargeTaxRateBps: 20, rechargeSchemaReady: false, transferBankFees: {}, bankTransferFees: {} },
  summary: { liquidMinor: 0, budgetRemainingMinor: 0, obligationReservedMinor: 0, goalReservedMinor: 0, coveredByBudgetMinor: 0, obligationCoverageMinor: 0, obligationUncoveredMinor: 0, obligationCoverageUnknownMinor: 0, committedMinor: 0, safetyBufferMinor: 0, uncommittedMinor: 0 },
  taskSpend: {}, taskSpendByMonth: {}, projectSpend: {}, cashflow: [], audits: [],
};

export const emptyData: AppData = {
  budgetLimit: null, sort: "manual", taskOrganization: defaultTaskOrganizationConfig(), taskOrganizationReady: false, tasks: [], notes: [], movements: [], areas: [], projects: [], events: [], finance: emptyFinance, shopping: emptyShopping,
};

export type ActionOptions = { errorDisplay?: "global" | "inline" };
export type ShoppingActionResult = { id?: string; variantId?: string | null; presentationId?: string | null; warning?: string; duplicate?: boolean; deletedCount?: number };
export type ActionFn = (action: string, payload?: Record<string, unknown>, options?: ActionOptions) => Promise<ShoppingActionResult | null>;
