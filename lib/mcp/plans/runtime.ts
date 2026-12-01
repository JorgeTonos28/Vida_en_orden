import { parseBoundedJson } from "./limits.ts";
import { z } from "zod";
import { ProposalEngine } from "./engine.ts";
import { actionRegistry } from "./catalog.ts";
import { webAuthnVerifier, type PinnedCredential } from "./approval.ts";
import { MCP_BUILD_RELEASE_ID } from "./build-release.ts";
import type { McpIdentity } from "../auth.ts";
import { PlanError } from "./types.ts";
import { authorizeQaExecution, QA_EXECUTION_RELEASE_ID, type QaBuildContext } from "./qa-execution-policy.ts";
import { authorizeProductionExecution } from "./production-execution-policy.ts";
import { authorizeTemporaryOwnerExecution, currentTemporaryAuthorization } from "./temporary-authorization.ts";
import { runtimeMetadata } from "./metadata.ts";
import { resolveEffectiveExecutionConfiguration, type EffectiveExecutionConfiguration, type ExecutionGateEnvironment } from "./execution-config.ts";

export type ProposalEnvironment = ExecutionGateEnvironment & {
  MCP_PROPOSALS_ENABLED?: string;
  MCP_EXTENDED_READS_ENABLED?: string;
  MCP_APPROVAL_ORIGIN?: string;
  MCP_APPROVAL_CREDENTIALS?: string;
  MCP_QA_EXECUTION_PERMIT?: string;
};
const pins=z.array(z.object({ownerId:z.string().min(1).max(200),id:z.string().regex(/^[A-Za-z0-9_-]+$/).max(2048),publicKey:z.string().regex(/^[A-Za-z0-9_-]+$/).max(8192)}).strict()).max(5).refine(values=>new Set(values.map(v=>v.ownerId+":"+v.id)).size===values.length);
export function approvalConfiguration(environment:ProposalEnvironment):{origin:string;credentials:PinnedCredential[]}{
 if(environment.MCP_PROPOSALS_ENABLED!=="true")throw new PlanError("proposals_disabled","Las propuestas están deshabilitadas.",503);
 const origin=environment.MCP_APPROVAL_ORIGIN||"";
 try{const url=new URL(origin);if(url.protocol!=="https:"||url.origin!==origin)throw Error("origin");}catch{throw new PlanError("approval_unavailable","Configura un origen HTTPS exacto de aprobación.",503);}
 let credentials:PinnedCredential[];try{credentials=pins.parse(parseBoundedJson(environment.MCP_APPROVAL_CREDENTIALS||"[]"));}catch{throw new PlanError("approval_unavailable","La configuración administrativa de credenciales no es válida.",503);}
 return {origin,credentials};
}
export function resolveProposalExecutionConfiguration(environment:ProposalEnvironment,context:QaBuildContext,credentialCount:number):EffectiveExecutionConfiguration{
 return resolveEffectiveExecutionConfiguration({environment,contextReleaseId:context.releaseId,buildReleaseId:MCP_BUILD_RELEASE_ID,qaReleaseId:QA_EXECUTION_RELEASE_ID,credentialCount});
}
export function runtimeProposalEngine(database:D1Database,actor:McpIdentity,environment:ProposalEnvironment,context?:QaBuildContext,executionConfiguration?:EffectiveExecutionConfiguration){
 const approval=approvalConfiguration(environment);
 const executionContext=context??{projectId:"",origin:approval.origin,releaseId:null};
 const execution=executionConfiguration??resolveProposalExecutionConfiguration(environment,executionContext,approval.credentials.length);
 const verifier=webAuthnVerifier(approval);
 return new ProposalEngine(database,{actor,registry:actionRegistry,verifier,executionEnabled:execution.enabled,executionAuthorizationMode:execution.mode,executionReleaseId:executionContext.releaseId,effectiveExecutionConfiguration:execution,
  readTemporaryAuthorization:()=>currentTemporaryAuthorization({database,actor,context:executionContext,expectedReleaseId:executionContext.releaseId,approvalOrigin:approval.origin,credentials:approval.credentials,registry:actionRegistry,now:Date.now()}),
  authorizeExecution:async(request)=>{
   if(execution.mode==="production"){
    if(!execution.productionReady||!request)throw new PlanError("writes_disabled","La ejecución productiva no está configurada para este release.",403);
    if(request.risk==="R3")return authorizeProductionExecution({database,actor,context:executionContext,expectedReleaseId:execution.releaseId,approvalOrigin:approval.origin,credentials:approval.credentials,registry:actionRegistry,proposal:request.proposal,now:Date.now()});
    return authorizeTemporaryOwnerExecution({database,actor,context:executionContext,expectedReleaseId:execution.releaseId,approvalOrigin:approval.origin,credentials:approval.credentials,registry:actionRegistry,risk:request.risk,proposal:request.proposal,now:Date.now()});
   }
   if(!execution.enabled)throw new PlanError("writes_disabled","La ejecución sintética no está armada para este contexto.",403);
   return authorizeQaExecution({serializedPermit:environment.MCP_QA_EXECUTION_PERMIT,context:executionContext,actor,installation:await runtimeMetadata(database),approvalOrigin:approval.origin,credentials:approval.credentials,registry:actionRegistry});
  }});
}
