import { z } from "zod";
import { authenticateMcpRequest, McpAuthenticationError, type McpOwnerPolicy } from "../auth.ts";
import { finishDeniedRequest, readBoundedJson } from "../plans/limits.ts";
import { randomChallenge } from "../plans/canonical.ts";
import { PlanError } from "../plans/types.ts";
import { MCP_SCHEMA_MANIFEST } from "./manifest.generated.ts";
import { inspectMcpSchema, installMcpSchema, schemaInstallSummary, schemaInstallerError, schemaInstallerJson } from "./installer.ts";
import type { DomainDatabase } from "../../domain/context.ts";

const cookieName = "__Host-veo-schema-csrf";
const csrfPattern = /^[A-Za-z0-9_-]{43}$/;
const installBody = z.object({
  action: z.literal("install"),
  manifestVersion: z.literal(MCP_SCHEMA_MANIFEST.version),
  manifestDigest: z.literal(MCP_SCHEMA_MANIFEST.digest),
  schemaDigest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export type SchemaInstallerDependencies = {
  database: DomainDatabase;
  ownerPolicy: McpOwnerPolicy;
  origin?: string;
  allowInstall?: boolean;
  writesSuspended?: boolean;
  recoveryReadOnly?: boolean;
};

function ownerSession(request: Request, policy: McpOwnerPolicy, configuredOrigin?: string) {
  const actor = authenticateMcpRequest(request, policy);
  const requestOrigin = new URL(request.url).origin;
  const origin = configuredOrigin || requestOrigin;
  let parsed: URL;
  try { parsed = new URL(origin); }
  catch { throw new PlanError("schema_installer_unavailable", "El origen administrativo no está configurado correctamente.", 503); }
  if (parsed.protocol !== "https:" || parsed.origin !== origin || requestOrigin !== origin) {
    throw new PlanError("origin_mismatch", "El instalador solo acepta su origen HTTPS configurado.", 403);
  }
  const values = (request.headers.get("cookie") || "").split(";").map(value => value.trim()).filter(value => value.startsWith(`${cookieName}=`));
  const token = values.length === 1 && csrfPattern.test(values[0].slice(cookieName.length + 1)) ? values[0].slice(cookieName.length + 1) : "";
  if (request.method === "POST" && (
    request.headers.get("origin") !== origin
    || !token
    || request.headers.get("x-veo-schema-csrf") !== token
    || request.headers.get("content-type")?.split(";")[0].trim().toLocaleLowerCase("en-US") !== "application/json"
  )) throw new PlanError("csrf_failed", "Inicia la instalación desde el Site autenticado.", 403);
  return { actor, token: token || randomChallenge(), origin };
}

/** Owner-authenticated same-origin installer; no SQL or object names are accepted from the request. */
export async function handleMcpSchemaInstallerRequest(request: Request, dependencies: SchemaInstallerDependencies) {
  try {
    if (request.method !== "GET" && request.method !== "POST") return schemaInstallerJson({ error: "method_not_allowed" }, 405);
    const { actor, token } = ownerSession(request, dependencies.ownerPolicy, dependencies.origin);
    if (request.method === "GET") {
      const inspection = await inspectMcpSchema(dependencies.database);
      return schemaInstallerJson({ ...schemaInstallSummary(inspection), csrfToken: token,
        maintenance: { writesSuspended: dependencies.writesSuspended === true, recoveryReadOnly: dependencies.recoveryReadOnly === true,
          installAllowed: dependencies.allowInstall === true } }, 200, token);
    }
    if (!dependencies.allowInstall) throw new PlanError("maintenance_required", "Suspende las escrituras antes de instalar el esquema.", 409);
    const payload = installBody.safeParse(await readBoundedJson(request, 2_048));
    if (!payload.success) throw new PlanError("invalid_input", "La acción del instalador no coincide con el manifiesto vigente.", 400);
    const result = await installMcpSchema(dependencies.database, actor, Date.now(), payload.data.schemaDigest);
    return schemaInstallerJson({ status: result.status, ...schemaInstallSummary(result.inspection),
      maintenance: { writesSuspended: true, recoveryReadOnly: false, installAllowed: true } });
  } catch (error) {
    await finishDeniedRequest(request);
    if (error instanceof McpAuthenticationError) return schemaInstallerJson({ error: error.code, message: error.message }, error.status);
    return schemaInstallerError(error);
  }
}
