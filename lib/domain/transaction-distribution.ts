export type TransactionDistributionLine = {
  id?: string;
  position?: number;
  categoryId: string;
  conceptId: string;
  amountMinor: number;
  detail?: string;
  taskId?: string | null;
  projectId?: string | null;
};

export type EffectiveDistributionLine = {
  id: string;
  categoryId: string | null;
  conceptId: string | null;
  amountMinor: number;
  detail: string;
  taskId: string | null;
  projectId: string | null;
  implicit: boolean;
};

export type DistributionHeader = {
  id: string;
  type: string;
  amountMinor: number;
  categoryId?: string | null;
  conceptId?: string | null;
  detail?: string | null;
  taskId?: string | null;
  projectId?: string | null;
  obligationOccurrenceId?: string | null;
  goalId?: string | null;
};

export type DistributionCheck = {
  distributedMinor: number;
  remainingMinor: number;
  valid: boolean;
  errors: string[];
};

function normalizedAttributionDetail(value: string | undefined) {
  return (value || "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Returns later line indexes that repeat the same full semantic attribution. */
export function findDuplicateDistributionLineIndexes(lines: readonly TransactionDistributionLine[]) {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  for (const [index, line] of lines.entries()) {
    const categoryId = line.categoryId?.trim() || "";
    const conceptId = line.conceptId?.trim() || "";
    if (!categoryId || !conceptId) continue;
    const attribution = JSON.stringify([
      categoryId,
      conceptId,
      line.taskId?.trim() || null,
      line.projectId?.trim() || null,
      normalizedAttributionDetail(line.detail),
    ]);
    if (seen.has(attribution)) duplicates.push(index);
    else seen.add(attribution);
  }
  return duplicates;
}

/**
 * The legacy header is the implicit allocation for simple transactions. An
 * explicit distribution replaces it for principal attribution; operational
 * taxes and fees remain separate and keep their existing classification.
 */
export function effectiveTransactionDistributions(
  transaction: DistributionHeader,
  persistedLines: readonly TransactionDistributionLine[] = [],
): EffectiveDistributionLine[] {
  if (persistedLines.length) {
    return persistedLines.map((line, index) => ({
      id: line.id || `${transaction.id}:line:${index + 1}`,
      categoryId: line.categoryId || null,
      conceptId: line.conceptId || null,
      amountMinor: line.amountMinor,
      detail: line.detail || "",
      taskId: line.taskId || null,
      projectId: line.projectId || null,
      implicit: false,
    }));
  }
  return [{
    id: `${transaction.id}:implicit`,
    categoryId: transaction.categoryId || null,
    conceptId: transaction.conceptId || null,
    amountMinor: transaction.amountMinor,
    detail: transaction.detail || "",
    taskId: transaction.taskId || null,
    projectId: transaction.projectId || null,
    implicit: true,
  }];
}

export function inspectTransactionDistribution(
  lines: readonly TransactionDistributionLine[],
  baseMinor: number,
): DistributionCheck {
  const errors: string[] = [];
  if (!Number.isSafeInteger(baseMinor) || baseMinor <= 0) errors.push("La base imputable debe ser un importe positivo en centavos enteros.");
  if (lines.length < 2) errors.push("La distribución requiere al menos dos líneas.");
  if (lines.length > 50) errors.push("La distribución admite un máximo de 50 líneas.");

  let distributedMinor = 0;
  const duplicateIndexes = new Set(findDuplicateDistributionLineIndexes(lines));
  for (const [index, line] of lines.entries()) {
    if (!line.categoryId?.trim()) errors.push(`La línea ${index + 1} requiere una partida.`);
    if (!line.conceptId?.trim()) errors.push(`La línea ${index + 1} requiere un concepto.`);
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
      errors.push(`El importe de la línea ${index + 1} debe ser un entero positivo en centavos.`);
    } else {
      distributedMinor += line.amountMinor;
      if (!Number.isSafeInteger(distributedMinor)) errors.push("La suma distribuida excede el rango monetario permitido.");
    }
    // A category/concept pair can intentionally appear more than once when
    // attribution differs by task, project, or line detail. Row IDs and
    // position do not make an otherwise identical line distinct.
    if (duplicateIndexes.has(index)) {
      errors.push(`La línea ${index + 1} duplica la misma partida, concepto y atribución; consolida el importe o añade un detalle distinto para conservar un desglose intencional.`);
    }
  }
  if (Number.isSafeInteger(baseMinor) && baseMinor > 0 && distributedMinor !== baseMinor) errors.push(distributedMinor < baseMinor
    ? `Faltan ${baseMinor - distributedMinor} centavos por distribuir.`
    : `Hay ${distributedMinor - baseMinor} centavos distribuidos en exceso.`);

  return { distributedMinor, remainingMinor: baseMinor - distributedMinor, valid: errors.length === 0, errors };
}

export function validateExpenseDistribution(
  transaction: DistributionHeader,
  lines: readonly TransactionDistributionLine[],
) {
  if (transaction.type !== "expense") throw new Error("Solo los gastos efectivos admiten distribución en esta versión.");
  if (transaction.obligationOccurrenceId) throw new Error("No se puede distribuir un pago vinculado a una obligación; conserva su regla de pago parcial.");
  if (transaction.goalId) throw new Error("No se puede distribuir un gasto que consume una reserva de meta.");
  const check = inspectTransactionDistribution(lines, transaction.amountMinor);
  if (!check.valid) throw new Error(check.errors.join(" "));
  return check;
}
