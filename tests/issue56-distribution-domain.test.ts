import assert from "node:assert/strict";
import test from "node:test";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { testDatabase } from "./helpers/d1.ts";

const owner="synthetic-issue56-owner";
const stamp="2026-12-03T15:00:00.000Z";
const actor={userId:owner,email:"synthetic-issue56@example.test",fullName:null};
const at=<T>(fixture:ReturnType<typeof testDatabase>,run:()=>T)=>runWithDomainDatabase(fixture.database,run,()=>new Date(stamp));

function fixture(){
  const f=testDatabase();const {sqlite}=f;
  sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,bank_name,currency,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run("account-1",owner,"Synthetic checking","bank","Banreservas","DOP",1000000,"2026-01-01",stamp,stamp);
  sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").run("space-1",owner,"Synthetic space",stamp,stamp);
  sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").run("space-account-1",owner,"space-1","account-1",stamp);
  for(const [id,name] of [["food","Alimentación"],["home","Hogar"],["personal","Gastos personales"],["fees","Comisiones bancarias"]])sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,'expense','#2463eb',?,?)").run(id,owner,name,stamp,stamp);
  for(const [id,name] of [["groceries","Compra de alimentos"],["cleaning","Productos de limpieza"],["hygiene","Aseo personal"],["restaurants","Restaurantes"]])sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(id,owner,name,name.toLowerCase(),stamp,stamp);
  for(const [id,concept,category] of [["r1","groceries","food"],["r2","cleaning","home"],["r3","hygiene","personal"],["r4","restaurants","food"]])sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(id,owner,concept,category,stamp,stamp);
  for(const [id,category,concept] of [["b1","food","groceries"],["b2","home","cleaning"],["b3","personal","hygiene"]])sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,owner,"2026-12",category,500000,concept,concept,"base",stamp,stamp);
  sqlite.prepare("INSERT INTO home_workspaces(user_id,budget_limit,sort_mode,created_at,updated_at) VALUES(?,?,?,?,?)").run(HOUSEHOLD_SCOPE,null,"manual",stamp,stamp);
  sqlite.prepare("INSERT INTO home_projects(id,scope_id,name,status,created_at,updated_at) VALUES(?,?,?,'active',?,?)").run("project-1",HOUSEHOLD_SCOPE,"Synthetic project",stamp,stamp);
  sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,project_id,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run("task-1",HOUSEHOLD_SCOPE,"Synthetic mixed purchase","project-1","2026-12-10",250000,"food","groceries",stamp,stamp);
  return f;
}

test("a distributed expense remains one bank transaction and flows into category, report, task and project totals once",async()=>{
  const f=fixture();try{
    const created=await at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:300000,occurredOn:"2026-12-03",paymentMethod:"standard",description:"Compra mixta",distributions:[
      {categoryId:"food",conceptId:"groceries",amountMinor:180000,taskId:"task-1",projectId:"project-1"},
      {categoryId:"home",conceptId:"cleaning",amountMinor:90000},
      {categoryId:"personal",conceptId:"hygiene",amountMinor:30000},
    ]})) as {id:string};
    const {sqlite}=f;
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE owner_id=?").get(owner)?.total,1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=?").get(owner,created.id)?.total,3);
    const transaction=sqlite.prepare("SELECT id,amount_minor,account_id,occurred_on,type FROM finance_transactions WHERE id=?").get(created.id) as Record<string,unknown>;
    assert.deepEqual({...transaction},{id:created.id,amount_minor:300000,account_id:"account-1",occurred_on:"2026-12-03",type:"expense"});
    const reads=createMcpReadService(f.database,actor,()=>new Date(stamp));
    const detail=await reads.getTransaction({transaction_id:created.id}) as {transaction:{amountMinor:number;distributions:Array<{amountMinor:number}>}};
    assert.equal(detail.transaction.amountMinor,300000);assert.equal(detail.transaction.distributions.length,3);
    const filtered=await reads.searchTransactions({category_id:"home",limit:20}) as {items:Array<{id:string;amountMinor:number;matchedAmountMinor:number}>;page:{total:number}};
    assert.equal(filtered.page.total,1);assert.equal(filtered.items[0].id,created.id);assert.equal(filtered.items[0].amountMinor,300000);assert.equal(filtered.items[0].matchedAmountMinor,90000);
    const report=await reads.getFinanceReport({group_by:"category",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{transactionCount:number;grossMinor:number};items:Array<{key:string;transactionCount:number;grossMinor:number}>};
    assert.equal(report.summary.transactionCount,1);assert.equal(report.summary.grossMinor,300000);assert.equal(report.items.reduce((sum,row)=>sum+row.grossMinor,0),300000);
    assert.deepEqual(Object.fromEntries(report.items.map(row=>[row.key,row.grossMinor])),{"Alimentación":180000,"Gastos personales":30000,"Hogar":90000});
    const budget=await reads.getBudget({month:"2026-12",limit:20}) as {summary:{expenseActualMinor:number};items:Array<{categoryId:string;spentMinor:number}>;taskForecasts:Array<{taskId:string;spentMinor:number}>};
    assert.equal(budget.summary.expenseActualMinor,300000);assert.equal(budget.items.find(row=>row.categoryId==="food")?.spentMinor,180000);assert.equal(budget.items.find(row=>row.categoryId==="home")?.spentMinor,90000);assert.equal(budget.items.find(row=>row.categoryId==="personal")?.spentMinor,30000);
    assert.equal(budget.taskForecasts.find(row=>row.taskId==="task-1")?.spentMinor,180000);
    const state=await at(f,()=>v2StateFor(owner));assert.equal(state.finance.accounts.find(row=>row.id==="account-1")?.balanceMinor,700000);assert.equal(state.projects.find(row=>row.id==="project-1")?.spentMinor,180000);assert.equal(state.finance.transactions.length,1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE owner_id=? AND entity_type='transaction' AND entity_id=? AND action='created'").get(owner,created.id)?.total,1);
  }finally{f.close();}
});

