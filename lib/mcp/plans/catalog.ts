import { nonFinancialActions } from "./non-financial.ts";
import { financialActions } from "./financial.ts";
import { shoppingActions } from "./shopping-actions.ts";
import type { ActionRegistry } from "./types.ts";
export const actionRegistry: ActionRegistry = new Map([...nonFinancialActions,...financialActions,...shoppingActions].map((entry) => [entry.kind, entry]));
