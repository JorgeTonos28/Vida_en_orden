import { siteDatabase, isSuspendedDatabase, type WriteEnvironment } from "./maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { runWithDomainDatabase } from "./domain/context";
import * as service from "./domain/home-service";
import { HOUSEHOLD_SCOPE } from "./data-scopes";
export type { Task, Note, Movement } from "./domain/home-service";
export { userId, userName } from "./domain/home-service";
const database = () => siteDatabase(env as unknown as WriteEnvironment);
export const ensureSeed = (homeScopeId = HOUSEHOLD_SCOPE) => {
  const db = database();
  if (db && isSuspendedDatabase(db)) return Promise.resolve();
  return runWithDomainDatabase(db, () => service.ensureSeed(), undefined, homeScopeId);
};
export const stateFor = (homeScopeId = HOUSEHOLD_SCOPE, preferenceUserId = homeScopeId) => runWithDomainDatabase(database(), () => service.stateFor(preferenceUserId), undefined, homeScopeId);
export const action = (requestUser: string, author: string, body: Record<string, unknown>, options: { financeUnlocked?: boolean } = {}, homeScopeId = HOUSEHOLD_SCOPE) => runWithDomainDatabase(database(), () => service.action(requestUser, author, body, options), undefined, homeScopeId);
