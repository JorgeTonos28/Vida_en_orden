import assert from "node:assert/strict";
import test from "node:test";
import { testDatabase } from "./helpers/d1.ts";
import { syntheticQaAuthorizer } from "./helpers/qa-authorization.ts";
import { credential } from "./helpers/webauthn.ts";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { webAuthnVerifier } from "../lib/mcp/plans/approval.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { handleMcpRequest } from "../lib/mcp/server.ts";
import { MCP_PROTOCOL_VERSION } from "../lib/mcp/protocol.ts";
import { PlanError } from "../lib/mcp/plans/types.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { DomainValidationError } from "../lib/domain/errors.ts";
import { v2Action } from "../lib/domain/v2-service.ts";

const actor={userId:"synthetic-issue52-owner",email:"owner@example.test",fullName:null};
const origin="https://approval.example.test",stamp="2026-12-04T12:00:00.000Z",month="2026-11";
const key=credential(actor.userId);
function fixture(){
 const f=testDatabase(),engine=new ProposalEngine(f.database,{actor,registry:actionRegistry,verifier:webAuthnVerifier({origin,credentials:[key.pin]}),executionEnabled:true,authorizeExecution:syntheticQaAuthorizer(f.database,actor,actionRegistry),now:()=>new Date()});
 const reads=createMcpReadService(f.database,actor,()=>new Date());
 const category=(id:string,name:string,kind="expense")=>f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(id,actor.userId,name,kind,stamp,stamp);
 const concept=(id:string,name:string,active=1)=>f.sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(id,actor.userId,name,name.toLowerCase(),active,stamp,stamp);
 const relation=(id:string,conceptId:string,categoryId:string,active=1)=>f.sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(id,actor.userId,conceptId,categoryId,active,stamp,stamp);
 const transaction=(id:string,{categoryId="category-a",conceptId="concept-a",detail="Detalle original",status="confirmed",type="expense",occurredOn="2026-11-12",obligationOccurrenceId=null,goalId=null,taskId=null}:{categoryId?:string|null;conceptId?:string|null;detail?:string;status?:string;type?:string;occurredOn?:string;obligationOccurrenceId?:string|null;goalId?:string|null;taskId?:string|null}={})=>f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,task_id,description,created_at,updated_at,obligation_occurrence_id,reservation_consumed_minor,reservation_month,goal_id,goal_reservation_consumed_minor,fee_minor,fee_category_id,recharge_tax_minor,concept_id,detail,concept_review_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,actor.userId,type,"account",550000,occurredOn,status,categoryId,taskId,"Synthetic merchant",stamp,stamp,obligationOccurrenceId,obligationOccurrenceId?12500:0,obligationOccurrenceId?month:"",goalId,goalId?22000:0,750,categoryId,1100,conceptId,detail,conceptId?"reviewed":"pending");
 category("category-a","Synthetic category A");category("category-b","Synthetic category B");category("category-income","Synthetic income","income");category("category-goal","Metas");
 concept("concept-a","Synthetic concept A");concept("concept-b","Synthetic concept B");concept("concept-archived","Synthetic archived",0);concept("concept-unrelated","Synthetic unrelated");
 relation("relation-a-a","concept-a","category-a");relation("relation-b-a","concept-b","category-a");relation("relation-b-b","concept-b","category-b");relation("relation-unrelated","concept-unrelated","category-a",0);
 f.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at,bank_name) VALUES(?,?,?,?,?,?,?,?,?)").run("account",actor.userId,"Synthetic account","bank",10000000,"2026-01-01",stamp,stamp,"Synthetic bank");
 f.sqlite.prepare("INSERT INTO finance_settings(owner_id,updated_at) VALUES(?,?)").run(actor.userId,stamp);
 for(const [id,categoryId] of [["budget-a","category-a"],["budget-b","category-b"]])f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,created_at,updated_at,concept_id) VALUES(?,?,?,?,?,?,?,?)").run(id,actor.userId,month,categoryId,1000000,stamp,stamp,null);
 f.sqlite.prepare("INSERT INTO home_areas(id,scope_id,name,created_at,updated_at) VALUES(?,?,?,?,?)").run("shared-area",HOUSEHOLD_SCOPE,"Synthetic area",stamp,stamp);
 f.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("task",HOUSEHOLD_SCOPE,"Synthetic linked task",stamp,stamp);
 f.sqlite.prepare("INSERT INTO finance_obligations(id,owner_id,title,kind,expected_amount_minor,next_due_date,created_at,updated_at,category_id) VALUES(?,?,?,?,?,?,?,?,?)").run("obligation",actor.userId,"Synthetic obligation","expense",550000,"2026-12-01",stamp,stamp,"category-a");
 f.sqlite.prepare("INSERT INTO finance_obligation_occurrences(id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run("occurrence",actor.userId,"obligation","2026-12-01",550000,550000,"paid","transaction-obligation",stamp,stamp);
 f.sqlite.prepare("INSERT INTO finance_goals(id,owner_id,title,target_minor,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("goal",actor.userId,"Synthetic goal",1000000,stamp,stamp);
 transaction("transaction-main");transaction("transaction-null",{conceptId:null,detail:""});transaction("transaction-concept-only",{occurredOn:"2026-12-03"});transaction("transaction-voided",{status:"voided"});transaction("transaction-income",{type:"income",categoryId:"category-income",conceptId:null});transaction("transaction-obligation",{occurredOn:"2026-12-01",obligationOccurrenceId:"occurrence",taskId:"task"});transaction("transaction-goal",{occurredOn:"2026-12-02",categoryId:"category-goal",goalId:"goal",taskId:"task"});
 f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run("foreign-transaction","synthetic-other-owner","expense","account",100,"2026-11-12","private synthetic","2026-11-12",stamp);
 return {...f,engine,reads};
}
function action(actionId:string,id:string,conceptId:string,categoryId?:string,detail?:string){return {actionId,kind:"finance.transaction.reclassify",input:{id,conceptId,...(categoryId?{categoryId}:{}),...(detail===undefined?{}:{detail})}};}
function rpc(name:string,args:unknown={}){return new Request(origin+"/mcp",{method:"POST",headers:{"content-type":"application/json","MCP-Protocol-Version":MCP_PROTOCOL_VERSION,"Mcp-Method":"tools/call","Mcp-Name":name,"oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args,_meta:{"io.modelcontextprotocol/protocolVersion":MCP_PROTOCOL_VERSION,"io.modelcontextprotocol/clientInfo":{name:"isolated-issue52-test",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}}})});}
function rpcList(){return new Request(origin+"/mcp",{method:"POST",headers:{"content-type":"application/json","MCP-Protocol-Version":MCP_PROTOCOL_VERSION,"Mcp-Method":"tools/list","oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email},body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list",params:{_meta:{"io.modelcontextprotocol/protocolVersion":MCP_PROTOCOL_VERSION,"io.modelcontextprotocol/clientInfo":{name:"isolated-issue52-test",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}}})});}
async function toolResult<T>(response:Response){const body=await response.json() as {result?:{structuredContent?:T;tools?:T};error?:unknown};if(body.error)throw new Error(JSON.stringify(body.error));return (body.result?.structuredContent??body.result?.tools??body.result) as T;}

test("reproduce #52: review_legacy is a legacy-only backfill and returns a typed path to reclassification",async()=>{
 const f=fixture();try{
  await assert.rejects(()=>f.engine.prepare([{actionId:"legacy",kind:"finance.transaction.review_legacy",input:{id:"transaction-main",categoryId:"category-a",conceptId:"concept-b"}}]),(error:unknown)=>error instanceof PlanError&&error.code==="transaction_already_classified"&&error.status===409&&/finance\.transaction\.reclassify/.test(error.message));
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM mcp_proposals").get()?.n,0);
  assert.equal(f.sqlite.prepare("SELECT concept_id FROM finance_transactions WHERE id='transaction-main'").get()?.concept_id,"concept-a");
 }finally{f.close();}
});

test("la reclasificación no puede ejecutarse por la ruta directa de la interfaz",async()=>{
 const f=fixture();try{
  await assert.rejects(()=>runWithDomainDatabase(f.database,()=>v2Action(actor.userId,{action:"finance.transaction.reclassify",id:"transaction-main",conceptId:"concept-b"})),(error:unknown)=>error instanceof DomainValidationError&&error.code==="proposal_required");
  assert.equal(f.sqlite.prepare("SELECT concept_id FROM finance_transactions WHERE id='transaction-main'").get()?.concept_id,"concept-a");
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE entity_type='transaction' AND entity_id='transaction-main'").get()?.n,0);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM mcp_proposals").get()?.n,0);
 }finally{f.close();}
});

test("reclassifica categoría y concepto con una propuesta R2; muestra el impacto histórico sin cambiar saldos ni gastos totales",async()=>{
 const f=fixture();try{
  const beforeBudget=await f.reads.getBudget({month,limit:50}) as {summary:Record<string,number>;items:Array<{categoryId:string;spentMinor:number}>};
  const beforeAccount=await f.reads.getAccount({account_id:"account",as_of:"2026-12-04"}) as {account:{balanceMinor:number}};
  const beforeReport=await f.reads.getFinanceReport({group_by:"category",type:"expense",date_from:"2026-11-01",date_to:"2026-11-30",limit:50}) as {summary:{grossMinor:number;rechargeTaxMinor:number;feesMinor:number;netCashImpactMinor:number};items:Array<{key:string;grossMinor:number;rechargeTaxMinor:number;feesMinor:number}>};
  const beforeTransactionCount=f.sqlite.prepare("SELECT count(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n;
  const beforeRow=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get() as Record<string,unknown>;
  const plan=await f.engine.prepare([action("move","transaction-main","concept-b","category-b","Detalle corregido")],"issue52-reclassify-once");
  assert.equal(plan.payload.risk,"R2");
  assert.deepEqual(plan.payload.financialImpact?.attributionChanges,[{transactionId:"transaction-main",month,amountMinor:551100,from:{categoryId:"category-a",conceptId:"concept-a"},to:{categoryId:"category-b",conceptId:"concept-b"}}]);
  assert.deepEqual(plan.payload.financialImpact?.accounts,[]);
  assert.equal(plan.payload.financialImpact?.before.expenseActualMinor,plan.payload.financialImpact?.after.expenseActualMinor);
  assert.deepEqual(plan.payload.inputReview?.confirmedReferences.filter(x=>x.actionId==="move").map(x=>x.field).sort(),["categoryId","conceptId"]);
  const rowDiff=plan.payload.changes.find(change=>change.table==="finance_transactions"&&change.id==="transaction-main")!;
  const changedColumns=Object.keys(rowDiff.after!).filter(key=>rowDiff.before![key]!==rowDiff.after![key]);
  assert.ok(changedColumns.includes("category_id")&&changedColumns.includes("concept_id")&&changedColumns.includes("detail"));
  assert.ok(changedColumns.every(key=>["category_id","concept_id","concept_review_status","detail","updated_at"].includes(key)));
  assert.equal(f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get()?.concept_id,"concept-a","preparation must not write business data");
  const challenge=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,challenge.challenge,key.assertion(challenge.challenge));
  const receipt=await f.engine.commit(plan.proposalId,1,plan.digest,"issue52-execution");
  assert.deepEqual(await f.engine.commit(plan.proposalId,1,plan.digest,"issue52-execution"),receipt,"retry must return one receipt");
  const afterRow=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get() as Record<string,unknown>;
  for(const [column,value] of Object.entries(beforeRow))if(!["category_id","concept_id","concept_review_status","detail","updated_at"].includes(column))assert.equal(afterRow[column],value,column+" must be invariant");
  assert.equal(afterRow.category_id,"category-b");assert.equal(afterRow.concept_id,"concept-b");assert.equal(afterRow.detail,"Detalle corregido");assert.equal(afterRow.concept_review_status,"reviewed");
  const history=f.sqlite.prepare("SELECT action,metadata FROM audit_log WHERE entity_type='transaction' AND entity_id='transaction-main'").get() as {action:string;metadata:string};
  assert.equal(history.action,"reclassified");const meta=JSON.parse(history.metadata);assert.equal(meta.before.conceptId,"concept-a");assert.equal(meta.before.categoryId,"category-a");assert.equal(meta.before.detail,"Detalle original");assert.equal(meta.after.conceptId,"concept-b");assert.equal(meta.amountMinorInvariant,550000);
  const afterBudget=await f.reads.getBudget({month,limit:50}) as {summary:Record<string,number>;items:Array<{categoryId:string;spentMinor:number}>};
  const afterAccount=await f.reads.getAccount({account_id:"account",as_of:"2026-12-04"}) as {account:{balanceMinor:number}};
  const afterReport=await f.reads.getFinanceReport({group_by:"category",type:"expense",date_from:"2026-11-01",date_to:"2026-11-30",limit:50}) as typeof beforeReport;
  const reportValue=(report:typeof afterReport,key:string,column:"grossMinor"|"rechargeTaxMinor"|"feesMinor")=>report.items.find(item=>item.key===(key==="category-a"?"Synthetic category A":"Synthetic category B"))?.[column]||0;
  const spent=(result:typeof afterBudget,id:string)=>result.items.find(item=>item.categoryId===id)?.spentMinor||0;
  assert.equal(spent(beforeBudget,"category-a"),1103700);
  assert.equal(spent(afterBudget,"category-b")-spent(beforeBudget,"category-b"),551100);
  assert.equal(spent(beforeBudget,"category-a")-spent(afterBudget,"category-a"),551100);
  for(const field of ["liquidMinor","expenseActualMinor","incomeReceivedMinor","incomeExpectedMinor"])assert.equal(afterBudget.summary[field],beforeBudget.summary[field],field+" must not change from reclassification");
  assert.equal(afterAccount.account.balanceMinor,beforeAccount.account.balanceMinor);
  assert.equal(afterReport.summary.grossMinor,beforeReport.summary.grossMinor);assert.equal(afterReport.summary.rechargeTaxMinor,beforeReport.summary.rechargeTaxMinor);assert.equal(afterReport.summary.feesMinor,beforeReport.summary.feesMinor);assert.equal(afterReport.summary.netCashImpactMinor,beforeReport.summary.netCashImpactMinor);
  assert.equal(reportValue(afterReport,"category-a","grossMinor")-reportValue(beforeReport,"category-a","grossMinor"),-550000);
  assert.equal(reportValue(afterReport,"category-a","rechargeTaxMinor")-reportValue(beforeReport,"category-a","rechargeTaxMinor"),-1100);
  assert.equal(reportValue(afterReport,"category-a","feesMinor")-reportValue(beforeReport,"category-a","feesMinor"),0,"the transaction keeps its separately stored fee category when the principal is reclassified");
  assert.equal(reportValue(afterReport,"category-b","grossMinor")-reportValue(beforeReport,"category-b","grossMinor"),550000);
  assert.equal(reportValue(afterReport,"category-b","rechargeTaxMinor")-reportValue(beforeReport,"category-b","rechargeTaxMinor"),1100);
  assert.equal(reportValue(afterReport,"category-b","feesMinor")-reportValue(beforeReport,"category-b","feesMinor"),0);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n,beforeTransactionCount,"no movement is created or duplicated");
  assert.equal((await f.engine.verifyExecution(plan.proposalId,1)).stillMatches,true);
 }finally{f.close();}
});

test("asignar concepto pendiente, repetir sin efectos, y conservar obligaciones, tareas, metas y reservas",async()=>{
 const f=fixture();try{
  const beforeAudit=()=>f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE entity_type='transaction' AND action='reclassified'").get()?.n;
  let plan=await f.engine.prepare([action("assign","transaction-null","concept-a","category-a","Detalle desde revisión")]);
  assert.equal(plan.payload.financialImpact?.attributionChanges?.[0]?.from.conceptId,null);
  let challenge=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,challenge.challenge,key.assertion(challenge.challenge));await f.engine.commit(plan.proposalId,1,plan.digest,"issue52-null-to-concept");
  assert.equal(f.sqlite.prepare("SELECT concept_id,concept_review_status,detail FROM finance_transactions WHERE id='transaction-null'").get()?.concept_id,"concept-a");
  const auditCount=beforeAudit();plan=await f.engine.prepare([action("repeat","transaction-null","concept-a","category-a","Detalle desde revisión")]);
  assert.equal(plan.payload.results[0].effects?.filter(effect=>effect.table==="finance_transactions"||effect.table==="audit_log").length,0);
  assert.equal(plan.payload.changes.filter(change=>change.table==="finance_transactions"||change.table==="audit_log").length,0);
  challenge=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,challenge.challenge,key.assertion(challenge.challenge));await f.engine.commit(plan.proposalId,1,plan.digest,"issue52-identical-repeat");assert.equal(beforeAudit(),auditCount);
  for(const id of ["transaction-obligation","transaction-goal"]){
   const before=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id=?").get(id) as Record<string,unknown>;
   const priorOccurrence=f.sqlite.prepare("SELECT * FROM finance_obligation_occurrences WHERE id='occurrence'").get();
   const priorGoal=f.sqlite.prepare("SELECT * FROM finance_goals WHERE id='goal'").get();
   const next=await f.engine.prepare([action("linked",id,"concept-b","category-b")]);const approval=await f.engine.requestApproval(next.proposalId);await f.engine.approve(next.proposalId,approval.challenge,key.assertion(approval.challenge));await f.engine.commit(next.proposalId,1,next.digest,"issue52-linked-"+id);
   const after=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id=?").get(id) as Record<string,unknown>;
   for(const col of ["obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor","task_id","amount_minor","fee_minor","recharge_tax_minor"])assert.equal(after[col],before[col],col+" link/amount must remain unchanged");
   assert.deepEqual(f.sqlite.prepare("SELECT * FROM finance_obligation_occurrences WHERE id='occurrence'").get(),priorOccurrence);
   assert.deepEqual(f.sqlite.prepare("SELECT * FROM finance_goals WHERE id='goal'").get(),priorGoal);
  }
 }finally{f.close();}
});

