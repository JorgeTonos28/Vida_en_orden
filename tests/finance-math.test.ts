import assert from "node:assert/strict";
import test from "node:test";
import { calculateAccountBalance, calculateCommitments, calculateIncomeBudgetRows, calculateRemainingIncomeForMonth, consumeReservation, nextRecurringDate, transferFeeFor } from "../lib/finance-math.ts";

const base = {
  month: "2026-11", liquidMinor: 100_000, safetyMinor: 0, budgets: [],
  expenseSpendByCategory: new Map<string, number>(), obligations: [], obligationOccurrences: [],
  goalSpendByCategory: new Map<string, number>(),
  obligationPayments: [], goals: [], goalContributions: [],
};

test("recurrencias conservan correctamente el fin de mes", () => {
  assert.equal(nextRecurringDate("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(nextRecurringDate("2028-01-31", "monthly"), "2028-02-29");
  assert.equal(nextRecurringDate("2028-02-29", "yearly"), "2029-02-28");
});

test("el saldo excluye movimientos futuros y anteriores al corte", () => {
  const transactions = [
    { type: "income", accountId: "a", destinationAccountId: null, amountMinor: 1000, occurredOn: "2026-10-31", status: "confirmed" },
    { type: "income", accountId: "a", destinationAccountId: null, amountMinor: 2000, occurredOn: "2026-11-10", status: "confirmed" },
    { type: "expense", accountId: "a", destinationAccountId: null, amountMinor: 300, occurredOn: "2026-12-01", status: "confirmed" },
  ];
  assert.equal(calculateAccountBalance("a", 5000, "2026-11-01", "2026-11-18", transactions), 7000);
});

test("un gasto por transferencia descuenta importe y comisión de la cuenta", () => {
  const transactions = [
    { type: "expense", accountId: "a", destinationAccountId: null, amountMinor: 10_000, feeMinor: 250, occurredOn: "2026-11-18", status: "confirmed" },
  ];
  assert.equal(calculateAccountBalance("a", 50_000, "2026-11-01", "2026-11-18", transactions), 39_750);
});

test("una obligación clasificada como general crea presupuesto aunque no exista asignación manual", () => {
  const result = calculateCommitments({ ...base, obligations: [{ id: "o", kind: "expense", active: true, reservedMinor: 0, categoryId: "luz", budgetCoverageScope: "general", coveredByBudget: true, reserveMonth: "" }], obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-11-25", expectedMinor: 5000, paidMinor: 0, status: "pending" }] });
  assert.equal(result.budgetRows[0].effectiveAssignedMinor, 5000);
  assert.equal(result.committedMinor, 5000);
  assert.equal(result.obligationCoverageUnknownMinor, 0);
});

test("presupuesto y obligación no se suman dos veces", () => {
  const common = { ...base, obligations: [{ id: "o", kind: "expense", active: true, reservedMinor: 0, categoryId: "luz", budgetCoverageScope: "general" as const, coveredByBudget: true, reserveMonth: "" }], obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-11-25", expectedMinor: 5000, paidMinor: 0, status: "pending" }] };
  assert.equal(calculateCommitments({ ...common, budgets: [{ categoryId: "luz", assignedMinor: 5000 }] }).committedMinor, 5000);
  assert.equal(calculateCommitments({ ...common, budgets: [{ categoryId: "luz", assignedMinor: 10_000 }] }).committedMinor, 10_000);
});

test("una obligación histórica sin clasificación se muestra como cobertura desconocida sin liberar dinero", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "legacy-general", categoryId: "hogar", spaceId: "personal", assignedMinor: 800_000 }],
    obligations: [{ id: "legacy", kind: "expense", active: true, reservedMinor: 0, categoryId: "hogar", conceptId: null, budgetCoverageScope: null, spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "legacy-dec", obligationId: "legacy", dueDate: "2026-11-25", expectedMinor: 800_000, paidMinor: 0, status: "pending" }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.obligationCoveredMinor, 0, "No se infiere una relación de cobertura desde la ausencia de concepto.");
  assert.equal(row.obligationUncoveredMinor, 0, "No se presenta como insuficiencia confirmada.");
  assert.equal(row.obligationCoverageUnknownMinor, 800_000);
  assert.equal(row.obligationCoverageUnknownRemainingMinor, 800_000);
  assert.equal(row.remainingMinor, 1_600_000, "Mientras no se clasifique, el disponible usa el límite conservador y no presupone solapamiento.");
  assert.equal(result.uncommittedMinor, 100_000 - 1_600_000);
});

test("una marca histórica sin vínculo no demuestra falta de cobertura", () => {
  const result = calculateCommitments({
    ...base,
    obligations: [{ id: "legacy", kind: "expense", active: true, reservedMinor: 0, categoryId: "hogar", conceptId: null, budgetCoverageScope: null, coveredByBudget: false, reserveMonth: "" }],
    obligationOccurrences: [{ id: "legacy-month", obligationId: "legacy", dueDate: "2026-11-25", expectedMinor: 5000, paidMinor: 0, status: "pending" }],
  });
  assert.equal(result.obligationCoverageUnknownMinor, 5000);
  assert.equal(result.obligationUncoveredMinor, 0);
  assert.equal(result.committedMinor, 5000);
});

test("un alcance general explícito usa asignación general libre y no toma porciones reservadas a tareas", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "general", categoryId: "hogar", spaceId: "personal", assignedMinor: 1_000_000 }],
    taskBudgetAllocations: [{ taskId: "door", budgetId: "general", amountMinor: 800_000 }],
    obligations: [{ id: "utility", kind: "expense", active: true, reservedMinor: 0, categoryId: "hogar", conceptId: null, budgetCoverageScope: "general", spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "utility-dec", obligationId: "utility", dueDate: "2026-11-25", expectedMinor: 300_000, paidMinor: 0, status: "pending" }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.obligationCoveredMinor, 200_000);
  assert.equal(row.obligationUncoveredMinor, 100_000);
  assert.equal(row.taskRemainderMinor, 800_000);
  assert.equal(row.obligationCoverageUnknownMinor, 0);
  assert.equal(row.remainingMinor, 1_100_000, "La asignación original sigue comprometida una sola vez y solo el importe de obligación sin cobertura se añade aparte.");
});

