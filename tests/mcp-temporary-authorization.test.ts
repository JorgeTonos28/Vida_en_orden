import { seedFinanceSpace } from "./helpers/finance-space.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { webAuthnVerifier } from "../lib/mcp/plans/approval.ts";
import { createTemporaryAuthorizationChallenge, grantTemporaryAuthorization, currentTemporaryAuthorization, authorizeTemporaryOwnerExecution, revokeTemporaryAuthorization, TEMPORARY_AUTHORIZATION_MS } from "../lib/mcp/plans/temporary-authorization.ts";
import { testDatabase } from "./helpers/d1.ts";
import { credential } from "./helpers/webauthn.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { digest } from "../lib/mcp/plans/canonical.ts";
import { handleTemporaryAuthorizationRequest } from "../lib/mcp/plans/temporary-authorization-http.ts";
import { authorizeProductionExecution } from "../lib/mcp/plans/production-execution-policy.ts";

const actor={userId:"synthetic-temporary-owner",email:"owner@example.test",fullName:"Synthetic owner"};
const origin="https://approval.example.test",releaseId="c".repeat(40),context={projectId:"synthetic-project",origin,releaseId};

function fixture(){
 const db=testDatabase(),key=credential(actor.userId),verifier=webAuthnVerifier({origin,credentials:[key.pin]});let clock=Date.now();
 const engine=new ProposalEngine(db.database,{actor,registry:actionRegistry,verifier,executionEnabled:true,executionAuthorizationMode:"production",executionReleaseId:releaseId,now:()=>new Date(clock),authorizeExecution:async(request)=>{
  if(!request)throw Error("proposal required");
  return authorizeTemporaryOwnerExecution({database:db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[key.pin],registry:actionRegistry,risk:request.risk,proposal:request.proposal,now:clock});
 }});
 async function grant(){
  const issuedAt=clock,challenge=await createTemporaryAuthorizationChallenge({database:db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[key.pin],registry:actionRegistry,now:clock});
  const authorization=await grantTemporaryAuthorization({database:db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[key.pin],registry:actionRegistry,challenge:challenge.challenge,proof:key.assertion(challenge.challenge),now:clock});
  assert.equal(authorization.authorizedAt,issuedAt);return authorization;
 }
 return {db,key,engine,grant,setClock:(value:number)=>{clock=value;},getClock:()=>clock};
}

test("owner WebAuthn grant has an absolute five-day expiry, checks the original proof, and is revoked",async()=>{
 const f=fixture();try{
  const plan=await f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Synthetic temporary authorization task"}}]);
  const authorization=await f.grant();assert.equal(authorization.expiresAt,authorization.authorizedAt+TEMPORARY_AUTHORIZATION_MS);
  const stored=f.db.sqlite.prepare("SELECT authorized_at,expires_at,revoked_at,risk_scope FROM mcp_owner_authorizations WHERE authorization_id=?").get(authorization.authorizationId) as {authorized_at:number;expires_at:number;revoked_at:number|null;risk_scope:string};
  assert.equal(stored.expires_at-stored.authorized_at,TEMPORARY_AUTHORIZATION_MS);assert.equal(stored.risk_scope,"R1,R2");assert.equal(stored.revoked_at,null);
  const proposal=await f.engine.get(plan.proposalId,plan.revision);
  const beforeExpiry=await authorizeTemporaryOwnerExecution({database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,risk:"R1",proposal,now:stored.expires_at-1});
  assert.equal(beforeExpiry.expiresAt,stored.expires_at);assert.equal(beforeExpiry.authorizationId,authorization.authorizationId);
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,risk:"R1",proposal,now:stored.expires_at}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,risk:"R1",proposal,now:stored.authorized_at-1}),{code:"writes_disabled"});
  await revokeTemporaryAuthorization({database:f.db.database,actor,authorizationId:authorization.authorizationId,now:stored.authorized_at+1000});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,risk:"R1",proposal,now:stored.authorized_at+1001}),{code:"writes_disabled"});
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='temporary_authorization_revoked'").get()?.n,1);
 }finally{f.db.close();}
});

