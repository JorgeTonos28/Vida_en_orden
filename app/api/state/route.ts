import { ensureSeed, stateFor } from "@/lib/home-server";
import { v2StateFor } from "@/lib/v2-server";
import { privacyAccess, privacyErrorResponse, privacyJson } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";
import { withoutFinancialAccess } from "@/lib/privacy/projection";
import type { AppData } from "@/lib/app-types";
import { resolveSiteAccess, siteAccessErrorResponse } from "@/lib/access/site-access";
export const runtime = "edge";
export async function GET(request: Request) {
  try {
    const dependencies = privacyDependencies();
    const member = await resolveSiteAccess(request, dependencies.database, dependencies.ownerPolicy);
    const privacy = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin, scopeId: member.tenantId });
    if (!privacy.appUnlocked) return privacyJson({ error: "app_locked", message: "Desbloquea la aplicación para continuar." }, 423);
    await ensureSeed(member.homeScopeId);
    const useDefaultFinanceSpace = new URL(request.url).searchParams.get("app_open") === "1";
    const [home, v2] = await Promise.all([stateFor(member.homeScopeId, member.tenantId), v2StateFor(member.tenantId, { useDefaultFinanceSpace }, member.homeScopeId)]);
    const state = { ...home, ...v2 };
    return privacyJson(privacy.financeUnlocked ? state : withoutFinancialAccess(state as unknown as AppData));
  } catch (error) {
    if (error instanceof Response) return error;
    const accessError = siteAccessErrorResponse(error);
    if (accessError) return accessError;
    if (error instanceof Error && error.name === "McpAuthenticationError") return privacyErrorResponse(error);
    return privacyJson({ error: error instanceof Error ? error.message : "Error" }, 500);
  }
}