test("a recharge tax keeps the movement header classification while the recharge principal follows distribution lines",async()=>{
  const f=fixture();try{
    const created=await at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:100000,occurredOn:"2026-12-03",paymentMethod:"recharge",categoryId:"home",conceptId:"cleaning",taskId:"task-1",projectId:"project-1",rechargeCommissionMinor:300,description:"Synthetic recharge",distributions:[
      {categoryId:"food",conceptId:"groceries",amountMinor:60000},
      {categoryId:"personal",conceptId:"hygiene",amountMinor:40000},
    ]})) as {id:string};
    const {sqlite}=f;
    const header=sqlite.prepare("SELECT category_id,concept_id,task_id,project_id,amount_minor,recharge_tax_minor FROM finance_transactions WHERE id=?").get(created.id) as Record<string,unknown>;
    assert.deepEqual({...header},{category_id:"home",concept_id:"cleaning",task_id:"task-1",project_id:"project-1",amount_minor:100000,recharge_tax_minor:200});
    assert.equal(sqlite.prepare("SELECT fee_minor FROM finance_transactions WHERE id=?").get(created.id)?.fee_minor,300);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE owner_id=?").get(owner)?.total,1);
    const reads=createMcpReadService(f.database,actor,()=>new Date(stamp));
    const homeFilter=await reads.searchTransactions({category_id:"home",concept_id:"cleaning",limit:20}) as {items:Array<{id:string;matchedAmountMinor:number}>;page:{total:number}};
    assert.equal(homeFilter.page.total,1);assert.equal(homeFilter.items[0].id,created.id);assert.equal(homeFilter.items[0].matchedAmountMinor,200);
    const report=await reads.getFinanceReport({group_by:"category",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{transactionCount:number;grossMinor:number;rechargeTaxMinor:number;feesMinor:number;netCashImpactMinor:number};items:Array<{key:string;grossMinor:number;rechargeTaxMinor:number;feesMinor:number;netCashImpactMinor:number}>};
    assert.equal(report.summary.transactionCount,1);assert.equal(report.summary.grossMinor,100000);assert.equal(report.summary.rechargeTaxMinor,200);assert.equal(report.summary.feesMinor,300);assert.equal(report.summary.netCashImpactMinor,-100500);
    assert.deepEqual(Object.fromEntries(report.items.map((row)=>[row.key,[row.grossMinor,row.rechargeTaxMinor,row.feesMinor]])),{"Alimentación":[60000,0,0],"Comisiones bancarias":[0,0,300],"Gastos personales":[40000,0,0],"Hogar":[0,200,0]});
    const taskReport=await reads.getFinanceReport({group_by:"task",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{grossMinor:number;rechargeTaxMinor:number;feesMinor:number};items:Array<{key:string;grossMinor:number;rechargeTaxMinor:number}>};
    assert.equal(taskReport.summary.grossMinor,100000);assert.equal(taskReport.summary.rechargeTaxMinor,200);assert.equal(taskReport.summary.feesMinor,300);assert.equal(taskReport.items.find((row)=>row.key==="Synthetic mixed purchase")?.grossMinor,0);assert.equal(taskReport.items.find((row)=>row.key==="Synthetic mixed purchase")?.rechargeTaxMinor,200);
    const projectReport=await reads.getFinanceReport({group_by:"project",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{grossMinor:number;rechargeTaxMinor:number;feesMinor:number};items:Array<{key:string;grossMinor:number;rechargeTaxMinor:number}>};
    assert.equal(projectReport.summary.grossMinor,100000);assert.equal(projectReport.summary.rechargeTaxMinor,200);assert.equal(projectReport.summary.feesMinor,300);assert.equal(projectReport.items.find((row)=>row.key==="Synthetic project")?.rechargeTaxMinor,200);
    const budget=await reads.getBudget({month:"2026-12",limit:20}) as {summary:{expenseActualMinor:number};items:Array<{categoryId:string;spentMinor:number}>;taskForecasts:Array<{taskId:string;spentMinor:number}>};
    assert.equal(budget.summary.expenseActualMinor,100500);assert.equal(budget.items.find((row)=>row.categoryId==="food")?.spentMinor,60000);assert.equal(budget.items.find((row)=>row.categoryId==="personal")?.spentMinor,40000);assert.equal(budget.items.find((row)=>row.categoryId==="home")?.spentMinor,200);assert.equal(budget.items.find((row)=>row.categoryId==="fees")?.spentMinor,300);assert.equal(budget.taskForecasts.find((row)=>row.taskId==="task-1")?.spentMinor,200);
    const state=await at(f,()=>v2StateFor(owner));assert.equal(state.finance.accounts.find((row)=>row.id==="account-1")?.balanceMinor,899500);assert.equal(state.projects.find((row)=>row.id==="project-1")?.spentMinor,200);
  }finally{f.close();}
});