test("una obligación adicional no consume fondos de otra del mismo concepto", () => {
  const result = calculateCommitments({ ...base,
    budgets: [{ id: "budget", categoryId: "cat", conceptId: "concept", assignedMinor: 10000 }],
    obligations: [
      { id: "covered", kind: "expense", active: true, reservedMinor: 0, categoryId: "cat", conceptId: "concept", coveredByBudget: true, reserveMonth: "" },
      { id: "extra", kind: "expense", active: true, reservedMinor: 0, categoryId: "cat", conceptId: "concept", budgetCoverageScope: "additional", coveredByBudget: false, reserveMonth: "" },
    ],
    obligationOccurrences: [
      { id: "covered-occ", obligationId: "covered", dueDate: "2026-11-20", expectedMinor: 4000, paidMinor: 0, status: "pending" },
      { id: "extra-occ", obligationId: "extra", dueDate: "2026-11-21", expectedMinor: 3000, paidMinor: 1000, status: "partial" },
    ],
    obligationPayments: [{ occurrenceId: "extra-occ", amountMinor: 1000, occurredOn: "2026-11-19", status: "confirmed", conceptId: "concept", coverageSnapshot: "additional" }],
    expenseSpends: [{ categoryId: "cat", conceptId: "concept", amountMinor: 1000, obligationOccurrenceId: "extra-occ" }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.obligationCoveredMinor, 4000);
  assert.equal(row.obligationUncoveredMinor, 3000);
  assert.equal(row.effectiveAssignedMinor, 13000);
  assert.equal(result.committedMinor, 12000);
});

test("un pago consume la provisión sin volver a comprometerlo", () => {
  const result = calculateCommitments({ ...base, expenseSpendByCategory: new Map([["luz", 5000]]), obligations: [{ id: "o", kind: "expense", active: false, reservedMinor: 0, categoryId: "luz", coveredByBudget: true, reserveMonth: "" }], obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-11-10", expectedMinor: 5000, paidMinor: 5000, status: "paid" }], obligationPayments: [{ occurrenceId: "v", amountMinor: 5000, occurredOn: "2026-11-10", status: "confirmed" }] });
  assert.equal(result.budgetRows[0].effectiveAssignedMinor, 5000);
  assert.equal(result.budgetRows[0].remainingMinor, 0);
  assert.equal(result.committedMinor, 0);
});

test("una obligación única pagada conserva su cobertura histórica sin reactivar reserva", () => {
  const result = calculateCommitments({
    ...base,
    expenseSpendByCategory: new Map([["luz", 100_000]]),
    obligations: [{ id: "once", kind: "expense", active: false, reservedMinor: 100_000, categoryId: "luz", coveredByBudget: true, reserveMonth: "2026-11" }],
    obligationOccurrences: [{ id: "once-occurrence", obligationId: "once", dueDate: "2026-11-10", expectedMinor: 100_000, paidMinor: 100_000, status: "paid" }],
    obligationPayments: [{ occurrenceId: "once-occurrence", amountMinor: 100_000, occurredOn: "2026-11-10", status: "confirmed" }],
  });
  assert.equal(result.budgetRows[0]?.effectiveAssignedMinor, 100_000);
  assert.equal(result.budgetRows[0]?.spentMinor, 100_000);
  assert.equal(result.budgetRows[0]?.remainingMinor, 0);
  assert.equal(result.obligationReservedMinor, 0);
  assert.equal(result.committedMinor, 0);
});

test("una cuota recurrente parcial conserva su restante sin crear una segunda reserva", () => {
  const result = calculateCommitments({
    ...base,
    expenseSpendByCategory: new Map([["luz", 40_000]]),
    obligations: [{ id: "monthly", kind: "expense", active: true, reservedMinor: 100_000, categoryId: "luz", coveredByBudget: true, reserveMonth: "2026-11" }],
    obligationOccurrences: [{ id: "monthly-occurrence", obligationId: "monthly", dueDate: "2026-11-10", expectedMinor: 100_000, paidMinor: 40_000, status: "partial" }],
    obligationPayments: [{ occurrenceId: "monthly-occurrence", amountMinor: 40_000, occurredOn: "2026-11-10", status: "confirmed" }],
  });
  assert.equal(result.budgetRows[0]?.effectiveAssignedMinor, 100_000);
  assert.equal(result.obligationReservedMinor, 0);
  assert.equal(result.committedMinor, 60_000, "El pago confirmado ya está ejecutado; solo permanece comprometido el faltante.");
});

test("una obligación cancelada sin pago no conserva provisión histórica", () => {
  const result = calculateCommitments({
    ...base,
    obligations: [{ id: "cancelled", kind: "expense", active: false, reservedMinor: 0, categoryId: "luz", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "cancelled-occurrence", obligationId: "cancelled", dueDate: "2026-11-10", expectedMinor: 5000, paidMinor: 0, status: "cancelled" }],
  });
  assert.equal(result.budgetRows.length, 0);
  assert.equal(result.committedMinor, 0);
});

test("reservas para otro mes siguen comprometidas", () => {
  const result = calculateCommitments({ ...base, obligations: [{ id: "o", kind: "expense", active: true, reservedMinor: 2500, categoryId: "luz", coveredByBudget: true, reserveMonth: "2026-11" }], obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-12-10", expectedMinor: 5000, paidMinor: 0, status: "pending" }] });
  assert.equal(result.obligationReservedMinor, 2500);
  assert.equal(result.committedMinor, 2500);
});

test("un aporte a meta amplía el presupuesto sin consumir la asignación previa", () => {
  const result = calculateCommitments({ ...base, budgets: [{ categoryId: "compra", assignedMinor: 10_000 }], goals: [{ id: "g", status: "funded", reservedMinor: 3000, categoryId: "compra", coveredByBudget: true }], goalContributions: [{ goalId: "g", amountMinor: 3000, occurredOn: "2026-11-12" }] });
  assert.equal(result.budgetRows[0].effectiveAssignedMinor, 13_000);
  assert.equal(result.budgetRows[0].goalAllocatedMinor, 3000);
  assert.equal(result.budgetRemainingMinor, 10_000);
  assert.equal(result.goalReservedMinor, 3000);
  assert.equal(result.committedMinor, 13_000);
});

test("al gastar una reserva de meta, el gasto reemplaza la reserva sin tocar el presupuesto previo", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ categoryId: "compra", assignedMinor: 10_000 }],
    expenseSpendByCategory: new Map([["compra", 3000]]),
    goalSpendByCategory: new Map([["compra", 3000]]),
    goals: [{ id: "g", status: "completed", reservedMinor: 0, categoryId: "compra", coveredByBudget: true }],
    goalContributions: [{ goalId: "g", amountMinor: 3000, occurredOn: "2026-11-12" }],
  });
  assert.equal(result.budgetRows[0].remainingMinor, 10_000);
  assert.equal(result.goalReservedMinor, 0);
  assert.equal(result.committedMinor, 10_000);
});

test("base y adicionales elegibles cubren la obligación sin doble conteo", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [
      { categoryId: "hogar", assignedMinor: 10_000, allocationType: "base" as const },
      { categoryId: "hogar", assignedMinor: 2000, allocationType: "additional" as const },
    ],
    obligations: [{ id: "o", kind: "expense", active: true, reservedMinor: 0, categoryId: "hogar", budgetCoverageScope: "general", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-11-25", expectedMinor: 12_000, paidMinor: 0, status: "pending" }],
  });
  assert.equal(result.budgetRows[0].effectiveAssignedMinor, 12_000);
  assert.equal(result.budgetRows[0].obligationCoveredMinor, 12_000);
  assert.equal(result.committedMinor, 12_000);
});

