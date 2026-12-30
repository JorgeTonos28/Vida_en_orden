import { guardEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { stateFor } from "@/lib/home-server";
import { v2StateFor } from "@/lib/v2-server";
import { handleNotificationRequest } from "@/lib/notifications/http";
import type { NotificationDependencies } from "@/lib/notifications/http";
import { privacyAccess } from "@/lib/privacy/privacy-http";
import { resolveSiteAccess } from "@/lib/access/site-access";
import { HOUSEHOLD_SCOPE } from "@/lib/data-scopes";

export const runtime="nodejs";
export const dynamic="force-dynamic";
type Environment={DB?:D1Database;MCP_OWNER_USER_ID?:string;MCP_OWNER_EMAIL?:string;MCP_APPROVAL_ORIGIN?:string};
async function handle(request:Request){
  const runtimeEnv=guardEnvironment(env as unknown as Environment);
  const dependencies:NotificationDependencies={
    database:runtimeEnv.DB as D1Database,
    ownerPolicy:{ownerUserId:runtimeEnv.MCP_OWNER_USER_ID,ownerEmail:runtimeEnv.MCP_OWNER_EMAIL},
    origin:runtimeEnv.MCP_APPROVAL_ORIGIN||"",
    resolveAccess:request=>resolveSiteAccess(request,runtimeEnv.DB as D1Database,{ownerUserId:runtimeEnv.MCP_OWNER_USER_ID,ownerEmail:runtimeEnv.MCP_OWNER_EMAIL}),
    authorize:async(request,scopeId)=>{
      const access=await privacyAccess(request,runtimeEnv.DB as D1Database,{ownerPolicy:{ownerUserId:runtimeEnv.MCP_OWNER_USER_ID,ownerEmail:runtimeEnv.MCP_OWNER_EMAIL},origin:runtimeEnv.MCP_APPROVAL_ORIGIN||"",scopeId});
      return {appUnlocked:access.appUnlocked,financeUnlocked:access.financeUnlocked};
    },
    loadData:async (ownerId,homeScopeId=HOUSEHOLD_SCOPE)=>{const [home,v2]=await Promise.all([stateFor(homeScopeId,ownerId),v2StateFor(ownerId,{},homeScopeId)]);return {...home,...v2} as unknown as import("@/lib/app-types").AppData;},
  };
  return handleNotificationRequest(request,dependencies);
}
export async function GET(request:Request){return handle(request);}
export async function POST(request:Request){return handle(request);}