test("one temporary authorization executes low-risk and ordinary financial proposals without per-proposal WebAuthn",async()=>{
 const f=fixture();try{
  const date="2026-11-29";
  f.db.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-cash",actor.userId,"Synthetic cash","cash","DOP",1_000_000,date,0,date,date,"");
  seedFinanceSpace(f.db.sqlite,actor.userId,["synthetic-cash"]);
  const finance=await f.engine.prepare([{actionId:"expense",kind:"finance.transaction.create",input:{type:"expense",accountId:"synthetic-cash",amountMinor:85_000,occurredOn:date,description:"Synthetic ordinary expense"}}]);
  assert.equal(finance.payload.risk,"R2",JSON.stringify({impact:finance.payload.financialImpact,changes:finance.payload.changes}));
  assert.deepEqual(finance.payload.inputReview?.confirmedReferences,[{actionId:"expense",field:"accountId",id:"synthetic-cash"}]);
  const authorization=await f.grant();
  const receipt=await f.engine.commit(finance.proposalId,finance.revision,finance.digest,"temporary-finance");
  assert.equal(receipt.state,"COMMITTED");assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n,1);
  assert.deepEqual(await f.engine.commit(finance.proposalId,finance.revision,finance.digest,"temporary-finance"),receipt);
  const financeVerification=await f.engine.verifyExecution(finance.proposalId,finance.revision);
  assert.equal(financeVerification.approvalEvidence?.mechanism,"temporary_owner_webauthn");
  assert.equal(financeVerification.approvalEvidence?.verificationStatus,"verified");
  assert.equal(financeVerification.approvalEvidence?.authorizationGrantVerified,true);
  assert.equal(financeVerification.approvalEvidence?.signatureVerifiedAgainstRecordedKey,null);
  assert.equal(financeVerification.approvalEvidence?.authorizationId,authorization.authorizationId);
  assert.equal(financeVerification.approvalEvidence?.releaseBound,true);assert.equal(financeVerification.approvalEvidence?.catalogBound,true);
  const authAudit=JSON.parse(String(f.db.sqlite.prepare("SELECT metrics FROM mcp_plan_audit WHERE proposal_id=? AND revision=? AND event='temporary_authorization_used'").get(finance.proposalId,finance.revision)?.metrics));
  assert.equal(authAudit.origin,origin);assert.equal(authAudit.catalogDigest,finance.payload.executionCatalogDigest);assert.equal(authAudit.installationId,finance.payload.installationId);assert.deepEqual(authAudit.riskScope,["R1","R2"]);
  assert.equal(Object.keys(authAudit).some((key)=>/challenge|credential|proof|publicKey/i.test(key)),false);
  const task=await f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Synthetic low-risk task"}}]);assert.equal(task.payload.risk,"R1");
  await f.engine.commit(task.proposalId,task.revision,task.digest,"temporary-task");
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE title='Synthetic low-risk task'").get()?.n,1);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='temporary_authorization_used'").get()?.n,2);
  const revokedAt=f.getClock()+1000;await revokeTemporaryAuthorization({database:f.db.database,actor,authorizationId:authorization.authorizationId,now:revokedAt});
  f.setClock(authorization.expiresAt+1000);
  const historical=await f.engine.verifyExecution(finance.proposalId,finance.revision);
  assert.equal(historical.approvalEvidence?.verificationStatus,"verified");assert.equal(historical.approvalEvidence?.authorizedAt,authorization.authorizedAt);
  const nextReleaseEngine=new ProposalEngine(f.db.database,{actor,registry:actionRegistry,verifier:webAuthnVerifier({origin,credentials:[f.key.pin]}),executionEnabled:true,executionAuthorizationMode:"production",executionReleaseId:"d".repeat(40),now:()=>new Date(f.getClock())});
  const afterReleaseChange=await nextReleaseEngine.verifyExecution(finance.proposalId,finance.revision);
  assert.equal(afterReleaseChange.approvalEvidence?.verificationStatus,"verified");
  assert.equal(afterReleaseChange.approvalEvidence?.releaseBound,true);
 }finally{f.db.close();}
});