test("redistribution uses the same movement, exact budget attribution, audit trail and stale-write rejection",async()=>{
  const f=fixture();try{
    const created=await at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:20000,occurredOn:"2026-12-03",categoryId:"food",conceptId:"groceries",description:"Simple expense"})) as {id:string};
    const before=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id=?").get(created.id) as Record<string,unknown>;
    const lines=[{categoryId:"food",conceptId:"groceries",amountMinor:12500},{categoryId:"home",conceptId:"cleaning",amountMinor:7500}];
    f.failWhen((sql)=>sql.startsWith("INSERT INTO finance_transaction_distributions"));
    await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.transaction.redistribute",id:created.id,expectedUpdatedAt:before.updated_at,expectedDistributionRevision:before.distribution_revision,distributions:lines})),/Injected batch failure/);
    assert.equal(f.sqlite.prepare("SELECT updated_at FROM finance_transactions WHERE id=?").get(created.id)?.updated_at,before.updated_at);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=?").get(owner,created.id)?.total,0);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE owner_id=? AND entity_type='transaction' AND entity_id=? AND action='distribution_replaced'").get(owner,created.id)?.total,0);
    f.failWhen(undefined);
    await at(f,()=>v2Action(owner,{action:"finance.transaction.redistribute",id:created.id,expectedUpdatedAt:before.updated_at,expectedDistributionRevision:before.distribution_revision,distributions:lines}));
    const after=f.sqlite.prepare("SELECT * FROM finance_transactions WHERE id=?").get(created.id) as Record<string,unknown>;
    for(const field of ["id","account_id","amount_minor","occurred_on","type","fee_minor","recharge_tax_minor"])assert.equal(after[field],before[field],`${field} remains unchanged`);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE id=?").get(created.id)?.total,1);
    assert.equal(f.sqlite.prepare("SELECT SUM(amount_minor) total FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=?").get(owner,created.id)?.total,20000);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE owner_id=? AND entity_type='transaction' AND entity_id=? AND action='distribution_replaced'").get(owner,created.id)?.total,1);
    await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.transaction.redistribute",id:created.id,expectedUpdatedAt:before.updated_at,expectedDistributionRevision:before.distribution_revision,distributions:lines})),/cambió desde que abriste|stale/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE owner_id=? AND entity_type='transaction' AND entity_id=? AND action='distribution_replaced'").get(owner,created.id)?.total,1);
    await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.category.delete",id:"home"})),/líneas distribuidas/i);
    const idsBeforeVoid=f.sqlite.prepare("SELECT id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position").all(owner,created.id).map((row)=>row.id);
    await at(f,()=>v2Action(owner,{action:"finance.transaction.void",id:created.id,reason:"Synthetic cancellation"}));
    assert.equal(f.sqlite.prepare("SELECT status FROM finance_transactions WHERE id=?").get(created.id)?.status,"voided");
    assert.deepEqual(f.sqlite.prepare("SELECT id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position").all(owner,created.id).map((row)=>row.id),idsBeforeVoid,"voiding preserves the distribution history");
    const afterVoidReport=await createMcpReadService(f.database,actor,()=>new Date(stamp)).getFinanceReport({group_by:"category",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{transactionCount:number;grossMinor:number}};
    assert.equal(afterVoidReport.summary.transactionCount,0);assert.equal(afterVoidReport.summary.grossMinor,0);
    assert.equal((await at(f,()=>v2StateFor(owner))).finance.accounts.find(row=>row.id==="account-1")?.balanceMinor,1000000,"voided bank movement restores the original bank balance once");
  }finally{f.close();}
});

