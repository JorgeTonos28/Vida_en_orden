import { guardEnvironment } from "@/lib/maintenance/write-suspension";
import { finishDeniedRequest } from "@/lib/mcp/plans/limits";
import { env } from "cloudflare:workers";
import { handleApprovalRequest, approvalError } from "@/lib/mcp/plans/approval-http";
import { approvalConfiguration, resolveProposalExecutionConfiguration, runtimeProposalEngine, type ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { proposalExecutionRelease } from "@/lib/mcp/plans/execution-config";
import { MCP_BUILD_RELEASE_ID } from "@/lib/mcp/plans/build-release";
import { QA_EXECUTION_RELEASE_ID } from "@/lib/mcp/plans/qa-execution-policy";
import { runtimeInstallationId } from "@/lib/mcp/site-project-id";
import { privacyAccess, privacyErrorResponse, privacyJson } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";
export const runtime="nodejs";
type Environment=ProposalEnvironment & {DB?:D1Database;MCP_OWNER_USER_ID?:string;MCP_OWNER_EMAIL?:string;MCP_SITE_PROJECT_ID?:string};
async function handle(request:Request,{params}:{params:Promise<{proposalId:string}>}){
 try{
  const e=guardEnvironment(env as unknown as Environment);
  if(!e.DB)throw Error("Database unavailable");
  const dependencies=privacyDependencies(e);
  const privacy=await privacyAccess(request,dependencies.database,{ownerPolicy:dependencies.ownerPolicy,origin:dependencies.origin});
  if(!privacy.appUnlocked)return privacyJson({error:"app_locked",message:"Desbloquea la aplicación para continuar."},423);
  if(!privacy.financeUnlocked)return privacyJson({error:"finance_locked",message:"Desbloquea Finanzas para consultar propuestas."},423);
  const approval=approvalConfiguration(e);
  const context={projectId:runtimeInstallationId(e),origin:new URL(request.url).origin,releaseId:proposalExecutionRelease(e,MCP_BUILD_RELEASE_ID,QA_EXECUTION_RELEASE_ID)};
  const execution=resolveProposalExecutionConfiguration(e,context,approval.credentials.length);
  const {proposalId}=await params;
  return handleApprovalRequest(request,proposalId,{
   ownerPolicy:{ownerUserId:e.MCP_OWNER_USER_ID,ownerEmail:e.MCP_OWNER_EMAIL},
   ...approval,
   executionConfiguration:execution,
   createEngine:(actor)=>runtimeProposalEngine(e.DB!,actor,e,context,execution),
  });
 }catch(error){await finishDeniedRequest(request);const privacy=privacyErrorResponse(error);if(privacy.status!==503||error instanceof Error&&error.name==="McpAuthenticationError")return privacy;return approvalError(error);}
}
export {handle as GET,handle as POST};
