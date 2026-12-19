/** Only notices whose domain is accounting data require the Finance lock. */
export function notificationIsFinancial(module: string) {
  return module === "obligations" || module === "budgets";
}