test("redistribution can retain a historical archived header concept without reopening it for new classifications",async()=>{
  const f=fixture();try{
    const created=await at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:20000,occurredOn:"2026-12-03",categoryId:"home",conceptId:"cleaning",description:"Historical classified expense"})) as {id:string};
    f.sqlite.prepare("UPDATE finance_concepts SET active=0 WHERE owner_id=? AND id='cleaning'").run(owner);
    f.sqlite.prepare("UPDATE finance_concept_categories SET active=0 WHERE owner_id=? AND id='r2'").run(owner);
    const before=f.sqlite.prepare("SELECT updated_at,distribution_revision FROM finance_transactions WHERE id=?").get(created.id) as {updated_at:string;distribution_revision:string};
    await at(f,()=>v2Action(owner,{action:"finance.transaction.redistribute",id:created.id,expectedUpdatedAt:before.updated_at,expectedDistributionRevision:before.distribution_revision,distributions:[
      {categoryId:"home",conceptId:"cleaning",amountMinor:10000},
      {categoryId:"food",conceptId:"groceries",amountMinor:10000},
    ]}));
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=?").get(owner,created.id)?.total,2);
    await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:20000,occurredOn:"2026-12-03",categoryId:"home",conceptId:"cleaning",description:"New use of archived concept",distributions:[
      {categoryId:"home",conceptId:"cleaning",amountMinor:10000},
      {categoryId:"food",conceptId:"groceries",amountMinor:10000},
    ]})),/inactivo|habilitado/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE owner_id=?").get(owner)?.total,1);
  }finally{f.close();}
});

test("invalid distributions and unsupported expense links are rejected without partial transactions",async()=>{
  const f=fixture();try{
    const invalid=[
      {distributions:[{categoryId:"food",conceptId:"groceries",amountMinor:1000},{categoryId:"home",conceptId:"cleaning",amountMinor:999}]},
      {distributions:[{categoryId:"food",conceptId:"cleaning",amountMinor:1000},{categoryId:"home",conceptId:"groceries",amountMinor:1000}]},
      {distributions:[{categoryId:"food",conceptId:"groceries",amountMinor:1000},{categoryId:"home",conceptId:"cleaning",amountMinor:1000}],goalId:"missing-goal"},
      {type:"income",distributions:[{categoryId:"food",conceptId:"groceries",amountMinor:1000},{categoryId:"home",conceptId:"cleaning",amountMinor:1000}]},
    ];
    for(const input of invalid)await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:2000,occurredOn:"2026-12-03",categoryId:"food",conceptId:"groceries",...input})));
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE owner_id=?").get(owner)?.total,0);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transaction_distributions WHERE owner_id=?").get(owner)?.total,0);
  }finally{f.close();}
});