test("una base de otro concepto no absorbe obligaciones; los adicionales sí pueden cubrir su propio concepto", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [
      { id: "base-food", categoryId: "home", conceptId: "food", spaceId: "personal", assignedMinor: 25_000, allocationType: "base" },
      { id: "extra-utility", categoryId: "home", conceptId: "utility", spaceId: "personal", assignedMinor: 8_000, allocationType: "additional" },
      { id: "extra-repair", categoryId: "home", conceptId: "repair", spaceId: "personal", assignedMinor: 4_000, allocationType: "additional" },
    ],
    obligations: [{ id: "utility", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "utility", spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "utility-dec", obligationId: "utility", dueDate: "2026-11-25", expectedMinor: 10_000, paidMinor: 0, status: "pending" }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.effectiveAssignedMinor, 39_000, "Base 25k + utilities obligation 10k - 8k utility allocation covered + repair 4k.");
  assert.equal(row.obligationCoveredMinor, 8_000);
  assert.equal(row.obligationUncoveredMinor, 2_000);
  assert.equal(row.remainingMinor, 39_000);
});

test("los pagos parciales de una obligación usan el mismo sobre una sola vez", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "utilities", categoryId: "home", conceptId: "utility", spaceId: "personal", assignedMinor: 10_000 }],
    obligations: [{ id: "utility-obligation", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "utility", spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "utility-occurrence", obligationId: "utility-obligation", dueDate: "2026-11-10", expectedMinor: 10_000, paidMinor: 4_000, status: "partial" }],
    obligationPayments: [{ occurrenceId: "utility-occurrence", amountMinor: 4_000, occurredOn: "2026-11-10", status: "confirmed", categoryId: "home", conceptId: "utility", spaceId: "personal", coverageSnapshot: "specific" }],
    expenseSpends: [{ categoryId: "home", conceptId: "utility", spaceId: "personal", amountMinor: 4_000, obligationOccurrenceId: "utility-occurrence" }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.effectiveAssignedMinor, 10_000);
  assert.equal(row.spentMinor, 4_000);
  assert.equal(row.obligationCoveredMinor, 10_000);
  assert.equal(row.obligationCoveredRemainingMinor, 6_000);
  assert.equal(row.remainingMinor, 6_000);
  assert.equal(result.committedMinor, 6_000);
});