test("cambiar solo el concepto conserva partida, detalle y todos los campos financieros",async()=>{
 const f=fixture();try{
  const before=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-concept-only'").get() as Record<string,unknown>;
  const plan=await f.engine.prepare([action("concept-only","transaction-concept-only","concept-b")]);
  const row=plan.payload.changes.find(change=>change.table==="finance_transactions"&&change.id==="transaction-concept-only")!;
  const changed=Object.keys(row.after!).filter(column=>row.before![column]!==row.after![column]);
  assert.deepEqual(changed.filter(column=>column!=="updated_at"),["concept_id"]);
  assert.equal(row.after?.category_id,"category-a");assert.equal(row.after?.detail,"Detalle original");
  const approval=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,approval.challenge,key.assertion(approval.challenge));await f.engine.commit(plan.proposalId,1,plan.digest,"issue52-concept-only");
  const after=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-concept-only'").get() as Record<string,unknown>;
  for(const [column,value] of Object.entries(before))if(column!=="concept_id"&&column!=="updated_at")assert.equal(after[column],value,column+" must be invariant when only the concept changes");
  assert.equal(after.concept_id,"concept-b");
 }finally{f.close();}
});

test("MCP prepara, muestra y confirma una redistribución R2 con presupuesto por concepto sin cambiar el débito",async()=>{
 const f=fixture();try{
  const before=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get() as Record<string,unknown>;
  const plan=await f.engine.prepare([{actionId:"split",kind:"finance.transaction.redistribute",input:{id:"transaction-main",expectedUpdatedAt:String(before.updated_at),expectedDistributionRevision:String(before.distribution_revision||""),distributions:[
   {categoryId:"category-a",conceptId:"concept-a",amountMinor:275000},
   {categoryId:"category-b",conceptId:"concept-b",amountMinor:275000},
  ]}}],"issue56-distribution-once");
  assert.equal(plan.payload.risk,"R2");
  assert.equal(plan.payload.financialImpact?.distributionChanges?.length,1);
  assert.equal(plan.payload.financialImpact?.distributionChanges?.[0]?.bankTotalMinor,551850);
  assert.deepEqual(plan.payload.financialImpact?.budgetEffects?.map(effect=>[effect.categoryId,effect.conceptId,effect.deltaMinor]).sort(),[["category-a","concept-a",-275000],["category-b","concept-b",275000]]);
  assert.equal(plan.payload.financialImpact?.before.expenseActualMinor,plan.payload.financialImpact?.after.expenseActualMinor);
  assert.deepEqual(plan.payload.financialImpact?.accounts,[]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transaction_distributions WHERE transaction_id='transaction-main'").get()?.total,0,"Preparing a proposal does not write business data.");
  const challenge=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,challenge.challenge,key.assertion(challenge.challenge));
  const receipt=await f.engine.commit(plan.proposalId,1,plan.digest,"issue56-distribution-commit");
  assert.deepEqual(await f.engine.commit(plan.proposalId,1,plan.digest,"issue56-distribution-commit"),receipt,"A repeated authorized execution returns the same receipt.");
  const after=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get() as Record<string,unknown>;
  for(const field of ["id","account_id","amount_minor","occurred_on","type","fee_minor","fee_category_id","recharge_tax_minor"])assert.equal(after[field],before[field],`${field} is preserved by redistribution`);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE id='transaction-main'").get()?.total,1);
  assert.equal(f.sqlite.prepare("SELECT SUM(amount_minor) total FROM finance_transaction_distributions WHERE transaction_id='transaction-main'").get()?.total,550000);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_type='transaction' AND entity_id='transaction-main' AND action='distribution_replaced'").get()?.total,1);
 }finally{f.close();}
});

