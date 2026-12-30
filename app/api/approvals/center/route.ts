import { env } from "cloudflare:workers";
import { authenticateMcpRequest } from "@/lib/mcp/auth";
import { MCP_SCHEMA_MANIFEST } from "@/lib/mcp/schema/manifest.generated";
import { privacyAccess, privacyErrorResponse, privacyJson } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";

export const runtime = "nodejs";
type CenterEnvironment = { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string };
type Row = Record<string, unknown>;
const tableReady = async (database: D1Database, name: string) => {
  try { return (await database.prepare(`PRAGMA table_info(${name})`).all<Row>()).results.length > 0; } catch { return false; }
};
const jsonObject = (value: unknown) => { try { const parsed = JSON.parse(String(value || "{}")); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } };

export async function GET(request: Request) {
  try {
    if (request.method !== "GET") return privacyJson({ error: "method_not_allowed" }, 405);
    const environment = env as unknown as CenterEnvironment;
    const dependencies = privacyDependencies(environment);
    if (!environment.DB) throw Error("Database unavailable");
    const access = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin });
    if (!access.appUnlocked) return privacyJson({ error: "app_locked", message: "Desbloquea la aplicación antes de consultar aprobaciones." }, 423);
    if (!access.financeUnlocked) return privacyJson({ error: "finance_locked", message: "Desbloquea Finanzas para consultar propuestas e impactos." }, 423);
    const actor = authenticateMcpRequest(request, dependencies.ownerPolicy);
    const database = dependencies.database;
    const query = new URL(request.url).searchParams;
    const historyKind = query.get("history");
    const rawOffset = query.get("offset") || "0";
    if (historyKind && !["authorization", "operations", "schema"].includes(historyKind) ||
        !/^\d{1,8}$/.test(rawOffset) || (!historyKind && rawOffset !== "0")) {
      return privacyJson({ error: "invalid_pagination", message: "Paginación no válida." }, 400);
    }
    const offset = Number(rawOffset);
    const authOffset = historyKind === "authorization" ? offset : 0;
    const proposalOffset = historyKind === "operations" ? offset : 0;
    const schemaOffset = historyKind === "schema" ? offset : 0;
    const [authorizationReady, proposalsReady, schemaReady, auditReady] = await Promise.all([
      tableReady(database, "mcp_owner_authorizations"), tableReady(database, "mcp_proposals"), tableReady(database, "mcp_schema_installation"), tableReady(database, "mcp_plan_audit"),
    ]);
    const [authorizations, proposals, marker, schemaAudit] = await Promise.all([
      authorizationReady ? database.prepare("SELECT authorization_id,authorized_at,expires_at,revoked_at,risk_scope FROM mcp_owner_authorizations WHERE owner_id=? ORDER BY authorized_at DESC,authorization_id DESC LIMIT 50 OFFSET ?").bind(actor.userId, authOffset).all<Row>() : Promise.resolve({ results: [] as Row[] }),
      proposalsReady ? database.prepare("SELECT p.proposal_id,p.revision,p.state,p.digest,p.payload,p.created_at,p.expires_at,h.revision current_revision FROM mcp_proposals p LEFT JOIN mcp_proposal_heads h ON h.proposal_id=p.proposal_id WHERE p.owner_id=? ORDER BY CASE WHEN h.revision=p.revision AND p.state IN ('VALIDATED','PENDING_APPROVAL','APPROVED') THEN 0 ELSE 1 END,p.created_at DESC,p.revision DESC,p.proposal_id DESC LIMIT 100 OFFSET ?").bind(actor.userId, proposalOffset).all<Row>() : Promise.resolve({ results: [] as Row[] }),
      schemaReady ? database.prepare("SELECT manifest_version,manifest_digest,installed_at FROM mcp_schema_installation WHERE id=1").first<Row>() : Promise.resolve(null),
      auditReady ? database.prepare("SELECT revision,created_at,metrics FROM mcp_plan_audit WHERE owner_id=? AND proposal_id='system:mcp-schema' AND event='schema_installed' ORDER BY created_at DESC,revision DESC LIMIT 20 OFFSET ?").bind(actor.userId, schemaOffset).all<Row>() : Promise.resolve({ results: [] as Row[] }),
    ]);
    const now = Date.now();
    const authorizationHistory = authorizations.results.map((row) => {
      const expiresAt = Number(row.expires_at || 0), revokedAt = row.revoked_at == null ? null : Number(row.revoked_at);
      return { authorizationId: String(row.authorization_id), authorizedAt: Number(row.authorized_at || 0), expiresAt, revokedAt, scope: String(row.risk_scope || ""), status: revokedAt !== null ? "revoked" : expiresAt <= now ? "expired" : "active" };
    });
    const proposalHistory = proposals.results.map((row) => {
      const payload = jsonObject(row.payload), actions = Array.isArray(payload.actions) ? payload.actions as Array<Record<string, unknown>> : [], changes = Array.isArray(payload.changes) ? payload.changes as Array<Record<string, unknown>> : [];
      const current = Number(row.revision) === Number(row.current_revision);
      const storedState = String(row.state || "UNKNOWN");
      const actionableStates = ["VALIDATED", "PENDING_APPROVAL", "APPROVED"];
      const expired = current && actionableStates.includes(storedState) && Number(row.expires_at) <= now;
      return {
        proposalId: String(row.proposal_id), revision: Number(row.revision), state: expired ? "EXPIRED" : current || !actionableStates.includes(storedState) ? storedState : "INVALIDATED",
        current, digest: String(row.digest), createdAt: Number(row.created_at || 0), expiresAt: Number(row.expires_at || 0), risk: String(payload.risk || "unknown"),
        actionCount: actions.length, actionKinds: actions.map((item) => String(item.kind || "Operación")).slice(0, 20),
        affectedTables: [...new Set(changes.map((item) => String(item.table || "")).filter(Boolean))].slice(0, 20), changedRows: changes.length,
        financialImpactAvailable: !!payload.financialImpact,
        budgetEffectCount: Array.isArray((payload.financialImpact as Record<string, unknown> | undefined)?.budgetEffects) ? ((payload.financialImpact as Record<string, unknown>).budgetEffects as unknown[]).length : 0,
        financialWarningCount: Array.isArray((payload.financialImpact as Record<string, unknown> | undefined)?.warnings) ? ((payload.financialImpact as Record<string, unknown>).warnings as unknown[]).length : 0,
      };
    });
    const currentManifest = { version: MCP_SCHEMA_MANIFEST.version, digest: MCP_SCHEMA_MANIFEST.digest };
    const installed = marker ? { version: Number(marker.manifest_version), digest: String(marker.manifest_digest), installedAt: Number(marker.installed_at || 0), matchesCurrent: Number(marker.manifest_version) === currentManifest.version && String(marker.manifest_digest) === currentManifest.digest } : null;
    const schemaHistory = schemaAudit.results.map((row) => ({ version: Number(row.revision || 0), installedAt: Number(row.created_at || 0), metrics: jsonObject(row.metrics) }));
    return privacyJson({ ownerOnly: true, authorizationHistory, proposalHistory,
      historyNext: {
        authorization: authorizationHistory.length === 50 ? authOffset + 50 : null,
        operations: proposalHistory.length === 100 ? proposalOffset + 100 : null,
        schema: schemaHistory.length === 20 ? schemaOffset + 20 : null,
      },
      schema: { currentManifest, installed, history: schemaHistory, officialReviewUrl: "/admin/mcp-schema" } });
  } catch (error) {
    const privacy = privacyErrorResponse(error);
    if (privacy.status !== 503 || error instanceof Error && error.name === "McpAuthenticationError") return privacy;
    return privacyJson({ error: "approval_center_unavailable", message: error instanceof Error ? error.message : "No se pudo consultar el centro de aprobaciones." }, 503);
  }
}
