import test from "node:test";
import assert from "node:assert/strict";
import {
  effectiveTransactionDistributions,
  inspectTransactionDistribution,
  validateExpenseDistribution,
} from "../lib/domain/transaction-distribution.ts";

const threeLines = [
  { categoryId: "food", conceptId: "groceries", amountMinor: 180000 },
  { categoryId: "home", conceptId: "cleaning", amountMinor: 90000 },
  { categoryId: "personal", conceptId: "hygiene", amountMinor: 30000 },
];

test("3,000.00 distributes exactly across three lines without duplicating the header", () => {
  const check = inspectTransactionDistribution(threeLines, 300000);
  assert.equal(check.valid, true);
  assert.equal(check.distributedMinor, 300000);
  assert.equal(check.remainingMinor, 0);
});

test("multiple concepts in one budget category remain independent", () => {
  assert.equal(inspectTransactionDistribution([
    { categoryId: "food", conceptId: "groceries", amountMinor: 12500 },
    { categoryId: "food", conceptId: "restaurants", amountMinor: 7500 },
  ], 20000).valid, true);
});

test("the line limit is 50 and every centavo must reconcile exactly", () => {
  const lines = Array.from({ length: 50 }, (_, index) => ({ categoryId: `category-${index}`, conceptId: `concept-${index}`, amountMinor: 1 }));
  assert.equal(inspectTransactionDistribution(lines, 50).valid, true);
  assert.equal(inspectTransactionDistribution([...lines, { categoryId: "category-extra", conceptId: "concept-extra", amountMinor: 1 }], 51).valid, false);
  assert.equal(inspectTransactionDistribution([...lines.slice(0, 49), { categoryId: "category-last", conceptId: "concept-last", amountMinor: 2 }], 50).valid, false);
});

test("incomplete, excess, negative, fractional, and duplicate allocations are rejected", () => {
  assert.equal(inspectTransactionDistribution(threeLines.slice(0, 2), 300000).valid, false);
  assert.equal(inspectTransactionDistribution([...threeLines, { categoryId: "home", conceptId: "cleaning", amountMinor: 1 }], 300000).valid, false);
  assert.equal(inspectTransactionDistribution([
    { categoryId: "a", conceptId: "x", amountMinor: 150 },
    { categoryId: "b", conceptId: "y", amountMinor: -50 },
  ], 100).valid, false);
  assert.equal(inspectTransactionDistribution([
    { categoryId: "a", conceptId: "x", amountMinor: 1.5 },
    { categoryId: "b", conceptId: "y", amountMinor: 98.5 },
  ], 100).valid, false);
  assert.equal(inspectTransactionDistribution([
    { categoryId: "a", conceptId: "x", amountMinor: 50 },
    { categoryId: "a", conceptId: "x", amountMinor: 50 },
  ], 100).valid, false);
});

test("legacy simple movement is represented by one implicit allocation", () => {
  const result = effectiveTransactionDistributions({ id: "t1", type: "expense", amountMinor: 1500, categoryId: "food", conceptId: "groceries" });
  assert.equal(result.length, 1);
  assert.equal(result[0].implicit, true);
  assert.equal(result[0].amountMinor, 1500);
});

test("redistribution refuses obligation and goal linked expenses", () => {
  assert.throws(() => validateExpenseDistribution({ id: "t1", type: "expense", amountMinor: 100, obligationOccurrenceId: "o1" }, [
    { categoryId: "a", conceptId: "x", amountMinor: 50 },
    { categoryId: "b", conceptId: "y", amountMinor: 50 },
  ]), /obligación/);
  assert.throws(() => validateExpenseDistribution({ id: "t1", type: "expense", amountMinor: 100, goalId: "g1" }, [
    { categoryId: "a", conceptId: "x", amountMinor: 50 },
    { categoryId: "b", conceptId: "y", amountMinor: 50 },
  ]), /meta/);
});
