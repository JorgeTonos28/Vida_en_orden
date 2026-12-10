import type { ZodType } from "zod";
import type { McpIdentity } from "../auth.ts";
import type { BusinessTableName } from "./tables.ts";

export type Row = Record<string, string | number | null>;
export type Snapshot = Record<string, Row[]>;
export type InferenceDisclosure = { field: string; value: string; basis: string };
export type PlanAction = { actionId: string; kind: string; input: Record<string, unknown>; explicitFields?: string[]; inferences?: InferenceDisclosure[] };
export type RowChange = { table: BusinessTableName; id: string; before: Row | null; after: Row | null };
export type ActionResult = { actionId: string; kind: string; entityId: string | null; effects?: RowChange[] };
export type FinancialImpact={date:string;month:string;before:Record<string,number>;after:Record<string,number>;accounts:{id:string;name:string;beforeMinor:number|null;afterMinor:number|null}[];warnings:string[];attributionChanges?:{transactionId:string;month:string;amountMinor:number;from:{categoryId:string|null;conceptId:string|null};to:{categoryId:string|null;conceptId:string|null}}[];distributionChanges?:{transactionId:string;month:string;bankTotalMinor:number;before:{categoryId:string|null;categoryName:string|null;conceptId:string|null;conceptName:string|null;amountMinor:number;taskId:string|null;projectId:string|null}[];after:{categoryId:string|null;categoryName:string|null;conceptId:string|null;conceptName:string|null;amountMinor:number;taskId:string|null;projectId:string|null}[]}[];budgetEffects?:{month:string;categoryId:string|null;categoryName:string|null;conceptId:string|null;conceptName:string|null;beforeMinor:number;afterMinor:number;deltaMinor:number}[]};
export type InputReview = {
  explicitFields: { actionId: string; fields: string[] }[];
  receivedFields: { actionId: string; fields: string[] }[];
  confirmedReferences: { actionId: string; field: string; id: string }[];
  inferences: { actionId: string; field: string; value: string; basis: string }[];
  missingRequiredFields: string[];
};
export type PreparedPayload = {
  contractVersion: 1; metadataVersion?:1; executionReleaseId?: string | null; executionCatalogDigest?: string; installationId: string; ownerId: string; proposalId: string; revision: number;
  createdAt: number; expiresAt: number; contextDate: string; baseRevision: number;
  financialImpact?:FinancialImpact; inputReview?:InputReview; actions: PlanAction[]; changes: RowChange[]; results: ActionResult[]; risk: "R1" | "R2" | "R3";
};
export type ProposalState = "VALIDATED" | "PENDING_APPROVAL" | "APPROVED" | "COMMITTED" | "CANCELLED" | "EXPIRED" | "INVALIDATED";
export type Proposal = { proposalId: string; revision: number; state: ProposalState; digest: string; payload: PreparedPayload };
export type ExecutionReceipt = { executionId: string; proposalId: string; revision: number; digest: string; state: "COMMITTED"; results: ActionResult[]; changes: number; revisionAfter: number };
export type ActionDefinition = {
  kind: string; phase: 4 | 5; risk: "R1" | "R2" | "R3"; targetTable: BusinessTableName;
  schema: ZodType<Record<string, unknown>>;
  inputSchema?: Record<string, unknown>;
  execute: (actor: McpIdentity, input: Record<string, unknown>) => Promise<unknown>;
};
export type ActionRegistry = ReadonlyMap<string, ActionDefinition>;
export type ApprovalVerifier = {
  readonly channel: "webauthn" | "isolated-test";
  verify: (proof: unknown, challenge: string, actor: McpIdentity) => Promise<{ credentialId: string; evidence?: {publicKey:string;origin:string;proof:unknown} }>;
};

export class PlanError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 409) { super(message); this.name = "PlanError"; this.code = code; this.status = status; }
}
