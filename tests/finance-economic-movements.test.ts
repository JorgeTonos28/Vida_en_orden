import test from "node:test";
import assert from "node:assert/strict";
import { calculateBudgetOtherIndicators, economicMovementAmounts } from "../lib/finance-economic-movements.ts";

test("otros distingue fondos vinculados, ingresos previstos, categorías y comisiones sin partida", () => {
  const movement = (id: string, type: string, amountMinor: number, extra: Record<string, unknown> = {}) =>
    ({ id, type, amountMinor, feeMinor: 0, status: "confirmed", occurredOn: "2026-12-02", ...extra });
  const linked = new Set(["origin", "delivery", "delivery2"]);
  const result = calculateBudgetOtherIndicators({
    month: "2026-12", throughDate: "2026-12-03", linked, forecastOccurrenceIds: new Set(["pay"]),
    rows: [
      { categoryId: "food", effectiveAssignedMinor: 1000, goalAllocatedMinor: 0, spentMinor: 700 },
      { categoryId: "misc", effectiveAssignedMinor: 0, goalAllocatedMinor: 0, spentMinor: 300 },
      { categoryId: "fees", effectiveAssignedMinor: 0, goalAllocatedMinor: 0, spentMinor: 25 },
    ],
    movements: [
      movement("origin", "income", 10000),
      movement("delivery", "expense", 4000, { feeMinor: 25, feeCategoryId: "fees" }),
      movement("delivery2", "expense", 6000, { feeMinor: 15 }),
      movement("food", "expense", 700, { categoryId: "food" }),
      movement("misc", "expense", 300, { categoryId: "misc" }),
      movement("uncategorized", "expense", 40),
      movement("forecast", "income", 500, { obligationOccurrenceId: "pay" }),
      movement("other", "income", 200),
      movement("future", "income", 900, { occurredOn: "2026-12-04" }),
      movement("void", "expense", 900, { status: "voided" }),
    ],
  });
  assert.deepEqual(result, { budgetExpenseMinor: 700, otherExpenseMinor: 380, forecastIncomeMinor: 500, otherIncomeMinor: 200, unassignedExpenseMinor: 55 });
  assert.deepEqual(economicMovementAmounts(movement("delivery", "expense", 4000, { feeMinor: 25 }) as Parameters<typeof economicMovementAmounts>[0], linked), { incomeMinor: 0, expenseMinor: 25 });
});

test("una categoría llamada Otros no define el subindicador y se respeta la cuenta de origen", () => {
  const result = calculateBudgetOtherIndicators({
    month: "2026-12", throughDate: "2026-12-31", linked: new Set(), forecastOccurrenceIds: new Set(), accountIds: new Set(["mine"]),
    rows: [{ categoryId: "otros", effectiveAssignedMinor: 100, goalAllocatedMinor: 0, spentMinor: 80 }],
    movements: [
      { id: "a", type: "expense", accountId: "mine", amountMinor: 80, feeMinor: 0, categoryId: "otros", status: "confirmed", occurredOn: "2026-12-01" },
      { id: "b", type: "transfer", accountId: "other", amountMinor: 100, feeMinor: 20, status: "confirmed", occurredOn: "2026-12-01" },
    ],
  });
  assert.equal(result.budgetExpenseMinor, 80);
  assert.equal(result.otherExpenseMinor, 0);
});
