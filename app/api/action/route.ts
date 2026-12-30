import { action, ensureSeed, stateFor, userName } from "@/lib/home-server";
import { v2Action, v2StateFor } from "@/lib/v2-server";
import { assertRestorableLogicalBackupReferences } from "@/lib/backup/logical";
import { actionRequiresFinance } from "@/lib/privacy/action-policy";
import { privacyAccess, privacyErrorResponse, privacyJson, requirePrivacyCsrf } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";
import { withoutFinancialAccess } from "@/lib/privacy/projection";
import type { AppData } from "@/lib/app-types";
import { resolveSiteAccess, siteAccessErrorResponse } from "@/lib/access/site-access";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requirePrivacyCsrf(request);
    const dependencies = privacyDependencies();
    const member = await resolveSiteAccess(request, dependencies.database, dependencies.ownerPolicy);
    const access = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin, scopeId: member.tenantId });
    if (!access.appUnlocked) return privacyJson({ error: "app_locked", message: "Desbloquea la aplicación para continuar." }, 423);
    const user = member.tenantId;
    const body = await request.json() as Record<string, unknown>;
    if (actionRequiresFinance(body) && !access.financeUnlocked) return privacyJson({ error: "finance_locked", message: "Desbloquea Finanzas para continuar." }, 423);
    if (body.action === "finance.transaction.reclassify") return privacyJson({ error: "Esta reclasificación requiere una propuesta MCP autorizada." }, 403);
    let actionResult: unknown;
    await ensureSeed(member.homeScopeId);
    if (body.action === "backup.restore") {
      assertRestorableLogicalBackupReferences(body.data);
      await action(user, userName(request), { action: "validateBackup", data: body.data }, { financeUnlocked: access.financeUnlocked }, member.homeScopeId);
      await v2Action(user, { action: "backup.validateV2", data: body.data }, { seedPersonalDefaults: member.role === "owner" }, member.homeScopeId);
      await action(user, userName(request), { action: "importBackup", data: body.data }, { financeUnlocked: access.financeUnlocked }, member.homeScopeId);
      await v2Action(user, { action: "backup.restoreV2", data: body.data }, { seedPersonalDefaults: member.role === "owner" }, member.homeScopeId);
    } else if (String(body.action || "").includes(".")) {
      actionResult = await v2Action(user, body, { seedPersonalDefaults: member.role === "owner" }, member.homeScopeId);
    } else {
      actionResult = await action(user, userName(request), body, { financeUnlocked: access.financeUnlocked }, member.homeScopeId);
    }
    const [home, v2] = await Promise.all([stateFor(member.homeScopeId, member.tenantId), v2StateFor(user, {}, member.homeScopeId)]);
    const safeActionResult = !access.financeUnlocked && actionResult && typeof actionResult === "object" && "warning" in actionResult
      ? { warning: "El cambio se guardó parcialmente para conservar la integridad de los registros vinculados." }
      : actionResult;
    const state = { ...home, ...v2, actionResult: safeActionResult };
    return privacyJson(access.financeUnlocked ? state : withoutFinancialAccess(state as unknown as AppData));
  } catch (error) {
    if (error instanceof Response) return error;
    const accessError = siteAccessErrorResponse(error);
    if (accessError) return accessError;
    const privacy = privacyErrorResponse(error);
    if (privacy.status !== 503 || error instanceof Error && error.name === "McpAuthenticationError") return privacy;
    return privacyJson({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}
