import test from "node:test";
import assert from "node:assert/strict";
import { approvalTabIndexForKey, belongsToApprovalSection, isPendingApproval } from "../lib/approval-center-view.ts";

test("las pestañas recorren ambas direcciones y respetan Home y End", () => {
  assert.equal(approvalTabIndexForKey(2, "ArrowRight"), 0);
  assert.equal(approvalTabIndexForKey(0, "ArrowLeft"), 2);
  assert.equal(approvalTabIndexForKey(1, "Home"), 0);
  assert.equal(approvalTabIndexForKey(1, "End"), 2);
  assert.equal(approvalTabIndexForKey(1, "Tab"), -1);
});
test("R3 y R1/R2 se separan y solo las revisiones vigentes quedan pendientes", () => {
  assert.equal(belongsToApprovalSection("R3", "R1/R2"), false);
  assert.equal(belongsToApprovalSection("R2", "R1/R2"), true);
  assert.equal(belongsToApprovalSection("R3", "R3"), true);
  assert.equal(belongsToApprovalSection("unknown", "R3"), false);
  assert.equal(isPendingApproval({ current: true, state: "APPROVED" }), true);
  assert.equal(isPendingApproval({ current: false, state: "PENDING_APPROVAL" }), false);
  assert.equal(isPendingApproval({ current: true, state: "EXPIRED" }), false);
});