test("un gasto independiente comparte el fondo del concepto pero no se atribuye a la obligación", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "utility-budget", categoryId: "home", conceptId: "utility", spaceId: "personal", assignedMinor: 10_000 }],
    obligations: [{ id: "utility-obligation", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "utility", spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "utility-occurrence", obligationId: "utility-obligation", dueDate: "2026-11-10", expectedMinor: 8_000, paidMinor: 0, status: "pending" }],
    expenseSpends: [{ categoryId: "home", conceptId: "utility", spaceId: "personal", amountMinor: 3_000 }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.obligationCoveredMinor, 7_000);
  assert.equal(row.obligationUncoveredMinor, 1_000);
  assert.equal(row.effectiveAssignedMinor, 11_000);
  assert.equal(row.spentMinor, 3_000);
  assert.equal(row.remainingMinor, 8_000);
});

test("un fondo general se reparte una sola vez y en orden determinista entre conceptos", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "general", categoryId: "home", conceptId: null, spaceId: "personal", assignedMinor: 10_000 }],
    obligations: ["utility-a", "utility-b"].map((conceptId) => ({ id: conceptId, kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId, spaceId: "personal", coveredByBudget: true, reserveMonth: "" })),
    obligationOccurrences: ["utility-a", "utility-b"].map((obligationId) => ({ id: `${obligationId}-occurrence`, obligationId, dueDate: "2026-11-10", expectedMinor: 8_000, paidMinor: 0, status: "pending" })),
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.obligationCoveredMinor, 10_000);
  assert.equal(row.obligationUncoveredMinor, 6_000);
  assert.equal(row.effectiveAssignedMinor, 16_000);
  assert.equal(row.remainingMinor, 16_000);
  assert.equal(row.conceptBreakdown.find((item) => item.conceptId === "utility-a")?.obligationCoveredMinor, 8_000);
  assert.equal(row.conceptBreakdown.find((item) => item.conceptId === "utility-b")?.obligationCoveredMinor, 2_000);
});

