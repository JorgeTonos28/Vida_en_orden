import { ensureSeed, stateFor } from "@/lib/home-server";
import { v2StateFor } from "@/lib/v2-server";
import { logicalBackupCoverage } from "@/lib/backup/logical";
import { privacyAccess, privacyErrorResponse, privacyJson } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";
import { resolveSiteAccess, siteAccessErrorResponse } from "@/lib/access/site-access";

export const runtime = "edge";

export async function GET(request: Request) {
  try {
    const dependencies = privacyDependencies();
    const member = await resolveSiteAccess(request, dependencies.database, dependencies.ownerPolicy);
    const access = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin, scopeId: member.tenantId });
    if (!access.appUnlocked) return privacyJson({ error: "app_locked", message: "Desbloquea la aplicación para continuar." }, 423);
    if (!access.financeUnlocked) return privacyJson({ error: "finance_locked", message: "Desbloquea Finanzas para exportar un respaldo." }, 423);
    const owner = member.tenantId;
    await ensureSeed(member.homeScopeId);
    const [home, v2] = await Promise.all([stateFor(member.homeScopeId, member.tenantId), v2StateFor(owner, { includeAllAuditsForBackup: true, includeAllFinanceSpacesForBackup: true }, member.homeScopeId)]);
    const state = { ...home, ...v2 };
    return privacyJson({ version: 2, exportedAt: new Date().toISOString(), coverage: logicalBackupCoverage(state), ...state });
  } catch (error) {
    if (error instanceof Response) return error;
    const accessError = siteAccessErrorResponse(error);
    if (accessError) return accessError;
    const privacy = privacyErrorResponse(error);
    if (privacy.status !== 503 || error instanceof Error && error.name === "McpAuthenticationError") return privacy;
    return privacyJson({ error: error instanceof Error ? error.message : "No se pudo exportar el respaldo lógico." }, 500);
  }
}
