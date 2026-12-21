import { env } from "cloudflare:workers";
import { runWithDomainDatabase } from "./domain/context";
import * as service from "./domain/home-service";
import { HOUSEHOLD_SCOPE } from "./data-scopes";
export type { Task, Note, Movement } from "./domain/home-service";
export { userId, userName } from "./domain/home-service";
export const ensureSeed = (homeScopeId = HOUSEHOLD_SCOPE) => runWithDomainDatabase(env.DB, () => service.ensureSeed(), undefined, homeScopeId);
export const stateFor = (homeScopeId = HOUSEHOLD_SCOPE, preferenceUserId = homeScopeId) => runWithDomainDatabase(env.DB, () => service.stateFor(preferenceUserId), undefined, homeScopeId);
export const action = (requestUser: string, author: string, body: Record<string, unknown>, options: { financeUnlocked?: boolean } = {}, homeScopeId = HOUSEHOLD_SCOPE) => runWithDomainDatabase(env.DB, () => service.action(requestUser, author, body, options), undefined, homeScopeId);
