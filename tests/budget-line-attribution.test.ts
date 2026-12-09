import test from "node:test";
import assert from "node:assert/strict";
import { attributeBudgetActuals } from "../lib/budget-line-attribution.ts";

test("shows valid concept expenses even when no monthly allocation exists", () => {
  const result = attributeBudgetActuals([
    { conceptId: "concept-divorce", obligationOccurrenceId: null, amountMinor: 550_000, isFeeOnly: false },
  ], new Set(["concept-divorce"]), new Set());

  assert.equal(result.byConcept.get("concept-divorce"), 550_000);
  assert.equal(result.withoutConceptMinor, 0);
});

test("uses the obligation occurrence ID once and does not duplicate the transaction concept", () => {
  const result = attributeBudgetActuals([
    { conceptId: "concept-arelys", obligationOccurrenceId: "occ-arelys-nov", amountMinor: 750_000, isFeeOnly: false },
    { conceptId: "concept-arelys", obligationOccurrenceId: "occ-arelys-nov", amountMinor: 25_000, isFeeOnly: false },
  ], new Set(["concept-arelys"]), new Set(["occ-arelys-nov"]));

  assert.equal(result.byObligationOccurrence.get("occ-arelys-nov"), 775_000);
  assert.equal(result.byConcept.has("concept-arelys"), false);
  assert.equal(result.withoutConceptMinor, 0);
});

test("separates missing IDs, unrelated concept IDs and fee-only amounts", () => {
  const result = attributeBudgetActuals([
    { conceptId: null, obligationOccurrenceId: null, amountMinor: 100, isFeeOnly: false },
    { conceptId: "concept-other-category", obligationOccurrenceId: null, amountMinor: 200, isFeeOnly: false },
    { conceptId: "concept-transfer-expense", obligationOccurrenceId: null, amountMinor: 300, isFeeOnly: true },
  ], new Set(["concept-home" ]), new Set());

  assert.equal(result.withoutConceptMinor, 400);
  assert.equal(result.unrelatedConcepts.get("concept-other-category"), 200);
  assert.equal(result.byConcept.size, 0);
});

test("rejects fractional or negative minor-unit amounts", () => {
  assert.throws(() => attributeBudgetActuals([
    { conceptId: "concept-home", obligationOccurrenceId: null, amountMinor: 1.5, isFeeOnly: false },
  ], new Set(["concept-home"]), new Set()), /centavos enteros/);
  assert.throws(() => attributeBudgetActuals([
    { conceptId: "concept-home", obligationOccurrenceId: null, amountMinor: -1, isFeeOnly: false },
  ], new Set(["concept-home"]), new Set()), /centavos enteros/);
});
