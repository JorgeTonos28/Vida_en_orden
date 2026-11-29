import assert from "node:assert/strict";
import test from "node:test";
import { authorizeProductionExecution } from "../lib/mcp/plans/production-execution-policy.ts";
import { MCP_BUSINESS_WRITES_ENABLED, MCP_PRODUCTION_EXECUTION_ENABLED, MCP_PRODUCTION_EXECUTION_RELEASE_ID } from "../lib/mcp/future-contracts.ts";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { webAuthnVerifier } from "../lib/mcp/plans/approval.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { testDatabase } from "./helpers/d1.ts";
import { credential } from "./helpers/webauthn.ts";
import { runtimeMetadata } from "../lib/mcp/plans/metadata.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";

const actor={userId:"synthetic-production-owner",email:"owner@example.test",fullName:null};
const origin="https://approval.example.test";
const releaseId="c".repeat(40);
const context={projectId:"synthetic-production-project",origin,releaseId};
const denied={code:"writes_disabled"};

async function fixture(){
 const db=testDatabase(),key=credential(actor.userId),verifier=webAuthnVerifier({origin,credentials:[key.pin]});
 const engine=new ProposalEngine(db.database,{actor,registry:actionRegistry,verifier,executionEnabled:false,executionAuthorizationMode:"production",executionReleaseId:releaseId});
 db.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("synthetic-production-delete",HOUSEHOLD_SCOPE,"Synthetic production authorization","2026-11-29","2026-11-29");
 const plan=await engine.prepare([{actionId:"t",kind:"task.delete",input:{id:"synthetic-production-delete"}}]);
 const request=await engine.requestApproval(plan.proposalId);
 const proof=key.assertion(request.challenge,origin);
 await engine.approve(plan.proposalId,request.challenge,proof);
 const proposal=await engine.get(plan.proposalId,plan.revision);
 const installation=await runtimeMetadata(db.database);
 const approval=db.sqlite.prepare("SELECT approved_at FROM mcp_approvals WHERE proposal_id=? AND revision=?").get(plan.proposalId,plan.revision) as {approved_at:number};
 const input={database:db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[key.pin],registry:actionRegistry,proposal,now:Date.now()};
 return {db,key,engine,plan,proposal,installation,input,proof,approvedAt:approval.approved_at};
}

test("production authorization rechecks the owner's exact approved WebAuthn proposal",async()=>{
 const f=await fixture();
 try{
  const result=await authorizeProductionExecution(f.input);
  assert.equal(result.policy,"production");
  assert.equal(result.releaseId,releaseId);
  assert.equal(result.expiresAt,Math.min(f.proposal.payload.expiresAt,f.approvedAt+60_000));
  assert.match(result.permitDigest,/^[a-f0-9]{64}$/);
 }finally{f.db.close();}
});

test("production authorization expires 60 seconds after the human approval, without renewing on checks",async()=>{
 const f=await fixture();
 try{
  const beforeExpiry=await authorizeProductionExecution({...f.input,now:f.approvedAt+59_000});
  assert.equal(beforeExpiry.expiresAt,f.approvedAt+60_000);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,now:f.approvedAt+61_000}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,now:f.approvedAt-1}),denied);
 }finally{f.db.close();}
});

test("production authorization rejects a copied release, origin, owner, installation or changed proposal",async()=>{
 const f=await fixture();
 try{
  await assert.rejects(()=>authorizeProductionExecution({...f.input,expectedReleaseId:"d".repeat(40)}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,context:{...context,releaseId:"d".repeat(40)}}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,context:{...context,origin:"https://other.example.test"}}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,approvalOrigin:"https://other.example.test"}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,actor:{...actor,userId:"another-owner"}}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,proposal:{...f.proposal,state:"VALIDATED"}}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,proposal:{...f.proposal,digest:"d".repeat(64)}}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,expectedReleaseId:"e".repeat(40)}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,registry:new Map()}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,credentials:[]}),denied);
  await assert.rejects(()=>authorizeProductionExecution({...f.input,now:Date.now()+10*60_000}),denied);
 }finally{f.db.close();}
});

test("production authorization rejects invalid signature evidence and the shared build remains closed",async()=>{
 const f=await fixture();
 try{
  const evidence=f.db.sqlite.prepare("SELECT evidence FROM mcp_approval_evidence WHERE proposal_id=? AND revision=?").get(f.plan.proposalId,1) as {evidence:string};
  const archived=JSON.parse(evidence.evidence);archived.proof.response.signature="AA";
  f.db.sqlite.prepare("UPDATE mcp_approval_evidence SET evidence=? WHERE proposal_id=? AND revision=?").run(JSON.stringify(archived),f.plan.proposalId,1);
  await assert.rejects(()=>authorizeProductionExecution(f.input),denied);
  assert.equal(MCP_BUSINESS_WRITES_ENABLED,false);
  assert.equal(MCP_PRODUCTION_EXECUTION_ENABLED,false);
  assert.equal(MCP_PRODUCTION_EXECUTION_RELEASE_ID,null);
  await assert.rejects(()=>f.engine.commit(f.plan.proposalId,1,f.plan.digest,"synthetic-production-closed"),denied);
  assert.equal(f.db.sqlite.prepare("SELECT count(*) n FROM home_tasks WHERE id='synthetic-production-delete'").get()?.n,1);
 }finally{f.db.close();}
});
