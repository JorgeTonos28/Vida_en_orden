import { parseBoundedJson } from "./limits.ts";
import { z } from "zod";
import { ProposalEngine } from "./engine.ts";
import { actionRegistry } from "./catalog.ts";
import { webAuthnVerifier, type PinnedCredential } from "./approval.ts";
import { MCP_BUSINESS_WRITES_ENABLED, MCP_PRODUCTION_EXECUTION_ENABLED, MCP_PRODUCTION_EXECUTION_RELEASE_ID } from "../future-contracts.ts";
import { MCP_BUILD_RELEASE_ID } from "./build-release.ts";
import type { McpIdentity } from "../auth.ts";
import { PlanError } from "./types.ts";
import { authorizeQaExecution, type QaBuildContext } from "./qa-execution-policy.ts";
import { authorizeProductionExecution } from "./production-execution-policy.ts";
import { authorizeTemporaryOwnerExecution } from "./temporary-authorization.ts";
import { runtimeMetadata } from "./metadata.ts";
export type ProposalEnvironment={
 MCP_PROPOSALS_ENABLED?:string;MCP_EXTENDED_READS_ENABLED?:string;MCP_APPROVAL_ORIGIN?:string;MCP_APPROVAL_CREDENTIALS?:string;MCP_QA_EXECUTION_PERMIT?:string;
 MCP_BUSINESS_WRITES_ENABLED?:string;MCP_PRODUCTION_EXECUTION_ENABLED?:string;MCP_PRODUCTION_EXECUTION_RELEASE_ID?:string;
};
export type ProductionExecutionConfiguration={
 businessWritesEnabled:boolean;productionExecutionEnabled:boolean;releaseId:string|null;buildReleaseId:string|null;releaseMatches:boolean;ready:boolean;
};
export function productionExecutionConfiguration(environment:ProposalEnvironment,buildReleaseId=MCP_BUILD_RELEASE_ID):ProductionExecutionConfiguration{
 const businessWritesEnabled=(environment.MCP_BUSINESS_WRITES_ENABLED??String(MCP_BUSINESS_WRITES_ENABLED))==="true";
 const productionExecutionEnabled=(environment.MCP_PRODUCTION_EXECUTION_ENABLED??String(MCP_PRODUCTION_EXECUTION_ENABLED))==="true";
 const configuredRelease=environment.MCP_PRODUCTION_EXECUTION_RELEASE_ID??MCP_PRODUCTION_EXECUTION_RELEASE_ID;
 const releaseId=typeof configuredRelease==="string"&&/^[a-f0-9]{40}$/.test(configuredRelease)?configuredRelease:null;
 const releaseMatches=releaseId!==null&&buildReleaseId!==null&&releaseId===buildReleaseId;
 return {businessWritesEnabled,productionExecutionEnabled,releaseId,buildReleaseId,releaseMatches,ready:businessWritesEnabled&&productionExecutionEnabled&&releaseMatches};
}
const pins=z.array(z.object({ownerId:z.string().min(1).max(200),id:z.string().regex(/^[A-Za-z0-9_-]+$/).max(2048),publicKey:z.string().regex(/^[A-Za-z0-9_-]+$/).max(8192)}).strict()).max(5).refine(values=>new Set(values.map(v=>v.ownerId+":"+v.id)).size===values.length);
export function approvalConfiguration(environment:ProposalEnvironment):{origin:string;credentials:PinnedCredential[]}{
 if(environment.MCP_PROPOSALS_ENABLED!=="true")throw new PlanError("proposals_disabled","Las propuestas están deshabilitadas.",503);
 const origin=environment.MCP_APPROVAL_ORIGIN||"";
 try{const url=new URL(origin);if(url.protocol!=="https:"||url.origin!==origin)throw Error("origin");}catch{throw new PlanError("approval_unavailable","Configura un origen HTTPS exacto de aprobación.",503);}
 let credentials:PinnedCredential[];try{credentials=pins.parse(parseBoundedJson(environment.MCP_APPROVAL_CREDENTIALS||"[]"));}catch{throw new PlanError("approval_unavailable","La configuración administrativa de credenciales no es válida.",503);}
 return {origin,credentials};
}
export function runtimeProposalEngine(database:D1Database,actor:McpIdentity,environment:ProposalEnvironment,context?:QaBuildContext){
 const config=approvalConfiguration(environment);
 const production=productionExecutionConfiguration(environment);
 const productionMode=production.productionExecutionEnabled;
 const productionReleaseReady=production.ready&&context?.releaseId===production.releaseId&&context?.releaseId===production.buildReleaseId;
 const qaReleaseReady=!productionMode&&!!context?.releaseId;
 const executionEnabled=productionMode
  ? productionReleaseReady&&config.credentials.length>0
  : production.businessWritesEnabled&&config.credentials.length>0&&qaReleaseReady;
 const verifier=webAuthnVerifier(config);
 return new ProposalEngine(database,{actor,registry:actionRegistry,verifier,executionEnabled,executionAuthorizationMode:productionMode?"production":"synthetic-qa",executionReleaseId:context?.releaseId??null,
  authorizeExecution:async(request)=>{
   if(productionMode){
    if(!request)throw new PlanError("writes_disabled","Se requiere una propuesta aprobada para autorizar ejecución productiva.",403);
    if(request.risk==="R3")return authorizeProductionExecution({database,actor,context,expectedReleaseId:production.releaseId,approvalOrigin:config.origin,credentials:config.credentials,registry:actionRegistry,proposal:request.proposal,now:Date.now()});
    return authorizeTemporaryOwnerExecution({database,actor,context,expectedReleaseId:production.releaseId,approvalOrigin:config.origin,credentials:config.credentials,registry:actionRegistry,risk:request.risk,proposal:request.proposal,now:Date.now()});
   }
   return authorizeQaExecution({serializedPermit:environment.MCP_QA_EXECUTION_PERMIT,context,actor,installation:await runtimeMetadata(database),approvalOrigin:config.origin,credentials:config.credentials,registry:actionRegistry});
  }});
}