test("repeated classifications keep each task and detail through edit, while exact duplicate attribution is rejected",async()=>{
  const f=fixture();try{
    const created=await at(f,()=>v2Action(owner,{action:"finance.transaction.create",type:"expense",accountId:"account-1",amountMinor:100000,occurredOn:"2026-12-03",categoryId:"food",conceptId:"groceries",description:"Synthetic repeated classification",detail:"Synthetic receipt",taskId:"task-1",projectId:"project-1"})) as {id:string};
    const before=f.sqlite.prepare("SELECT updated_at,distribution_revision FROM finance_transactions WHERE id=?").get(created.id) as {updated_at:string;distribution_revision:string};
    const initialLines=[
      {categoryId:"food",conceptId:"groceries",amountMinor:25000,detail:"Bathroom supplies",taskId:"task-1",projectId:"project-1"},
      {categoryId:"food",conceptId:"groceries",amountMinor:25000,detail:"Household item",taskId:null,projectId:null},
      {categoryId:"food",conceptId:"groceries",amountMinor:50000,detail:"Gift",taskId:null,projectId:null},
    ];
    await at(f,()=>v2Action(owner,{action:"finance.transaction.redistribute",id:created.id,expectedUpdatedAt:before.updated_at,expectedDistributionRevision:before.distribution_revision,distributions:initialLines}));
    const stored=f.sqlite.prepare("SELECT id,amount_minor,detail,position,task_id,project_id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position,id").all(owner,created.id) as Array<Record<string,unknown>>;
    assert.equal(stored.length,3);assert.equal(new Set(stored.map((line)=>line.id)).size,3);
    assert.deepEqual(stored.map((line)=>line.position),[0,1,2]);
    assert.deepEqual(stored.map((line)=>line.task_id),["task-1",null,null]);
    assert.deepEqual(stored.map((line)=>line.detail),["Bathroom supplies","Household item","Gift"]);
    const updatedHeader=f.sqlite.prepare("SELECT updated_at,distribution_revision,amount_minor FROM finance_transactions WHERE id=?").get(created.id) as {updated_at:string;distribution_revision:string;amount_minor:number};
    const updateLines=[
      {id:String(stored[0].id),categoryId:"food",conceptId:"groceries",amountMinor:30000,detail:"Bathroom supplies",taskId:"task-1",projectId:"project-1"},
      {id:String(stored[1].id),categoryId:"food",conceptId:"groceries",amountMinor:20000,detail:"Household item",taskId:null,projectId:null},
      {id:String(stored[2].id),categoryId:"food",conceptId:"groceries",amountMinor:50000,detail:"Gift",taskId:null,projectId:null},
    ];
    await at(f,()=>v2Action(owner,{action:"finance.transaction.update_amount",id:created.id,amountMinor:100000,expectedUpdatedAt:updatedHeader.updated_at,expectedDistributionRevision:updatedHeader.distribution_revision,distributions:updateLines}));
    const afterEdit=f.sqlite.prepare("SELECT id,amount_minor,detail,position,task_id,project_id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position,id").all(owner,created.id) as Array<Record<string,unknown>>;
    assert.deepEqual(afterEdit.map((line)=>line.id),stored.map((line)=>line.id),"editing preserves the line identifiers and order");
    assert.deepEqual(afterEdit.map((line)=>line.amount_minor),[30000,20000,50000]);
    const editedHeader=f.sqlite.prepare("SELECT updated_at,distribution_revision FROM finance_transactions WHERE id=?").get(created.id) as {updated_at:string;distribution_revision:string};
    const duplicateLines=[updateLines[0],{...updateLines[1],amountMinor:20000,detail:"  BATHROOM   SUPPLIES ",taskId:"task-1",projectId:"project-1"},updateLines[2]];
    await assert.rejects(()=>at(f,()=>v2Action(owner,{action:"finance.transaction.update_amount",id:created.id,amountMinor:100000,expectedUpdatedAt:editedHeader.updated_at,expectedDistributionRevision:editedHeader.distribution_revision,distributions:duplicateLines})),/misma partida, concepto y atribución/);
    assert.deepEqual(f.sqlite.prepare("SELECT id,amount_minor,detail,position,task_id,project_id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position,id").all(owner,created.id),afterEdit,"rejected duplicate edit leaves all existing lines unchanged");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) total FROM finance_transactions WHERE owner_id=?").get(owner)?.total,1,"the distribution never creates another debit");
    const report=await createMcpReadService(f.database,actor,()=>new Date(stamp)).getFinanceReport({group_by:"category",type:"expense",date_from:"2026-12-01",date_to:"2026-12-31",limit:20}) as {summary:{transactionCount:number;grossMinor:number};items:Array<{key:string;grossMinor:number}>};
    assert.equal(report.summary.transactionCount,1);assert.equal(report.summary.grossMinor,100000);assert.equal(report.items.find((item)=>item.key==="Alimentación")?.grossMinor,100000);
    assert.equal((await at(f,()=>v2StateFor(owner))).finance.accounts.find((account)=>account.id==="account-1")?.balanceMinor,900000,"the single expense changes the bank balance once");
  }finally{f.close();}
});