test("el cálculo de muchos conceptos y gastos mantiene resultados lineales por categoría", () => {
  const count = 2_000;
  const result = calculateCommitments({
    ...base,
    budgets: Array.from({ length: count }, (_, index) => ({ id: `budget-${index}`, categoryId: "home", conceptId: `concept-${index}`, spaceId: "personal", assignedMinor: 100 })),
    expenseSpends: Array.from({ length: count }, (_, index) => ({ categoryId: "home", conceptId: `concept-${index}`, spaceId: "personal", amountMinor: 50 })),
  });
  assert.equal(result.budgetRows[0]?.conceptBreakdown.length, count);
  assert.equal(result.budgetRows[0]?.effectiveAssignedMinor, count * 100);
  assert.equal(result.budgetRows[0]?.remainingMinor, count * 50);
});

test("unallocated category funds cover obligations deterministically within the same space", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "general", categoryId: "home", conceptId: null, spaceId: "personal", assignedMinor: 10_000 }],
    obligations: [{ id: "school", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "school", spaceId: "personal", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "school-dec", obligationId: "school", dueDate: "2026-11-25", expectedMinor: 12_000, paidMinor: 0, status: "pending" }],
  });
  assert.equal(result.budgetRows[0]?.obligationCoveredMinor, 10_000);
  assert.equal(result.budgetRows[0]?.obligationUncoveredMinor, 2_000);
  assert.equal(result.budgetRemainingMinor, 12_000, "La asignación general y la porción todavía sin cobertura siguen comprometidas.");
});

test("el exceso de un concepto conserva el remanente de otro y la porción vinculada a una tarea", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [
      { id: "overrun", categoryId: "home", conceptId: "decor", spaceId: "personal", assignedMinor: 10_000 },
      { id: "repair", categoryId: "home", conceptId: "repair", spaceId: "personal", assignedMinor: 13_000 },
    ],
    taskBudgetAllocations: [{ taskId: "door", budgetId: "repair", amountMinor: 8_000 }],
    expenseSpends: [
      { categoryId: "home", conceptId: "decor", spaceId: "personal", amountMinor: 15_000 },
      { categoryId: "home", conceptId: "repair", spaceId: "personal", amountMinor: 5_000 },
    ],
    obligations: [], obligationOccurrences: [], obligationPayments: [], goals: [], goalContributions: [],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.remainingMinor, 8_000);
  assert.equal(row.excessMinor, 5_000);
  assert.equal(row.netRemainingMinor, 3_000);
  assert.equal(row.taskRemainderMinor, 8_000);
  assert.equal(row.conceptBreakdown.find((item) => item.conceptId === "repair")?.remainingMinor, 8_000);
});

