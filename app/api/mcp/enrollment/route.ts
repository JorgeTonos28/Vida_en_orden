import { guardEnvironment } from "@/lib/maintenance/write-suspension";
import { finishDeniedRequest } from "@/lib/mcp/plans/limits";
import { env } from "cloudflare:workers";
import { handleEnrollmentRequest } from "@/lib/mcp/plans/enrollment-http";
import { approvalError } from "@/lib/mcp/plans/approval-http";
import { approvalConfiguration, type ProposalEnvironment } from "@/lib/mcp/plans/runtime";
export const runtime="nodejs";
async function handle(request:Request){try{const e=guardEnvironment(env as unknown as ProposalEnvironment & {DB?:D1Database;MCP_OWNER_USER_ID?:string;MCP_OWNER_EMAIL?:string});if(!e.DB)throw Error("Database unavailable");const config=approvalConfiguration(e);return handleEnrollmentRequest(request,{database:e.DB,origin:config.origin,ownerPolicy:{ownerUserId:e.MCP_OWNER_USER_ID,ownerEmail:e.MCP_OWNER_EMAIL}});}catch(error){await finishDeniedRequest(request);return approvalError(error);}}
export {handle as GET,handle as POST};