test("rechaza referencias ajenas, archivadas o incompatibles y movimientos no confirmados sin publicar propuestas",async()=>{
 const f=fixture();try{
  f.sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("foreign-concept","synthetic-other-owner","Private concept","private concept",1,stamp,stamp);
  const before=()=>f.sqlite.prepare("SELECT count(*) n FROM mcp_proposals").get()?.n;
  for(const [id,conceptId,categoryId,code,status] of [
   ["transaction-main","concept-archived","category-a","concept_not_assignable",422],
   ["transaction-main","concept-unrelated","category-a","concept_not_assignable",422],
   ["transaction-main","concept-b","category-income","category_type_mismatch",422],
   ["transaction-main","foreign-concept","category-a","reference_not_found",404],
   ["foreign-transaction","concept-b","category-a","reference_not_found",404],
   ["transaction-main","missing-concept","category-a","reference_not_found",404],
   ["transaction-main","concept-b","missing-category","reference_not_found",404],
   ["transaction-voided","concept-b","category-a","transaction_not_reclassifiable",422],
   ["transaction-income","concept-b","category-a","transaction_not_reclassifiable",422],
  ] as const){
   const count=before();await assert.rejects(()=>f.engine.prepare([action("invalid",id,conceptId,categoryId)]),(error:unknown)=>error instanceof PlanError&&error.code===code&&error.status===status);assert.equal(before(),count);
  }
 }finally{f.close();}
});