test("R3 receipt verifies the proposal-specific WebAuthn proof and does not substitute a temporary grant",async()=>{
 const f=fixture();try{
  const date="2026-11-29";
  f.db.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("synthetic-r3-receipt",HOUSEHOLD_SCOPE,"Synthetic R3 receipt",date,date);
  const engine=new ProposalEngine(f.db.database,{actor,registry:actionRegistry,verifier:webAuthnVerifier({origin,credentials:[f.key.pin]}),executionEnabled:true,executionAuthorizationMode:"production",executionReleaseId:releaseId,now:()=>new Date(f.getClock()),authorizeExecution:async(request)=>{
   if(!request)throw Error("proposal required");
   return authorizeProductionExecution({database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,proposal:request.proposal,now:f.getClock()});
  }});
  const plan=await engine.prepare([{actionId:"delete",kind:"task.delete",input:{id:"synthetic-r3-receipt"}}]);assert.equal(plan.payload.risk,"R3");
  const challenge=await engine.requestApproval(plan.proposalId);await engine.approve(plan.proposalId,challenge.challenge,f.key.assertion(challenge.challenge));
  const receipt=await engine.commit(plan.proposalId,plan.revision,plan.digest,"synthetic-r3-receipt");assert.equal(receipt.state,"COMMITTED");
  const verification=await engine.verifyExecution(plan.proposalId,plan.revision);
  assert.equal(verification.approvalEvidence?.mechanism,"proposal_webauthn");assert.equal(verification.approvalEvidence?.verificationStatus,"verified");
  assert.equal(verification.approvalEvidence?.signatureVerifiedAgainstRecordedKey,true);
  assert.equal(verification.approvalEvidence?.authorizationGrantVerified,undefined);
  const evidence=f.db.sqlite.prepare("SELECT evidence FROM mcp_approval_evidence WHERE proposal_id=? AND revision=?").get(plan.proposalId,plan.revision) as {evidence:string};
  const tampered=JSON.parse(evidence.evidence);tampered.proof.response.signature="AA";
  f.db.sqlite.prepare("UPDATE mcp_approval_evidence SET evidence=? WHERE proposal_id=? AND revision=?").run(JSON.stringify(tampered),plan.proposalId,plan.revision);
  const afterTamper=await engine.verifyExecution(plan.proposalId,plan.revision);
  assert.equal(afterTamper.approvalEvidence?.verificationStatus,"invalid_or_unavailable");assert.equal(afterTamper.approvalEvidence?.signatureVerifiedAgainstRecordedKey,false);
 }finally{f.db.close();}
});

test("R3 deletion cannot use a temporary grant without proposal-specific WebAuthn",async()=>{
 const f=fixture();try{
  const date="2026-11-29";
  f.db.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("synthetic-delete-target",HOUSEHOLD_SCOPE,"Synthetic delete target",date,date);
  const plan=await f.engine.prepare([{actionId:"delete",kind:"task.delete",input:{id:"synthetic-delete-target"}}]);assert.equal(plan.payload.risk,"R3");
  await f.grant();
  await assert.rejects(()=>f.engine.commit(plan.proposalId,plan.revision,plan.digest,"no-r3-approval"),{code:"approval_required"});
  const request=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,request.challenge,f.key.assertion(request.challenge));
  await assert.rejects(()=>f.engine.commit(plan.proposalId,plan.revision,plan.digest,"r3-wrong-policy"),{code:"writes_disabled"});
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE id='synthetic-delete-target'").get()?.n,1);
 }finally{f.db.close();}
});

test("temporary authorization rejects changed owner, installation, release, origin, catalog and R3 scope",async()=>{
 const f=fixture();try{
  const plan=await f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Synthetic bound proposal"}}]);await f.grant();const proposal=await f.engine.get(plan.proposalId,plan.revision);
  const args={database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,risk:"R1" as const,proposal,now:f.getClock()};
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,actor:{...actor,userId:"other-owner"}}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,context:{...context,origin:"https://other.example.test"}}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,expectedReleaseId:"d".repeat(40)}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,approvalOrigin:"https://other.example.test"}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,registry:new Map()}),{code:"writes_disabled"});
  await assert.rejects(()=>authorizeTemporaryOwnerExecution({...args,risk:"R3"}),{code:"writes_disabled"});
  f.db.sqlite.prepare("UPDATE mcp_installation SET installation_id=? WHERE id=1").run("synthetic-replaced-installation");
  await assert.rejects(()=>authorizeTemporaryOwnerExecution(args),{code:"writes_disabled"});
 }finally{f.db.close();}
});

