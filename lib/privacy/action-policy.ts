const taskAccountingFields = new Set([
  "actual", "expenseCategoryId", "expenseConceptId", "expenseAdjustmentPending",
]);
const nonFinancialShoppingActions = new Set([
  "shopping.aisle.save", "shopping.branch.save", "shopping.category.save", "shopping.establishment.save",
  "shopping.import.commit", "shopping.list.copy", "shopping.list.create", "shopping.list.item.add", "shopping.list.item.update", "shopping.list.update",
  "shopping.location.save", "shopping.price.observe", "shopping.product.categorize", "shopping.product.save",
  "shopping.receipt.line.resolve", "shopping.receipt.prepare", "shopping.receipt.reconcile",
  "shopping.session.cancel", "shopping.session.finish", "shopping.session.item.add", "shopping.session.item.update",
  "shopping.session.start", "shopping.session.update", "shopping.tax_rule.save", "shopping.term.replace", "shopping.term.save",
]);

function hasOwn(value: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/**
 * The Finance privacy gate protects accounting operations and structured
 * accounting values. Ordinary record text, task estimates, shopping prices,
 * and purchase reconciliation remain usable while Finance is locked.
 */
export function actionRequiresFinance(body: Record<string, unknown>): boolean {
  const action = String(body.action || "");

  if (["backup.restore", "backup.restoreV2", "importBackup", "addMovement", "deleteMovement"].includes(action)) return true;
  if (action.startsWith("finance.")) return true;

  if (action === "workspace") return hasOwn(body, "budgetLimit");
  if (action === "project.create" || action === "project.update")
    return hasOwn(body, "budgetMinor") || hasOwn(body, "spentMinor");
  if (action === "createTask" || action === "updateTask")
    return Object.keys(body).some(key => taskAccountingFields.has(key));

  // Linking a shopping invoice to a bank movement crosses into bookkeeping.
  // Product matching, price observations, receipts, lists, and active carts do not.
  if (action === "shopping.receipt.link_transaction" || action.startsWith("shopping.financeLink.")) return true;

  if (action.startsWith("shopping.")) return !nonFinancialShoppingActions.has(action);
  if (["createTask", "updateTask", "task.context", "setDone", "archiveTask", "duplicateTask", "addNote", "editNote", "deleteNote", "reorder",
    "area.create", "area.update", "area.delete", "project.create", "project.update", "project.delete",
    "event.create", "event.update", "event.cancel"].includes(action)) return false;

  // New or unrecognized actions fail closed until their data boundary is reviewed.
  return true;
}