test("fallo al escribir auditoría revierte el staging; conflicto de base invalida la ejecución",async()=>{
 const f=fixture();try{
  const before=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get();
  f.failWhen(sql=>sql.startsWith("INSERT INTO mcp_stage_audit_log"));
  await assert.rejects(()=>f.engine.prepare([action("atomic","transaction-main","concept-b","category-b")]));f.failWhen();
  assert.deepEqual(f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id='transaction-main'").get(),before);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM mcp_proposals").get()?.n,0);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM mcp_stage_leases").get()?.n,0);
  const plan=await f.engine.prepare([action("conflict","transaction-main","concept-b","category-b")]);const approval=await f.engine.requestApproval(plan.proposalId);await f.engine.approve(plan.proposalId,approval.challenge,key.assertion(approval.challenge));
  f.sqlite.prepare("UPDATE finance_transactions SET detail='Concurrent synthetic edit' WHERE id='transaction-main'").run();
  await assert.rejects(()=>f.engine.commit(plan.proposalId,1,plan.digest,"issue52-stale-execution"),{code:"commit_conflict"});
  assert.equal(f.sqlite.prepare("SELECT concept_id FROM finance_transactions WHERE id='transaction-main'").get()?.concept_id,"concept-a");
 }finally{f.close();}
});