test("el exceso de una tarea no consume la porción vinculada a otra tarea", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "shared-budget", categoryId: "home", conceptId: "repair", assignedMinor: 10_000 }],
    taskBudgetAllocations: [
      { taskId: "task-a", budgetId: "shared-budget", amountMinor: 5_000 },
      { taskId: "task-b", budgetId: "shared-budget", amountMinor: 5_000 },
    ],
    expenseSpends: [{ categoryId: "home", conceptId: "repair", taskId: "task-a", amountMinor: 7_000 }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.taskRemainderMinor, 5_000, "Task B keeps its own linked portion.");
  assert.equal(row.remainingMinor, 5_000);
  assert.equal(row.excessMinor, 2_000, "Task A's excess is surfaced separately.");
  assert.equal(row.netRemainingMinor, 3_000);
});

test("el gasto de una tarea consume el fondo libre del mismo concepto sin ocultar su porción vinculada", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "decoration-budget", categoryId: "home", conceptId: "decoration", assignedMinor: 10_720 }],
    taskBudgetAllocations: [{ taskId: "decoration-task", budgetId: "decoration-budget", amountMinor: 5_000 }],
    expenseSpends: [{ categoryId: "home", conceptId: "decoration", taskId: "decoration-task", amountMinor: 10_720 }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.taskAllocatedMinor, 5_000);
  assert.equal(row.taskRemainderMinor, 0);
  assert.equal(row.freeRemainderMinor, 0);
  assert.equal(row.remainingMinor, 0);
  assert.equal(row.excessMinor, 0, "The concept has enough assigned funds for its actual spend.");
  assert.equal(row.netRemainingMinor, 0);
});

test("unlinked task spending uses only free concept funds and is not called task-covered", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "free-budget", categoryId: "home", conceptId: "repair", assignedMinor: 10_000 }],
    expenseSpends: [{ categoryId: "home", conceptId: "repair", taskId: "task-without-allocation", amountMinor: 4_000 }],
  });
  const row = result.budgetRows[0]!;
  assert.equal(row.taskRemainderMinor, 0);
  assert.equal(row.remainingMinor, 6_000);
  assert.equal(row.freeRemainderMinor, 6_000);
  assert.equal(row.excessMinor, 0);
});

test("una asignación de otro espacio no cubre una obligación aunque coincida la categoría y concepto", () => {
  const result = calculateCommitments({
    ...base,
    budgets: [{ id: "shared-category", categoryId: "home", conceptId: "utility", spaceId: "personal", assignedMinor: 20_000 }],
    obligations: [{ id: "utility", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "utility", spaceId: "household", coveredByBudget: true, reserveMonth: "" }],
    obligationOccurrences: [{ id: "utility-dec", obligationId: "utility", dueDate: "2026-11-25", expectedMinor: 15_000, paidMinor: 0, status: "pending" }],
  });
  assert.equal(result.budgetRows[0]?.obligationCoveredMinor, 0);
  assert.equal(result.budgetRows[0]?.effectiveAssignedMinor, 35_000);
});

test("consumir reserva nunca produce valores negativos", () => {
  assert.deepEqual(consumeReservation(3000, 5000), { consumedMinor: 3000, remainingReservedMinor: 0 });
});

test("las transferencias calculan porcentajes y LBTR suma un cargo fijo", () => {
  const settings = {
    transferSameBankRateBps: 50,
    transferAchRateBps: 100,
    transferLbtrSurchargeMinor: 250,
    transferBankFees: { Banreservas: { achRateBps: 125, lbtrSurchargeMinor: 300 } },
  };
  // RD$1,000 = 100,000 centavos: 0.50% = RD$5.00.
  assert.equal(transferFeeFor("same_bank", "Banco A", "Banco A", 100_000, settings), 500);
  // El banco destino tiene una tarifa ACH específica de 1.25% = RD$12.50.
  assert.equal(transferFeeFor("ach", "Banco A", "Banreservas", 100_000, settings), 1250);
  // LBTR usa ese mismo 1.25% y suma RD$3.00.
  assert.equal(transferFeeFor("lbtr", "Banco A", "Banreservas", 100_000, settings), 1550);
});

