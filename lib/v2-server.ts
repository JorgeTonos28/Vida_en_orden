import { siteDatabase, type WriteEnvironment } from "./maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { runWithDomainDatabase } from "./domain/context";
import * as service from "./domain/v2-service";
import { HOUSEHOLD_SCOPE } from "./data-scopes";
export const v2StateFor = (ownerId: string, options: Parameters<typeof service.v2StateFor>[1] = {}, homeScopeId = HOUSEHOLD_SCOPE) => runWithDomainDatabase(siteDatabase(env as unknown as WriteEnvironment), () => service.v2StateFor(ownerId, options), undefined, homeScopeId);
export const v2Action = (ownerId: string, body: Record<string, unknown>, options: Parameters<typeof service.v2Action>[2] = {}, homeScopeId = HOUSEHOLD_SCOPE) => runWithDomainDatabase(siteDatabase(env as unknown as WriteEnvironment), () => service.v2Action(ownerId, body, options), undefined, homeScopeId);