test("la operación aparece en tools/list y prepara por el transporte MCP sin escribir el movimiento",async()=>{
 const f=fixture();try{
  const deps={database:f.database,ownerPolicy:{ownerUserId:actor.userId,ownerEmail:actor.email},createProposalEngine:()=>f.engine,approvalOrigin:origin};
  const listBody=await (await handleMcpRequest(rpcList(),deps)).json() as {result:{tools:Array<{name:string;inputSchema:unknown}>}};const list=listBody.result;
  const tool=list.tools.find(item=>item.name==="prepare_change_plan");assert.ok(tool);assert.match(JSON.stringify(tool.inputSchema),/finance\.transaction\.reclassify/);
  const legacy=await toolResult<{error:string;message:string}>(await handleMcpRequest(rpc("prepare_change_plan",{actions:[{actionId:"legacy",kind:"finance.transaction.review_legacy",input:{id:"transaction-main",categoryId:"category-a",conceptId:"concept-b"}}]}),deps));
  assert.equal(legacy.error,"transaction_already_classified");assert.match(legacy.message,/finance\.transaction\.reclassify/);
  const result=await toolResult<{proposalId:string;digest:string;payload:{risk:string;inputReview:{confirmedReferences:Array<{field:string;id:string}>}}}>(await handleMcpRequest(rpc("prepare_change_plan",{actions:[{actionId:"via-mcp",kind:"finance.transaction.reclassify",input:{id:"transaction-null",conceptId:"concept-a"}}]}),deps));
  assert.ok(result.proposalId);assert.equal(result.payload.risk,"R2");assert.ok(result.payload.inputReview.confirmedReferences.some(ref=>ref.field==="conceptId"&&ref.id==="concept-a"));
  assert.equal(f.sqlite.prepare("SELECT concept_id FROM finance_transactions WHERE id='transaction-null'").get()?.concept_id,null);
  await toolResult(await handleMcpRequest(rpc("request_approval",{proposal_id:result.proposalId}),deps));
  const challenge=await f.engine.requestApproval(result.proposalId);await f.engine.approve(result.proposalId,challenge.challenge,key.assertion(challenge.challenge));
  const commit=await toolResult<{state:string;executionId:string}>(await handleMcpRequest(rpc("commit_approved_change_plan",{proposal_id:result.proposalId,revision:1,digest:result.digest,idempotency_key:"issue52-mcp-commit"}),deps));
  assert.equal(commit.state,"COMMITTED");assert.ok(commit.executionId);assert.equal(f.sqlite.prepare("SELECT concept_id FROM finance_transactions WHERE id='transaction-null'").get()?.concept_id,"concept-a");
 }finally{f.close();}
});
