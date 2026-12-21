import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { syntheticQaAuthorizer } from "./helpers/qa-authorization.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import type { PlatformProxy } from "wrangler";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";

test("D1 local de workerd: migraciones, aprobación, idempotencia y rollback real de batch",async()=>{
 const root=mkdtempSync(join(tmpdir(),"veo-d1-runtime-")),config=join(root,"wrangler.json");let proxy:PlatformProxy<{DB:D1Database}>|undefined;
 try{
  writeFileSync(config,JSON.stringify({name:"veo-isolated-runtime",compatibility_date:"2026-05-15",compatibility_flags:["nodejs_compat"],d1_databases:[{binding:"DB",database_name:"synthetic-db",database_id:"00000000-0000-4000-8000-000000000000"}]}));
  proxy=await getPlatformProxy<{DB:D1Database}>({configPath:config,envFiles:[],persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=readdirSync(new URL("../drizzle/",import.meta.url)).filter(file=>/^\d{4}.*\.sql$/.test(file)).sort();
  for(const file of files){const statements=unstable_splitSqlQuery(readFileSync(new URL("../drizzle/"+file,import.meta.url),"utf8"));await db.batch(statements.map(sql=>db.prepare(sql)));}
  const manifest=await import("../lib/mcp/schema/manifest.generated.ts");
  await db.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic-runtime-owner')").bind(manifest.MCP_SCHEMA_MANIFEST.version,manifest.MCP_SCHEMA_MANIFEST.digest).run();
  const actor={userId:"synthetic-runtime-owner",email:"owner@example.test",fullName:null};
  const engine=new ProposalEngine(db,{actor,registry:actionRegistry,executionEnabled:true,authorizeExecution:syntheticQaAuthorizer(db,actor,actionRegistry),verifier:{channel:"isolated-test",async verify(proof,challenge){if(proof!==challenge)throw Error("Test denied");return {credentialId:"synthetic-key"};}}});
  const actions=[{actionId:"t",kind:"task.create",input:{title:"Synthetic runtime task"}}];
  const approve=async(id:string)=>{const c=await engine.requestApproval(id);await engine.approve(id,c.challenge,c.challenge);};
  const p=await engine.prepare(actions);assert.equal((await db.prepare("SELECT COUNT(*) n FROM home_tasks").first<{n:number}>())?.n,0);await approve(p.proposalId);
  const receipt=await engine.commit(p.proposalId,1,p.digest,"one");assert.deepEqual(await engine.commit(p.proposalId,1,p.digest,"one"),receipt);
  const next=await engine.prepare(actions);await approve(next.proposalId);
  await db.exec("CREATE TRIGGER synthetic_receipt_failure BEFORE INSERT ON mcp_executions BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
  await assert.rejects(()=>engine.commit(next.proposalId,1,next.digest,"two"));assert.equal((await db.prepare("SELECT COUNT(*) n FROM home_tasks").first<{n:number}>())?.n,1);assert.equal((await engine.get(next.proposalId)).state,"APPROVED");
  await db.exec("DROP TRIGGER synthetic_receipt_failure;");await engine.commit(next.proposalId,1,next.digest,"two");assert.equal((await db.prepare("SELECT COUNT(*) n FROM home_tasks").first<{n:number}>())?.n,2);
  assert.equal((await engine.verifyExecution(next.proposalId,1)).stillMatches,true);
  // Real D1 rollback, including a failure after the new revision and revocation.
  const reviewed=await engine.prepare(actions);await approve(reviewed.proposalId);
  await assert.rejects(()=>engine.revise(reviewed.proposalId,[{...actions[0],input:{title:""}}],1),{code:"invalid_input"});
  assert.equal((await engine.get(reviewed.proposalId)).state,"APPROVED");
  await db.exec("CREATE TRIGGER synthetic_revision_failure BEFORE DELETE ON mcp_execution_guards WHEN EXISTS(SELECT 1 FROM mcp_proposal_heads WHERE revision=2) BEGIN SELECT RAISE(ABORT,'synthetic revision failure after head update'); END;");
  await assert.rejects(()=>engine.revise(reviewed.proposalId,actions,1));
  assert.equal((await engine.get(reviewed.proposalId)).state,"APPROVED");
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM mcp_approvals WHERE proposal_id=?").bind(reviewed.proposalId).first<{n:number}>())?.n,1);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM mcp_proposals WHERE proposal_id=?").bind(reviewed.proposalId).first<{n:number}>())?.n,1);
  await db.exec("DROP TRIGGER synthetic_revision_failure;");
  assert.equal((await engine.revise(reviewed.proposalId,actions,1)).revision,2);
  assert.equal((await engine.get(reviewed.proposalId,1)).state,"INVALIDATED");
  // A large, fictitious audit history remains in D1; only seed context is staged.
  await db.exec("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<5000) INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT 'synthetic-history-'||x,'synthetic-runtime-owner','task','synthetic','updated','{}','2020-01-01' FROM n;");
  const space=await db.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").bind("synthetic-space",actor.userId,"Synthetic space","2026-11-01","2026-11-01").run();
  assert.ok(space.success);
  await engine.prepare([{actionId:"a",kind:"finance.account.create",input:{spaceId:"synthetic-space",name:"Synthetic history account",type:"cash",openingBalanceMinor:0,openingBalanceDate:"2026-11-24"}}]);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM audit_log WHERE id LIKE 'synthetic-history-%'").first<{n:number}>())?.n,5000);
  await db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES(?,?,?,'cash','DOP',1000000,'2026-01-01',0,?,?)").bind("synthetic-budget-account",actor.userId,"Synthetic budget account","2026-12-21","2026-12-21").run();
  await db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").bind("synthetic-budget-space-account",actor.userId,"synthetic-space","synthetic-budget-account","2026-12-21").run();
  await db.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,'expense',?,?)").bind("synthetic-budget-category",actor.userId,"Synthetic task budget","2026-12-21","2026-12-21").run();
  await db.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,'synthetic task budget',1,?,?)").bind("synthetic-budget-concept",actor.userId,"Synthetic task budget","2026-12-21","2026-12-21").run();
  await db.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").bind("synthetic-budget-relation",actor.userId,"synthetic-budget-concept","synthetic-budget-category","2026-12-21","2026-12-21").run();
  for(let index=2;index<=7;index++){
   await db.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,'expense',?,?)").bind(`synthetic-budget-category-${index}`,actor.userId,`Synthetic task budget ${index}`,"2026-12-21","2026-12-21").run();
   await db.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").bind(`synthetic-budget-concept-${index}`,actor.userId,`Synthetic task budget ${index}`,`synthetic task budget ${index}`,"2026-12-21","2026-12-21").run();
   await db.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").bind(`synthetic-budget-relation-${index}`,actor.userId,`synthetic-budget-concept-${index}`,`synthetic-budget-category-${index}`,"2026-12-21","2026-12-21").run();
  }
  for(let index=1;index<=50;index++)await db.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,finance_space_id,created_at,updated_at) VALUES(?,?,?, '2026-12-21',5000,?,?,?, 'synthetic-space',?,?)").bind(`synthetic-budget-task-${index}`,HOUSEHOLD_SCOPE,`Synthetic budget task ${index}`,"synthetic-budget-category","synthetic-budget-concept",index===1?1:0,"2026-12-21","2026-12-21").run();
  await db.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES(?,?,'2026-12',?,8000,?,'Synthetic task budget',?,'synthetic-budget-task-1','base',?,?)").bind("synthetic-task-budget",actor.userId,"synthetic-budget-category","synthetic-space","synthetic-budget-concept","2026-12-21","2026-12-21").run();
  await db.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,'synthetic-task-budget',5000,?,?)").bind("synthetic-task-allocation",actor.userId,"synthetic-budget-task-1","2026-12-21","2026-12-21").run();
  const allocationBefore=await db.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id=?").bind("synthetic-task-allocation").first<{amount_minor:number}>();
  const budgetBefore=await db.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").bind("synthetic-task-budget").first<{assigned_minor:number}>();
  let historicalExpenses=0;
  for(const count of [99,100,101,350]){
   while(historicalExpenses<count){const end=Math.min(count,historicalExpenses+50);await db.batch(Array.from({length:end-historicalExpenses},(_,offset)=>{const index=historicalExpenses+offset;return db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,'expense','synthetic-budget-account',1,'2026-12-21','confirmed','Synthetic historical expense','2026-12-21','2026-12-21')").bind(`synthetic-budget-expense-${index}`,actor.userId);}));historicalExpenses=end;}
   const ratification=await engine.prepare([{actionId:`ratify-${count}`,kind:"finance.task_budget.adjust",input:{taskId:"synthetic-budget-task-1",adjustments:[{allocationId:"synthetic-task-allocation",amountMinor:5000}]}}]);
   assert.equal(ratification.payload.results.length,1,`#68 ratification stages with ${count} historical expenses`);
   assert.equal(ratification.payload.changes.filter(change=>change.table==="finance_budgets").length,0);
   assert.ok(ratification.payload.changes.some(change=>change.table==="home_tasks"&&change.id==="synthetic-budget-task-1"&&change.after?.expense_adjustment_pending===0));
  }
  const sevenLineMovement=await engine.prepare([{actionId:"seven-line-expense",kind:"finance.transaction.create",input:{type:"expense",accountId:"synthetic-budget-account",amountMinor:7000,occurredOn:"2026-12-21",description:"Synthetic seven-line expense",distributions:Array.from({length:7},(_,index)=>({categoryId:index===0?"synthetic-budget-category":`synthetic-budget-category-${index+1}`,conceptId:index===0?"synthetic-budget-concept":`synthetic-budget-concept-${index+1}`,amountMinor:1000,...(index<5?{taskId:`synthetic-budget-task-${index+1}`}:{})}))}}]);
  const sevenLineId=sevenLineMovement.payload.results[0].entityId!;
  assert.equal(sevenLineMovement.payload.changes.filter(change=>change.table==="finance_transactions"&&change.after?.id===sevenLineId).length,1,"seven lines stage one bank debit");
  assert.equal(sevenLineMovement.payload.changes.filter(change=>change.table==="finance_transaction_distributions"&&change.after?.transaction_id===sevenLineId).length,7,"all seven imputations stage on real local D1/workerd");
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=?").bind(actor.userId).first<{n:number}>())?.n,350,"proposal staging leaves the synthetic ledger unchanged");
  assert.equal((await db.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id=?").bind("synthetic-task-allocation").first<{amount_minor:number}>())?.amount_minor,allocationBefore?.amount_minor,"staging does not persist the allocation");
  assert.equal((await db.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").bind("synthetic-task-budget").first<{assigned_minor:number}>())?.assigned_minor,budgetBefore?.assigned_minor,"staging does not alter the budget total");
  await approve(sevenLineMovement.proposalId);
  await engine.commit(sevenLineMovement.proposalId,sevenLineMovement.revision,sevenLineMovement.digest,"seven-line-commit");
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE id=?").bind(sevenLineId).first<{n:number}>())?.n,1,"commit creates one ledger header for seven distribution rows");
  assert.equal((await db.prepare("SELECT SUM(amount_minor) total FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=?").bind(actor.userId,sevenLineId).first<{total:number}>())?.total,7000,"distribution totals equal the sole bank debit");
  const readService=createMcpReadService(db,actor,()=>new Date("2026-12-21T12:00:00.000Z"));
  for(let start=0;start<120;start+=25){
   const statements:D1PreparedStatement[]=[];
   for(let index=start;index<Math.min(120,start+25);index++){
    const transactionId=`synthetic-search-distributed-${index}`;
    statements.push(db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,'expense','synthetic-budget-account',1000,'2026-12-21','confirmed','Synthetic distributed search expense','2026-12-21','2026-12-21')").bind(transactionId,actor.userId));
    statements.push(db.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,250,'Synthetic task one',0,?,?,?)").bind(`${transactionId}-one`,actor.userId,transactionId,"synthetic-budget-category","synthetic-budget-concept","synthetic-budget-task-1","2026-12-21","2026-12-21"));
    statements.push(db.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,750,'Synthetic task two',1,?,?,?)").bind(`${transactionId}-two`,actor.userId,transactionId,"synthetic-budget-category-2","synthetic-budget-concept-2","synthetic-budget-task-2","2026-12-21","2026-12-21"));
   }
   await db.batch(statements);
  }
  const taskSearch=await readService.searchTasks({query:"Synthetic budget task",limit:50,status:"all"}) as {items:Array<{id:string;taskFinancialSummary:{executedMinor:number}}>;page:{total:number}};
  assert.equal(taskSearch.items.length,50,"#73 task summaries return the full page with active distributions and history above D1's bind limit");
  assert.equal(taskSearch.page.total,50);
  assert.equal(taskSearch.items.find(item=>item.id==="synthetic-budget-task-1")?.taskFinancialSummary.executedMinor,31000,"task spend includes 120 distributions plus the five linked lines from the one seven-line movement");
  const account=await readService.getAccount({account_id:"synthetic-budget-account",as_of:"2026-12-21"}) as {account:{balanceMinor:number}};
  assert.equal(account.account.balanceMinor,872650,"account balance reflects 350 historical one-cent debits, 120 single 1000-cent debits, and one 7000-cent distributed debit");
 }finally{
  await proxy?.dispose();const target=resolve(root);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes("veo-d1-runtime-"));rmSync(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});