test("las comisiones bancarias usan el banco de origen y una excepción por destino", () => {
  const settings = {
    transferSameBankRateBps: 25,
    transferAchRateBps: 100,
    transferLbtrSurchargeMinor: 200,
    transferBankFees: {},
    bankTransferFees: {
      sourceA: { sameBankRateBps: 40, default: { achRateBps: 150, lbtrSurchargeMinor: 300 }, destinations: { targetB: { achRateBps: 225, lbtrSurchargeMinor: 500 } } },
      sourceB: { sameBankRateBps: 10, default: { achRateBps: 50, lbtrSurchargeMinor: 100 } },
    },
  };
  assert.equal(transferFeeFor("same_bank", "A", "A", 100_000, settings, "sourceA", "sourceA"), 400);
  assert.equal(transferFeeFor("ach", "A", "B", 100_000, settings, "sourceA", "targetB"), 2250);
  assert.equal(transferFeeFor("lbtr", "A", "C", 100_000, settings, "sourceA", null), 1800);
  assert.equal(transferFeeFor("ach", "B", "C", 100_000, settings, "sourceB", null), 500);
  assert.equal(transferFeeFor("ach", "unknown", "C", 100_000, settings, null, null), 1000);
});

test("una excepción de tarifa explícita en cero prevalece sobre el valor predeterminado", () => {
  const settings = {
    transferSameBankRateBps: 25, transferAchRateBps: 100, transferLbtrSurchargeMinor: 500,
    transferBankFees: {},
    bankTransferFees: {
      sourceA: { sameBankRateBps: 25, default: { achRateBps: 40, lbtrSurchargeMinor: 900 }, destinations: { targetB: { achRateBps: 0, lbtrSurchargeMinor: 0 } } },
    },
  };
  assert.equal(transferFeeFor("ach", "Banco A", "Banco B", 100_000, settings, "sourceA", "targetB"), 0);
  assert.equal(transferFeeFor("lbtr", "Banco A", "Banco B", 100_000, settings, "sourceA", "targetB"), 0);
  assert.equal(transferFeeFor("ach", "Banco A", "Banco C", 100_000, settings, "sourceA", "targetC"), 400);
});

test("una obligación de ingreso recurrente aparece automáticamente en el presupuesto del mes", () => {
  const rows = calculateIncomeBudgetRows(
    [{ id: "i", title: "Pago App", kind: "income", categoryId: "otros" }],
    [{ id: "o", obligationId: "i", dueDate: "2026-11-25", expectedMinor: 250_000, paidMinor: 50_000 }],
  );
  assert.deepEqual(rows[0], {
    id: "income-o", month: "2026-11", obligationId: "i", title: "Pago App", categoryId: "otros",
    expectedMinor: 250_000, receivedMinor: 50_000, remainingMinor: 200_000, paymentMode: "fixed", status: "partial", stoppedFromMonth: null,
  });
});

test("la disponibilidad después de ingresos sólo suma lo pendiente", () => {
  const rows = [
    { month: "2026-11", remainingMinor: 200_000 },
    { month: "2026-11", remainingMinor: 50_000 },
    { month: "2026-12", remainingMinor: 900_000 },
    { month: "2026-11", remainingMinor: -10_000 },
  ];
  assert.equal(calculateRemainingIncomeForMonth(rows, "2026-11"), 250_000);
});

test("la clasificación posterior no reinterpreta pagos anteriores sin evidencia", () => {
  const result = calculateCommitments({ ...base,
    budgets: [{ id: "b", categoryId: "home", conceptId: "old", assignedMinor: 10000 }],
    obligations: [{ id: "o", kind: "expense", active: true, reservedMinor: 0, categoryId: "home", conceptId: "new", budgetCoverageScope: "additional", coveredByBudget: false, reserveMonth: "" }],
    obligationOccurrences: [{ id: "v", obligationId: "o", dueDate: "2026-11-10", expectedMinor: 8000, paidMinor: 8000, status: "paid" }],
    obligationPayments: [
      { occurrenceId: "v", amountMinor: 4000, occurredOn: "2026-11-10", status: "confirmed", categoryId: "home", conceptId: "old", coverageSnapshot: "specific" },
      { occurrenceId: "v", amountMinor: 4000, occurredOn: "2026-11-10", status: "confirmed", categoryId: "home", conceptId: "old" },
    ],
  });
  const row = result.budgetRows[0]!;
  const old = row.conceptBreakdown.find(item => item.conceptId === "old")!;
  assert.equal(old.obligationCoveredMinor, 4000);
  assert.equal(old.obligationCoverageUnknownMinor, 4000);
  assert.equal(row.spentMinor, 0); // The separate expense stream supplies executed spending.
});