test("authorization status verifies owner, installation, origin, release, catalog, scope, proof, and absolute expiry",async()=>{
 const f=fixture();try{
  await f.engine.prepare([{actionId:"initialize",kind:"task.create",input:{title:"Synthetic authorization status"}}]);
  const authorization=await f.grant();
  const query={database:f.db.database,actor,context,expectedReleaseId:releaseId,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,now:f.getClock()};
  const current=await currentTemporaryAuthorization(query);assert.equal(current?.authorization_id,authorization.authorizationId);
  assert.equal(await currentTemporaryAuthorization({...query,now:authorization.expiresAt}),null);
  const nextRelease="d".repeat(40),nextContext={...context,releaseId:nextRelease};
  assert.equal(await currentTemporaryAuthorization({...query,context:nextContext,expectedReleaseId:nextRelease}),null);
  assert.equal(await currentTemporaryAuthorization({...query,actor:{...actor,userId:"another-owner"}}),null);
  assert.equal(await currentTemporaryAuthorization({...query,approvalOrigin:"https://other.example.test"}),null);
  assert.equal(await currentTemporaryAuthorization({...query,registry:new Map()}),null);
  f.db.sqlite.prepare("UPDATE mcp_owner_authorizations SET evidence=? WHERE authorization_id=?").run(JSON.stringify({channel:"webauthn",origin,publicKey:f.key.pin.publicKey,proof:{tampered:true}}),authorization.authorizationId);
  assert.equal(await currentTemporaryAuthorization(query),null);
 }finally{f.db.close();}
});

test("a valid old-release row is not reported as active or as R1/R2 execution availability for a new build",async()=>{
 const f=fixture();try{
  await f.engine.prepare([{actionId:"initialize",kind:"task.create",input:{title:"Synthetic stale release"}}]);await f.grant();
  const nextRelease="d".repeat(40),nextContext={...context,releaseId:nextRelease};
  const ready={mode:"production" as const,enabled:true,productionConfigured:true,businessWritesEnabled:true,productionExecutionEnabled:true,releaseId:nextRelease,buildReleaseId:nextRelease,releaseMatches:true,productionReady:true};
  const nextEngine=new ProposalEngine(f.db.database,{actor,registry:actionRegistry,verifier:webAuthnVerifier({origin,credentials:[f.key.pin]}),executionEnabled:true,executionAuthorizationMode:"production",executionReleaseId:nextRelease,effectiveExecutionConfiguration:ready,readTemporaryAuthorization:()=>currentTemporaryAuthorization({database:f.db.database,actor,context:nextContext,expectedReleaseId:nextRelease,approvalOrigin:origin,credentials:[f.key.pin],registry:actionRegistry,now:f.getClock()})});
  assert.equal(await nextEngine.businessWritesEnabled(),false);
  const health=await nextEngine.health();assert.equal(health.productionExecutionReady,true);assert.equal(health.temporaryAuthorization.active,false);assert.equal(health.renewalRequired,true);assert.equal(health.businessWritesEnabled,false);
 }finally{f.db.close();}
});

