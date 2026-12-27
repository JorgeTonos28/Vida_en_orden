import test from "node:test";
import assert from "node:assert/strict";
import { reconcileFundFlows, type FundFlow, type FundMovement } from "../lib/finance-funds-in-transit.ts";

const own: FundFlow = { id: "own", kind: "own_transit", currency: "DOP", spaceId: "personal" };
const third: FundFlow = { id: "third", kind: "third_party", currency: "DOP", spaceId: "personal" };
const movement = (transactionId: string, flowId: string, role: FundMovement["role"], type: string, amountMinor: number, occurredOn: string): FundMovement =>
  ({ transactionId, flowId, role, type, amountMinor, occurredOn, status: "confirmed", currency: "DOP", spaceId: "personal" });

test("fondos propios en tránsito y ajenos se liquidan parcialmente por fecha", () => {
  const rows = [
    movement("a", "own", "origin", "expense", 10000, "2026-12-01"),
    movement("b", "own", "settlement", "income", 6000, "2026-12-03"),
    movement("c", "third", "origin", "income", 9000, "2026-12-01"),
    movement("d", "third", "settlement", "expense", 4000, "2026-12-03"),
    movement("e", "third", "settlement", "expense", 5000, "2026-12-05"),
  ];
  assert.deepEqual(reconcileFundFlows([own, third], rows, "2026-12-03").map(x => x.outstandingMinor), [4000, 5000]);
  assert.deepEqual(reconcileFundFlows([own, third], rows, "2026-12-05").map(x => x.outstandingMinor), [4000, 0]);
  assert.deepEqual(reconcileFundFlows([own, third], rows, "2026-12-01")[1].principalTransactionIds, ["c"]);
});
test("rechaza duplicados, dirección, ámbito, moneda y liquidación excesiva", () => {
  const origin = movement("a", "third", "origin", "income", 1000, "2026-12-01");
  const settle = movement("b", "third", "settlement", "expense", 1001, "2026-12-02");
  for (const rows of [[origin, origin], [origin, settle], [{ ...origin, type: "expense" }],
    [{ ...origin, spaceId: "other" }], [{ ...origin, currency: "USD" }], [{ ...origin, status: "voided" }]]) {
    assert.throws(() => reconcileFundFlows([third], rows, "2026-12-31"));
  }
});
test("el orden dentro del mismo día no inventa un déficit", () => {
  const rows = [movement("b", "third", "settlement", "expense", 1000, "2026-12-01"),
    movement("a", "third", "origin", "income", 1000, "2026-12-01")];
  assert.equal(reconcileFundFlows([third], rows, "2026-12-01")[0].outstandingMinor, 0);
});

test("el modelo compartido rechaza relaciones financieras incompatibles", async () => {
  const { fundFlowAccounting } = await import("../lib/finance-funds-in-transit.ts");
  const transaction = { id: "a", type: "income", status: "confirmed", amountMinor: 10000, occurredOn: "2026-12-01", currency: "DOP", spaceId: "personal" };
  const link = { id: "link", transactionId: "a", flowId: "third", role: "origin" as const };
  const result = fundFlowAccounting([third], [link], [transaction], "2026-12-01");
  assert.equal(result.thirdPartyOutstandingMinor, 10000);
  assert.equal(result.ownTransitMinor, 0);
  assert.throws(() => fundFlowAccounting([third], [link], [{ ...transaction, taskId: "task" }], "2026-12-01"));
  assert.throws(() => fundFlowAccounting([third], [link], [{ ...transaction, distributions: [{}] }], "2026-12-01"));
});
