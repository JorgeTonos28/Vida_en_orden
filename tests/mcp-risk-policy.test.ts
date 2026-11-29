import assert from "node:assert/strict";
import test from "node:test";
import { classifyProposalRisk, R3_FINANCIAL_AMOUNT_MINOR } from "../lib/mcp/plans/risk-policy.ts";
import type { FinancialImpact, PlanAction, RowChange } from "../lib/mcp/plans/types.ts";

const task = (actionId: string): PlanAction => ({ actionId, kind: "task.create", input: { title: `Task ${actionId}` } });
const transaction = (amountMinor: number): PlanAction => ({ actionId: "expense", kind: "finance.transaction.create", input: { type: "expense", amountMinor, accountId: "account-a", occurredOn: "2026-11-29", description: "Test" } });
const delta = (count: number): RowChange[] => Array.from({ length: count }, (_, index) => ({ table: "home_tasks", id: `task-${index}`, before: null, after: { id: `task-${index}` } }));

test("risk is derived from server-side operation semantics and not from caller metadata", () => {
  assert.equal(classifyProposalRisk({ actions: [task("one")], changes: delta(1), registryRisk: ["R1"] }), "R1");
  assert.equal(classifyProposalRisk({ actions: [transaction(85_000)], changes: delta(1), registryRisk: ["R2"] }), "R2");
  assert.equal(classifyProposalRisk({ actions: [transaction(R3_FINANCIAL_AMOUNT_MINOR - 1)], changes: delta(1), registryRisk: ["R2"] }), "R2");
  assert.equal(classifyProposalRisk({ actions: [{ actionId: "delete", kind: "task.delete", input: { id: "task-a" } }], changes: delta(1), registryRisk: ["R2"] }), "R3");
  assert.equal(classifyProposalRisk({ actions: [transaction(R3_FINANCIAL_AMOUNT_MINOR)], changes: delta(1), registryRisk: ["R2"] }), "R3");
  assert.equal(classifyProposalRisk({ actions: Array.from({ length: 5 }, (_, index) => task(`bulk-${index}`)), changes: delta(5), registryRisk: ["R1"] }), "R3");
});

test("a material liquidity change escalates an ordinary financial operation to R3", () => {
  const financialImpact: FinancialImpact = {
    date: "2026-11-29", month: "2026-11",
    before: { liquidMinor: 1_000_000, committedMinor: 100_000, uncommittedMinor: 900_000, goalReservedMinor: 0, obligationReservedMinor: 0, safetyBufferMinor: 0 },
    after: { liquidMinor: 750_000, committedMinor: 100_000, uncommittedMinor: 650_000, goalReservedMinor: 0, obligationReservedMinor: 0, safetyBufferMinor: 0 },
    accounts: [], warnings: [],
  };
  assert.equal(classifyProposalRisk({ actions: [transaction(1_000)], changes: delta(1), financialImpact, registryRisk: ["R2"] }), "R3");
});
