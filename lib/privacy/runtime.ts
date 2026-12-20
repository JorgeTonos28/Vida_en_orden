import { env } from "cloudflare:workers";
import type { McpOwnerPolicy } from "../mcp/auth.ts";
import type { Dependencies } from "./privacy-http.ts";
import { resolveSiteAccess } from "../access/site-access.ts";

export type PrivacyRuntimeEnvironment = {
  DB?: D1Database;
  MCP_OWNER_USER_ID?: string;
  MCP_OWNER_EMAIL?: string;
  MCP_APPROVAL_ORIGIN?: string;
};

export function privacyDependencies(environment = env as unknown as PrivacyRuntimeEnvironment): Dependencies {
  if (!environment.DB) throw new Error("Privacy database unavailable");
  const ownerPolicy: McpOwnerPolicy = { ownerUserId: environment.MCP_OWNER_USER_ID, ownerEmail: environment.MCP_OWNER_EMAIL };
  return {
    database: environment.DB, ownerPolicy, origin: environment.MCP_APPROVAL_ORIGIN || "",
    resolveIdentity: async request => {
      const access = await resolveSiteAccess(request, environment.DB!, ownerPolicy);
      return { userId: access.tenantId, email: access.email, fullName: access.fullName };
    },
  };
}
