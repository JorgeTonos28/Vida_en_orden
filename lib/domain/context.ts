import { AsyncLocalStorage } from "node:async_hooks";
import { HOUSEHOLD_SCOPE } from "../data-scopes.ts";

export type DomainDatabase = Pick<D1Database, "prepare" | "batch">;
type DomainContext = { database: DomainDatabase; now?: () => Date; proposalExecution?: true; homeScopeId?: string };
const contexts = new AsyncLocalStorage<DomainContext>();

export function runWithDomainDatabase<T>(database: DomainDatabase | undefined, run: () => T, now?: () => Date, homeScopeId = HOUSEHOLD_SCOPE): T {
  if (!database) throw new Error("Base de datos no disponible");
  if (!homeScopeId || homeScopeId.length > 300) throw new Error("Ámbito privado no válido");
  return contexts.run({ database, now, homeScopeId }, run);
}

export function runWithProposalDomainDatabase<T>(database: DomainDatabase | undefined, run: () => T, now?: () => Date): T {
  if (!database) throw new Error("Base de datos no disponible");
  return contexts.run({ database, now, proposalExecution: true }, run);
}

export function isProposalDomainExecution(): boolean {
  return contexts.getStore()?.proposalExecution === true;
}

export function domainDatabase(): DomainDatabase {
  const context = contexts.getStore();
  if (!context) throw new Error("Contexto de dominio no disponible");
  return context.database;
}

export function domainNow(): string {
  return (contexts.getStore()?.now?.() ?? new Date()).toISOString();
}

export function domainHomeScope(): string {
  return contexts.getStore()?.homeScopeId || HOUSEHOLD_SCOPE;
}
