export type LogicalBackupPayload = Record<string, unknown>;

/**
 * The JSON restore does not yet restore Shopping collections. Reject populated
 * Shopping payloads before any caller starts replacing household or finance data.
 */
export function assertRestorableLogicalBackup(value: unknown): asserts value is LogicalBackupPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("El respaldo lógico no tiene un objeto raíz válido.");
  const source = value as LogicalBackupPayload;
  const shopping = source.shopping;
  if (!shopping || typeof shopping !== "object" || Array.isArray(shopping)) return;
  if (Object.entries(shopping as Record<string, unknown>).some(([key, rows]) => key !== "available" && Array.isArray(rows) && rows.length > 0)) {
    throw new Error("Este respaldo contiene datos de Compras, cuya restauración aún no está disponible. No se aplicó ningún cambio.");
  }
}

/**
 * Validate links before the restore route starts replacing any user data.
 * A JSON backup is untrusted input: every relation must resolve inside the
 * same backup payload, which is the only tenant's data being restored.
 */
export function assertRestorableLogicalBackupReferences(value: unknown): asserts value is LogicalBackupPayload {
  assertRestorableLogicalBackup(value);
  const source = value as LogicalBackupPayload;
  if (Number(source.version) !== 2) return;
  const rows = (candidate: unknown, label: string): Array<Record<string, unknown>> => {
    if (candidate === undefined || candidate === null) return [];
    if (!Array.isArray(candidate) || candidate.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new Error(`${label} tiene una estructura inválida.`);
    return candidate as Array<Record<string, unknown>>;
  };
  const ids = (candidate: unknown, label: string) => {
    const entries = rows(candidate, label);
    const result = new Set(entries.map(row => String(row.id || "")));
    if (result.has("") || result.size !== entries.length) throw new Error(`${label} contiene identificadores inválidos.`);
    return result;
  };
  const requireRef = (id: unknown, allowed: Set<string>, message: string) => {
    if (id != null && id !== "" && !allowed.has(String(id))) throw new Error(message);
  };
  const areas = ids(source.areas, "Las áreas");
  const projects = ids(source.projects, "Los proyectos");
  const tasks = ids(source.tasks, "Las tareas");
  const events = rows(source.events, "Los eventos");
  const finance = source.finance && typeof source.finance === "object" && !Array.isArray(source.finance)
    ? source.finance as Record<string, unknown>
    : {};
  const accounts = ids(finance.accounts, "Las cuentas");
  const banks = ids(finance.banks, "Los bancos");
  const spaces = rows(finance.spaces, "Los espacios financieros");
  const spaceIds = ids(spaces, "Los espacios financieros");
  const categories = ids(finance.categories, "Las categorías");
  const concepts = ids(finance.concepts, "Los conceptos");
  const conceptCategoryPairs = new Set(rows(finance.conceptCategories, "Las relaciones concepto–categoría")
    .map((relation) => `${String(relation.conceptId || "")}\u0000${String(relation.categoryId || "")}`));
  const obligations = ids(finance.obligations, "Las obligaciones");
  const goals = ids(finance.goals, "Las metas");
  const occurrences = ids(finance.occurrences, "Los vencimientos");
  const transactions = rows(finance.transactions, "Los movimientos");
  const transactionIds = ids(finance.transactions, "Los movimientos");
  const fullSpaceBudgetRows = rows(finance.spaceBudgetAllocations, "Las asignaciones presupuestarias por espacio");
  const storedBudgetRows = fullSpaceBudgetRows.length ? fullSpaceBudgetRows : rows(finance.budgetAllocations, "Las asignaciones presupuestarias");
  const budgetRows = storedBudgetRows.length ? storedBudgetRows : finance.budgets;
  const budgets = ids(budgetRows, "Las asignaciones presupuestarias");

  const bankNames = new Set<string>();
  for (const bank of rows(finance.banks, "Los bancos")) {
    const name = String(bank.displayName || "").trim().normalize("NFKC").toLocaleLowerCase();
    if (!name || bankNames.has(name)) throw new Error("Los bancos contienen nombres vacíos o repetidos.");
    bankNames.add(name);
    const fees = bank.transferFees && typeof bank.transferFees === "object" && !Array.isArray(bank.transferFees)
      ? bank.transferFees as Record<string, unknown>
      : {};
    const destinations = fees.destinations && typeof fees.destinations === "object" && !Array.isArray(fees.destinations)
      ? fees.destinations as Record<string, unknown>
      : {};
    for (const destinationId of Object.keys(destinations)) {
      if (!banks.has(destinationId) || destinationId === String(bank.id)) throw new Error("Una comisión bancaria referencia un destino inexistente o igual al banco de origen.");
    }
  }
  for (const account of rows(finance.accounts, "Las cuentas")) requireRef(account.bankId, banks, "Una cuenta referencia un banco que no pertenece a este respaldo.");
  const assignedAccountIds = new Set<string>();
  for (const space of spaces) {
    const name = String(space.name || "").trim();
    if (!name) throw new Error("Un espacio financiero no tiene nombre.");
    const accountIds = space.accountIds;
    if (accountIds !== undefined && (!Array.isArray(accountIds) || accountIds.some((id) => typeof id !== "string"))) throw new Error("Las cuentas asignadas a un espacio tienen una estructura inválida.");
    for (const accountId of (Array.isArray(accountIds) ? accountIds : []) as string[]) {
      requireRef(accountId, accounts, "Un espacio financiero referencia una cuenta que no pertenece a este respaldo.");
      if (assignedAccountIds.has(accountId)) throw new Error("Una cuenta está asignada a más de un espacio financiero.");
      assignedAccountIds.add(accountId);
    }
  }
  requireRef(finance.defaultSpaceId, spaceIds, "El espacio financiero predeterminado no pertenece a este respaldo.");
  requireRef(finance.selectedSpaceId, spaceIds, "El espacio financiero seleccionado no pertenece a este respaldo.");

  for (const project of rows(source.projects, "Los proyectos")) requireRef(project.areaId, areas, "Un proyecto referencia un área que no pertenece a este respaldo.");
  for (const task of rows(source.tasks, "Las tareas")) {
    requireRef(task.parentId, tasks, "Una subtarea referencia una tarea que no pertenece a este respaldo.");
    requireRef(task.areaId, areas, "Una tarea referencia un área que no pertenece a este respaldo.");
    requireRef(task.projectId, projects, "Una tarea referencia un proyecto que no pertenece a este respaldo.");
    requireRef(task.expenseCategoryId, categories, "Una tarea referencia una categoría que no pertenece a este respaldo.");
    requireRef(task.expenseConceptId, concepts, "Una tarea referencia un concepto que no pertenece a este respaldo.");
  }
  for (const event of events) {
    requireRef(event.areaId, areas, "Un evento referencia un área que no pertenece a este respaldo.");
    requireRef(event.projectId, projects, "Un evento referencia un proyecto que no pertenece a este respaldo.");
    requireRef(event.linkedTaskId, tasks, "Un evento referencia una tarea que no pertenece a este respaldo.");
  }
  for (const relation of rows(finance.conceptCategories, "Las relaciones de conceptos")) {
    requireRef(relation.conceptId, concepts, "Una relación de concepto referencia un concepto que no pertenece a este respaldo.");
    requireRef(relation.categoryId, categories, "Una relación de concepto referencia una categoría que no pertenece a este respaldo.");
  }
  for (const budget of rows(budgetRows, "Las asignaciones presupuestarias")) {
    requireRef(budget.categoryId, categories, "Una asignación presupuestaria referencia una categoría que no pertenece a este respaldo.");
    requireRef(budget.conceptId, concepts, "Una asignación presupuestaria referencia un concepto que no pertenece a este respaldo.");
    requireRef(budget.sourceTaskId, tasks, "Una asignación presupuestaria referencia una tarea que no pertenece a este respaldo.");
    requireRef(budget.spaceId, spaceIds, "Una asignación presupuestaria referencia un espacio financiero que no pertenece a este respaldo.");
  }
  for (const allocation of rows(finance.taskBudgetAllocations, "Los repartos presupuestarios")) {
    requireRef(allocation.taskId, tasks, "Un reparto presupuestario referencia una tarea que no pertenece a este respaldo.");
    requireRef(allocation.budgetId, budgets, "Un reparto presupuestario referencia una asignación que no pertenece a este respaldo.");
  }
  for (const obligation of rows(finance.obligations, "Las obligaciones")) {
    requireRef(obligation.accountId, accounts, "Una obligación referencia una cuenta que no pertenece a este respaldo.");
    requireRef(obligation.categoryId, categories, "Una obligación referencia una categoría que no pertenece a este respaldo.");
    requireRef(obligation.conceptId, concepts, "Una obligación referencia un concepto que no pertenece a este respaldo.");
    if (obligation.conceptId && obligation.categoryId && !conceptCategoryPairs.has(`${String(obligation.conceptId)}\u0000${String(obligation.categoryId)}`)) {
      throw new Error("Una obligación referencia un concepto que no está relacionado con su categoría.");
    }
    if (obligation.conceptId && (!obligation.categoryId || String(obligation.kind) !== "expense")) throw new Error("El concepto presupuestario de una obligación requiere una categoría de gasto.");
  }
  for (const goal of rows(finance.goals, "Las metas")) {
    requireRef(goal.accountId, accounts, "Una meta referencia una cuenta que no pertenece a este respaldo.");
    requireRef(goal.categoryId, categories, "Una meta referencia una categoría que no pertenece a este respaldo.");
    requireRef(goal.linkedTaskId, tasks, "Una meta referencia una tarea que no pertenece a este respaldo.");
    requireRef(goal.linkedProjectId, projects, "Una meta referencia un proyecto que no pertenece a este respaldo.");
  }
  for (const occurrence of rows(finance.occurrences, "Los vencimientos")) {
    requireRef(occurrence.obligationId, obligations, "Un vencimiento referencia una obligación que no pertenece a este respaldo.");
    requireRef(occurrence.transactionId, transactionIds, "Un vencimiento referencia un movimiento que no pertenece a este respaldo.");
  }
  for (const entry of rows(finance.goalEntries, "Los aportes")) requireRef(entry.goalId, goals, "Un aporte referencia una meta que no pertenece a este respaldo.");
  for (const transaction of transactions) {
    requireRef(transaction.accountId, accounts, "Un movimiento referencia una cuenta que no pertenece a este respaldo.");
    requireRef(transaction.destinationAccountId, accounts, "Una transferencia referencia una cuenta que no pertenece a este respaldo.");
    requireRef(transaction.categoryId, categories, "Un movimiento referencia una categoría que no pertenece a este respaldo.");
    requireRef(transaction.feeCategoryId, categories, "Un cargo referencia una categoría que no pertenece a este respaldo.");
    requireRef(transaction.conceptId, concepts, "Un movimiento referencia un concepto que no pertenece a este respaldo.");
    requireRef(transaction.taskId, tasks, "Un movimiento referencia una tarea que no pertenece a este respaldo.");
    requireRef(transaction.projectId, projects, "Un movimiento referencia un proyecto que no pertenece a este respaldo.");
    requireRef(transaction.obligationOccurrenceId, occurrences, "Un movimiento referencia un vencimiento que no pertenece a este respaldo.");
    requireRef(transaction.goalId, goals, "Un movimiento referencia una meta que no pertenece a este respaldo.");
    for (const line of rows(transaction.distributions, "Las distribuciones")) {
      requireRef(line.categoryId, categories, "Una distribución referencia una categoría que no pertenece a este respaldo.");
      requireRef(line.conceptId, concepts, "Una distribución referencia un concepto que no pertenece a este respaldo.");
      requireRef(line.taskId, tasks, "Una distribución referencia una tarea que no pertenece a este respaldo.");
      requireRef(line.projectId, projects, "Una distribución referencia un proyecto que no pertenece a este respaldo.");
    }
  }
  const notes = rows(source.notes, "Las notas");
  const movements = rows(source.movements, "Los movimientos de tareas");
  ids(notes, "Las notas");
  ids(movements, "Los movimientos de tareas");
  for (const note of notes) requireRef(note.taskId, tasks, "Una nota referencia una tarea que no pertenece a este respaldo.");
  for (const movement of movements) requireRef(movement.taskId, tasks, "Un movimiento de tarea referencia una tarea que no pertenece a este respaldo.");
}

export function logicalBackupCoverage(state: Record<string, unknown>) {
  const finance = state.finance && typeof state.finance === "object" ? state.finance as Record<string, unknown> : {};
  const shopping = state.shopping && typeof state.shopping === "object" ? state.shopping as Record<string, unknown> : {};
  const collectionsAtLimit = Object.entries(shopping)
    .filter(([key, rows]) => key !== "available" && Array.isArray(rows) && rows.length >= 5000)
    .map(([key]) => key)
    .sort();
  const audits = Array.isArray(finance.audits) ? finance.audits.length : 0;
  return {
    kind: "logical-json",
    scope: "datos de hogar compartidos y datos de negocio del propietario autenticado",
    audit: {
      rowsIncluded: audits,
      ownerScoped: true,
      completeForOwner: true,
      restoredFromJson: false,
      note: "Se conserva la bitácora existente; las filas incluidas sirven como archivo de referencia y no se reinsertan como eventos verificados.",
    },
    shopping: {
      included: shopping.available === true,
      restorationSupported: false,
      maxRowsPerCollection: 5000,
      collectionsAtLimit,
      possiblyTruncated: collectionsAtLimit.length > 0,
    },
    excluded: ["esquema físico y ledger de D1", "identidad y configuración de la instalación", "propuestas, autorizaciones, evidencias, nonces y estado interno de MCP"],
  };
}