test("authorization endpoint separates global gates from a current-release grant",async()=>{
 const f=fixture();try{
  await f.engine.prepare([{actionId:"initialize",kind:"task.create",input:{title:"Synthetic endpoint status"}}]);await f.grant();
  const nextRelease="d".repeat(40),nextContext={...context,releaseId:nextRelease};
  const executionConfiguration={mode:"production" as const,enabled:true,productionConfigured:true,businessWritesEnabled:true,productionExecutionEnabled:true,releaseId:nextRelease,buildReleaseId:nextRelease,releaseMatches:true,productionReady:true};
  const dependencies={database:f.db.database,ownerPolicy:{ownerUserId:actor.userId},context:nextContext,origin,credentials:[f.key.pin],registry:actionRegistry,releaseId:nextRelease,enabled:true,executionConfiguration,now:f.getClock};
  const response=await handleTemporaryAuthorizationRequest(new Request(`${origin}/api/mcp/authorization`,{headers:{"oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email}}),dependencies);
  assert.equal(response.status,200);const body=await response.json() as {productionExecutionReady:boolean;temporaryAuthorizationActive:boolean;renewalRequired:boolean;businessWritesEnabled:boolean;authorization:null};
  assert.equal(body.productionExecutionReady,true);assert.equal(body.temporaryAuthorizationActive,false);assert.equal(body.renewalRequired,true);assert.equal(body.businessWritesEnabled,false);assert.equal(body.authorization,null);
  const blockedResponse=await handleTemporaryAuthorizationRequest(new Request(`${origin}/api/mcp/authorization`,{headers:{"oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email}}),{...dependencies,enabled:false,executionConfiguration:{...executionConfiguration,productionReady:false,businessWritesEnabled:false,productionExecutionEnabled:false,releaseMatches:false}});
  assert.equal(blockedResponse.status,200);const blocked=await blockedResponse.json() as {productionExecutionReady:boolean;authorizationCanBeRenewed:boolean;renewalRequired:boolean;businessWritesEnabled:boolean};
  assert.equal(blocked.productionExecutionReady,false);assert.equal(blocked.authorizationCanBeRenewed,false);assert.equal(blocked.renewalRequired,false);assert.equal(blocked.businessWritesEnabled,false);
 }finally{f.db.close();}
});

test("mandatory ambiguous account information blocks proposal preparation and inference is bound to its value",async()=>{
 const f=fixture();try{
  await assert.rejects(()=>f.engine.prepare([{actionId:"expense",kind:"finance.transaction.create",input:{type:"expense",amountMinor:85_000,occurredOn:"2026-11-29",description:"Synthetic expense"}}]),{code:"missing_required_fields"});
  await assert.rejects(()=>f.engine.prepare([{actionId:"caller-risk",kind:"task.create",risk:"R3",input:{title:"Synthetic caller risk"}}]),{code:"invalid_input"});
  const good=await f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Synthetic inferred task"},inferences:[{field:"title",value:"Synthetic inferred task",basis:"Confirmed from user's wording"}]}]);
  assert.deepEqual(good.payload.inputReview?.inferences,[{actionId:"task",field:"title",value:"Synthetic inferred task",basis:"Confirmed from user's wording"}]);
  await assert.rejects(()=>f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Different title"},inferences:[{field:"title",value:"Original title",basis:"History"}]}]),{code:"invalid_inference"});
 }finally{f.db.close();}
});

test("a self-consistent proposal cannot lower its server-derived risk",async()=>{
 const f=fixture();try{
  const plan=await f.engine.prepare([{actionId:"task",kind:"task.create",input:{title:"Synthetic risk recheck"}}]);
  const payload={...plan.payload,risk:"R2" as const};const fingerprint=await digest({domain:"vida-en-orden/proposal/v1",payload});
  f.db.sqlite.prepare("UPDATE mcp_proposals SET payload=?,digest=? WHERE proposal_id=? AND revision=?").run(JSON.stringify(payload),fingerprint,plan.proposalId,plan.revision);
  await assert.rejects(()=>f.engine.commit(plan.proposalId,plan.revision,fingerprint,"changed-risk"),{code:"risk_classification_changed"});
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE title='Synthetic risk recheck'").get()?.n,0);
 }finally{f.db.close();}
});

test("temporary grant page rejects missing and non-owner identity and rejects cross-site POST",async()=>{
 const f=fixture();try{
  await f.engine.prepare([{actionId:"initialize",kind:"task.create",input:{title:"Synthetic auth page initialization"}}]);
  const dependencies={database:f.db.database,ownerPolicy:{ownerUserId:actor.userId},context,origin,credentials:[f.key.pin],registry:actionRegistry,releaseId,enabled:false};
  const url=`${origin}/api/mcp/authorization`;
  assert.equal((await handleTemporaryAuthorizationRequest(new Request(url),dependencies)).status,401);
  const other={"oai-authenticated-user-id":"other","oai-authenticated-user-email":"other@example.test"};
  assert.equal((await handleTemporaryAuthorizationRequest(new Request(url,{headers:other}),dependencies)).status,403);
  const headers={"oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email};
  const boot=await handleTemporaryAuthorizationRequest(new Request(url,{headers}),dependencies);assert.equal(boot.status,200);
  const data=await boot.json() as {csrfToken:string};const cookie=boot.headers.get("set-cookie")!.split(";")[0];
  const denied=await handleTemporaryAuthorizationRequest(new Request(url,{method:"POST",headers:{...headers,"content-type":"application/json",origin:"https://attacker.example.test",cookie,"x-veo-csrf":data.csrfToken},body:JSON.stringify({action:"challenge"})}),dependencies);
  assert.equal(denied.status,403);
 }finally{f.db.close();}
});
