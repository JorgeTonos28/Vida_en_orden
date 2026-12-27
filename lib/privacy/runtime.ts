import { recoveryReadOnly, siteDatabase } from "../maintenance/write-suspension.ts";
import { env } from "cloudflare:workers";
import type { McpOwnerPolicy } from "../mcp/auth.ts";
import type { Dependencies } from "./privacy-http.ts";
import { resolveSiteAccess } from "../access/site-access.ts";

export type PrivacyRuntimeEnvironment = {
  DB?: D1Database;
  VEO_WRITE_MODE?: string;
  MCP_OWNER_USER_ID?: string;
  MCP_OWNER_EMAIL?: string;
  MCP_APPROVAL_ORIGIN?: string;
};

export function privacyDependencies(environment = env as unknown as PrivacyRuntimeEnvironment): Dependencies {
  const database = siteDatabase(environment);
  if (!database) throw new Error("Privacy database unavailable");
  const ownerPolicy: McpOwnerPolicy = { ownerUserId: environment.MCP_OWNER_USER_ID, ownerEmail: environment.MCP_OWNER_EMAIL };
  return {
    database, ownerPolicy, origin: environment.MCP_APPROVAL_ORIGIN || "",
    resolveIdentity: async request => {
      const access = await resolveSiteAccess(request, database, ownerPolicy);
      return { userId: access.tenantId, email: access.email, fullName: access.fullName };
    },
  };
}

/** Only the privacy endpoint may use this binding in the recovery build.
 * Its handler accepts only unlock challenges, assertions and locking. */
export function privacyEndpointDependencies(environment = env as unknown as PrivacyRuntimeEnvironment): Dependencies {
  const dependencies = privacyDependencies(environment);
  if (!recoveryReadOnly()) return dependencies;
  if (!environment.DB) throw new Error("Privacy database unavailable");
  return { ...dependencies, database: environment.DB, recoveryUnlockOnly: true };
}
