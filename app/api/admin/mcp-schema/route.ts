import { writesSuspended, recoveryReadOnly, type WriteEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { finishDeniedRequest } from "@/lib/mcp/plans/limits";
import { handleMcpSchemaInstallerRequest } from "@/lib/mcp/schema/installer-http";
import { schemaInstallerError } from "@/lib/mcp/schema/installer";
export const runtime = "nodejs";

async function handle(request: Request) {
  try {
    const environment = env as unknown as { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string; MCP_SCHEMA_INSTALL_ORIGIN?: string };
    if (!environment.DB) throw Error("Database unavailable");
    return await handleMcpSchemaInstallerRequest(request, {
      database: environment.DB,
      writesSuspended: writesSuspended(environment as WriteEnvironment),
      recoveryReadOnly: recoveryReadOnly(),
      allowInstall: writesSuspended(environment as WriteEnvironment) && !recoveryReadOnly(),
      ownerPolicy: { ownerUserId: environment.MCP_OWNER_USER_ID, ownerEmail: environment.MCP_OWNER_EMAIL },
      origin: environment.MCP_SCHEMA_INSTALL_ORIGIN,
    });
  } catch (error) {
    await finishDeniedRequest(request);
    return schemaInstallerError(error);
  }
}

export { handle as GET, handle as POST };
