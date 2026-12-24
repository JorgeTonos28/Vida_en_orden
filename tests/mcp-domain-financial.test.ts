import assert from "node:assert/strict";
import test from "node:test";
import { domainFixture, planAction as a, localReference as ref } from "./helpers/domain.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { dateInTimeZone, nextRecurringDate } from "../lib/finance-math.ts";
const actor={userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"};
const date="2026-11-24";

test("ajuste positivo usa centavos, queda separado de ingresos/gastos y su anulación restituye saldo",async()=>{
 const f=domainFixture();try{
  const [account]=await setup(f);
  const made=await f.run([a("adjust","finance.transaction.create",{type:"adjustment",accountId:account,amountMinor:501,occurredOn:date,description:"Synthetic balance adjustment"})]);
  const reads=createMcpReadService(f.database,actor);
  const adjusted=await reads.getAccount({account_id:account,as_of:date}) as {account:{balanceMinor:number}};assert.equal(adjusted.account.balanceMinor,100501);
  const report=await reads.getFinanceReport({group_by:"type",date_from:date,date_to:date}) as {items:{key:string}[];summary:{netCashImpactMinor:number}};
  assert.deepEqual(report.items.map(row=>row.key),["adjustment"]);assert.equal(report.summary.netCashImpactMinor,501);
  await f.run([a("void","finance.transaction.void",{id:made.receipt.results[0].entityId!,reason:"Synthetic adjustment reversal"})]);
  assert.equal((await reads.getAccount({account_id:account,as_of:date}) as {account:{balanceMinor:number}}).account.balanceMinor,100000);
  assert.equal((await reads.getFinanceReport({group_by:"type",date_from:date,date_to:date}) as {summary:{netCashImpactMinor:number}}).summary.netCashImpactMinor,0);
 }finally{f.close();}
});
async function setup(f:ReturnType<typeof domainFixture>) {
 const space=await f.run([a("space","finance.space.create",{name:"Synthetic space"})]);
 const spaceId=space.receipt.results[0].entityId!;
 const made=await f.run([a("a","finance.account.create",{name:"Synthetic bank A",type:"bank",bankName:"Synthetic Bank",openingBalanceMinor:100000,openingBalanceDate:date,spaceId}),a("b","finance.account.create",{name:"Synthetic bank B",type:"bank",bankName:"Synthetic Bank",openingBalanceMinor:0,openingBalanceDate:date,spaceId}),a("c","finance.category.create",{name:"Synthetic category",kind:"expense"})]);
 await f.run([a("default-space","finance.space.set_default",{spaceId})]);
 return [...made.receipt.results.map(r=>r.entityId!),spaceId];
}

test("transferencia propia conserva liquidez y no inventa ingresos/gastos; void restaura saldos",async()=>{
 const f=domainFixture();try{
  const [account,destination]=await setup(f);
  const {plan}=await f.run([a("t","finance.transaction.create",{type:"transfer",accountId:account,destinationAccountId:destination,amountMinor:12345,occurredOn:date,description:"Synthetic own transfer",transferMode:"same_bank"})]);
  assert.equal(plan.payload.financialImpact?.before.liquidMinor,100000);assert.equal(plan.payload.financialImpact?.after.liquidMinor,100000);assert.equal(plan.payload.financialImpact?.accounts.length,2);assert.ok(plan.payload.results[0].effects?.some(e=>e.table==="finance_transactions"));
  const row=f.sqlite.prepare("SELECT * FROM finance_transactions").get()!;assert.equal(row.amount_minor,12345);assert.equal(row.fee_minor,0);
  const reads=createMcpReadService(f.database,actor);
  const report=await reads.getFinanceReport({group_by:"type",date_from:date,date_to:date}) as {summary:{netCashImpactMinor:number}};
  assert.equal(report.summary.netCashImpactMinor,0);
  const balances=await reads.listAccounts({as_of:date,limit:50}) as {items:Array<{balanceMinor:number}>};
  assert.equal(balances.items.reduce((sum,r)=>sum+r.balanceMinor,0),100000);
  await assert.rejects(()=>f.engine.prepareReversal(plan.proposalId,1),{code:"invalid_reversal"});
  await f.run([a("v","finance.transaction.void",{id:String(row.id),reason:"Synthetic reversal"})]);
  const restored=await reads.listAccounts({as_of:date,limit:50}) as {items:Array<{balanceMinor:number}>};
  assert.equal(restored.items.reduce((sum,r)=>sum+r.balanceMinor,0),100000);
 }finally{f.close();}
});

test("gasto consume reserva de meta, actualización y anulación restauran integridad",async()=>{
 const f=domainFixture();try{
  const [account,,category]=await setup(f);
  const made=await f.run([a("g","finance.goal.create",{title:"Synthetic goal",targetMinor:50000,accountId:account,categoryId:category}),a("c","finance.goal.contribute",{goalId:ref("g"),amountMinor:20000,occurredOn:date})]);
  const goal=made.receipt.results[0].entityId!,entry=made.receipt.results[1].entityId!;
  const spent=await f.run([a("e","finance.transaction.create",{type:"expense",accountId:account,amountMinor:12000,occurredOn:date,description:"Synthetic expense",goalId:goal})]);const transaction=spent.receipt.results[0].entityId!;
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_goals WHERE id=?").get(goal)?.reserved_minor,8000);
  await assert.rejects(()=>f.engine.prepare([a("r","finance.goal.entry.revert",{id:entry})]));
  await f.run([a("u","finance.transaction.update_amount",{id:transaction,amountMinor:10000})]);
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_goals WHERE id=?").get(goal)?.reserved_minor,10000);
  await f.run([a("v","finance.transaction.void",{id:transaction,reason:"Synthetic void"})]);
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_goals WHERE id=?").get(goal)?.reserved_minor,20000);
  assert.equal(f.sqlite.prepare("SELECT used_minor FROM finance_goals WHERE id=?").get(goal)?.used_minor,0);
  await f.run([a("u","finance.goal.entry.update",{id:entry,amountMinor:18000}),a("r","finance.goal.entry.revert",{id:entry})]);
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_goals WHERE id=?").get(goal)?.reserved_minor,0);
 }finally{f.close();}
});

test("pago parcial, recurrencia y anulación restauran ocurrencia/reserva sin duplicar",async()=>{
 const f=domainFixture();try{
  const [account,,category,spaceId]=await setup(f);
  const made=await f.run([a("b","finance.budget.set",{month:"2026-11",categoryId:category,assignedMinor:30000,spaceId}),a("o","finance.obligation.create",{title:"Synthetic obligation",kind:"expense",expectedAmountMinor:10000,reservedMinor:10000,accountId:account,categoryId:category,nextDueDate:date,frequency:"monthly"})]);
  const obligation=made.receipt.results[1].entityId!;const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  const partial=await f.run([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:4000,occurredOn:date})]);
  assert.equal(f.sqlite.prepare("SELECT paid_minor FROM finance_obligation_occurrences WHERE id=?").get(occurrence)?.paid_minor,4000);
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_obligations WHERE id=?").get(obligation)?.reserved_minor,6000);
  await f.run([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:6000,occurredOn:date})]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.n,2);
  await assert.rejects(()=>f.engine.prepare([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1})]));
  await f.run([a("v","finance.transaction.void",{id:partial.receipt.results[0].entityId!,reason:"Synthetic void"})]);
  assert.equal(f.sqlite.prepare("SELECT paid_minor FROM finance_obligation_occurrences WHERE id=?").get(occurrence)?.paid_minor,6000);
 }finally{f.close();}
});

test("edición de pago variable conserva un cierre por encima del importe esperado",async()=>{
 const f=domainFixture();try{
  const [account,,category]=await setup(f);
  const made=await f.run([a("o","finance.obligation.create",{title:"Synthetic variable once",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:date,frequency:"once",expensePaymentMode:"variable"})]);
  const obligation=made.receipt.results[0].entityId!;
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  const paid=await f.run([a("pay","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1100,occurredOn:date})]);
  const transaction=paid.receipt.results[0].entityId!;
  await f.run([a("edit","finance.transaction.update_amount",{id:transaction,amountMinor:1100,paymentMethod:"transfer",counterpartyBank:"Synthetic Bank",transferMode:"same_bank"})]);
  const row=f.sqlite.prepare("SELECT amount_minor,payment_method,counterparty_bank,transfer_mode FROM finance_transactions WHERE id=?").get(transaction)!;
  assert.equal(row.amount_minor,1100);
  assert.equal(row.payment_method,"transfer");
  assert.equal(row.counterparty_bank,"Synthetic Bank");
  assert.equal(row.transfer_mode,"same_bank");
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=?").get(occurrence)?.n,1);
  const closed=f.sqlite.prepare("SELECT paid_minor,status FROM finance_obligation_occurrences WHERE id=?").get(occurrence)!;
  assert.equal(closed.paid_minor,1100);
  assert.equal(closed.status,"paid");
 }finally{f.close();}
});

test("edición de pago fijo conserva el límite del importe esperado",async()=>{
 const f=domainFixture();try{
  const [account,,category]=await setup(f);
  const made=await f.run([a("o","finance.obligation.create",{title:"Synthetic fixed once",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:date,frequency:"once",expensePaymentMode:"fixed"})]);
  const obligation=made.receipt.results[0].entityId!;
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  const paid=await f.run([a("pay","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1100,occurredOn:date})]);
  const transaction=paid.receipt.results[0].entityId!;
  await assert.rejects(()=>f.engine.prepare([a("edit","finance.transaction.update_amount",{id:transaction,amountMinor:1100,paymentMethod:"transfer",counterpartyBank:"Synthetic Bank",transferMode:"same_bank"})]),/El nuevo importe supera el saldo esperado de la obligación/);
  assert.equal(f.sqlite.prepare("SELECT payment_method FROM finance_transactions WHERE id=?").get(transaction)?.payment_method,"standard");
 }finally{f.close();}
});

test("la certeza se guarda como una clasificación independiente, sin reclasificar registros antiguos ni alterar cobros",async()=>{
 const f=domainFixture();try{
  const [account,,expenseCategory]=await setup(f);
  const categoryResult=await f.run([a("income-category","finance.category.create",{name:"Synthetic income category",kind:"income"})]);
  const incomeCategory=categoryResult.receipt.results[0].entityId!;
  const created=await f.run([a("income","finance.obligation.create",{title:"Synthetic variable income",concept:"Synthetic variable income",kind:"income",expectedAmountMinor:1001,accountId:account,categoryId:incomeCategory,frequency:"monthly",incomePaymentMode:"fixed",nextDueDate:date,incomeReliable:null})]);
  const obligation=created.receipt.results[0].entityId!;
  let stored=f.sqlite.prepare("SELECT income_reliable,income_payment_mode FROM finance_obligations WHERE id=?").get(obligation) as Record<string,unknown>;
  assert.deepEqual({...stored},{income_reliable:null,income_payment_mode:"fixed"},"New income may remain unclassified.");
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  const payment=await f.run([a("partial-income","finance.obligation.pay",{occurrenceId:occurrence,accountId:account,amountMinor:501,occurredOn:date})]);
  const transaction=payment.receipt.results[0].entityId!;
  const update=(incomeReliable:boolean|null)=>a("classify-income","finance.obligation.update",{
   id:obligation,title:"Synthetic variable income",concept:"Synthetic variable income",kind:"income",expectedAmountMinor:1001,
   reservedMinor:0,accountId:account,categoryId:incomeCategory,frequency:"monthly",incomePaymentMode:"variable",
   nextDueDate:date,incomeReliable,
  });
  await f.run([update(true)]);
  stored=f.sqlite.prepare("SELECT income_reliable,income_payment_mode FROM finance_obligations WHERE id=?").get(obligation) as Record<string,unknown>;
  assert.deepEqual({...stored},{income_reliable:1,income_payment_mode:"variable"},"The confidence field is independent of fixed or variable collection mode.");
  assert.deepEqual({...f.sqlite.prepare("SELECT paid_minor,status FROM finance_obligation_occurrences WHERE id=?").get(occurrence)},{paid_minor:501,status:"partial"});
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=?").get(occurrence)?.n,1);
  const audit=JSON.parse(String(f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_type='obligation' AND entity_id=? AND action='updated' ORDER BY occurred_at DESC LIMIT 1").get(obligation)?.metadata));
  assert.equal(audit.incomeReliable,true);

  await f.run([update(false)]);
  assert.equal(f.sqlite.prepare("SELECT income_reliable FROM finance_obligations WHERE id=?").get(obligation)?.income_reliable,0);
  await f.run([update(null)]);
  assert.equal(f.sqlite.prepare("SELECT income_reliable FROM finance_obligations WHERE id=?").get(obligation)?.income_reliable,null);
  assert.equal(f.sqlite.prepare("SELECT id FROM finance_transactions WHERE id=?").get(transaction)?.id,transaction);

  const expense=await f.run([a("expense", "finance.obligation.create",{title:"Synthetic expense",kind:"expense",expectedAmountMinor:500,reservedMinor:0,accountId:account,categoryId:expenseCategory,frequency:"once",nextDueDate:date,incomeReliable:true})]);
  assert.equal(f.sqlite.prepare("SELECT income_reliable FROM finance_obligations WHERE id=?").get(expense.receipt.results[0].entityId!)?.income_reliable,null,"Expenses never carry income certainty.");
 }finally{f.close();}
});

test("concurrencia de pagos confirma una sola propuesta y reintentos devuelven el recibo",async()=>{
 const f=domainFixture();try{
  const [account,,category]=await setup(f);
  await f.run([a("o","finance.obligation.create",{title:"Synthetic once",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:date,frequency:"once"})]);
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences").get()?.id);
  const plans=await Promise.all([f.engine.prepare([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1000})]),f.engine.prepare([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1000})])]);
  for(const p of plans){const c=await f.engine.requestApproval(p.proposalId);await f.engine.approve(p.proposalId,c.challenge,c.challenge);}
  const results=await Promise.allSettled(plans.map((p,i)=>f.engine.commit(p.proposalId,1,p.digest,`payment-${i}`)));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n,1);
  const index=results.findIndex(r=>r.status==="fulfilled"),p=plans[index];
  const repeated=await f.engine.commit(p.proposalId,1,p.digest,`payment-${index}`);assert.deepEqual(repeated,(results[index] as PromiseFulfilledResult<unknown>).value);
 }finally{f.close();}
});

test("importes fraccionarios, desbordamientos, cuentas ajenas y referencias inválidas no preparan",async()=>{
 const f=domainFixture();try{
  const [account]=await setup(f);
  for(const input of [{amountMinor:0},{amountMinor:1.5},{amountMinor:Number.MAX_SAFE_INTEGER},{amountMinor:100,accountId:"other-owner-account"},{amountMinor:100,taskId:"missing"}]) await assert.rejects(()=>f.engine.prepare([a("e","finance.transaction.create",Object.assign({type:"expense",accountId:account,occurredOn:date,description:"Synthetic invalid"},input))]));
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n,0);
 }finally{f.close();}
});

test("comisiones ACH se redondean en centavos y el reporte refleja la salida real",async()=>{
 const f=domainFixture();try{
  const [account,destination]=await setup(f);
  await f.run([a("s","finance.settings.update",{timezone:"America/Santo_Domingo",safetyBufferMinor:0,transferSameBankRateBps:0,transferAchRateBps:5,transferLbtrSurchargeMinor:100,transferBankFees:{}}),a("u","finance.account.update",{id:destination,name:"Synthetic foreign bank",type:"bank",bankName:"Another Synthetic Bank"})]);
  await f.run([a("t","finance.transaction.create",{type:"transfer",accountId:account,destinationAccountId:destination,amountMinor:12345,occurredOn:date,description:"Synthetic ACH",transferMode:"ach"})]);
  const tx=f.sqlite.prepare("SELECT * FROM finance_transactions").get()!;assert.equal(tx.fee_minor,6);
  const reads=createMcpReadService(f.database,actor);const report=await reads.getFinanceReport({group_by:"type",date_from:date,date_to:date}) as {summary:{netCashImpactMinor:number;feesMinor:number}};
  assert.equal(report.summary.netCashImpactMinor,-6);assert.equal(report.summary.feesMinor,6);
  const balances=await reads.listAccounts({as_of:date,limit:50}) as {items:Array<{balanceMinor:number}>};assert.equal(balances.items.reduce((s,r)=>s+r.balanceMinor,0),99994);
 }finally{f.close();}
});

test("presupuesto y obligación cubiertos no duplican compromisos; fallo del recibo revierte el pago entero",async()=>{
 const f=domainFixture();try{
  const [account,,category,spaceId]=await setup(f);
  await f.run([a("b","finance.budget.set",{month:"2026-11",categoryId:category,assignedMinor:10000,spaceId}),a("o","finance.obligation.create",{title:"Synthetic covered",kind:"expense",expectedAmountMinor:10000,reservedMinor:10000,categoryId:category,accountId:account,nextDueDate:date,frequency:"once",budgetCoverageScope:"general"})]);
  const reads=createMcpReadService(f.database,actor);const budget=await reads.getBudget({month:"2026-11"}) as {summary:{committedMinor:number}};assert.equal(budget.summary.committedMinor,10000);
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences").get()?.id);
  const p=await f.engine.prepare([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:10000,occurredOn:date})]);const c=await f.engine.requestApproval(p.proposalId);await f.engine.approve(p.proposalId,c.challenge,c.challenge);
  f.failWhen(sql=>sql.startsWith("INSERT INTO mcp_executions"));await assert.rejects(()=>f.engine.commit(p.proposalId,1,p.digest,"fail-payment"));
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n,0);assert.equal(f.sqlite.prepare("SELECT paid_minor FROM finance_obligation_occurrences").get()?.paid_minor,0);
  assert.equal(f.sqlite.prepare("SELECT reserved_minor FROM finance_obligations").get()?.reserved_minor,10000);
  f.failWhen(undefined);await f.engine.commit(p.proposalId,1,p.digest,"fail-payment");
  const after=await reads.getBudget({month:"2026-11"}) as {summary:{committedMinor:number}};assert.equal(after.summary.committedMinor,0);
 }finally{f.close();}
});

test("UI y MCP comparten remanente por concepto después de un pago parcial sintético",async()=>{
 const f=domainFixture();try{
  const [account,,category,spaceId]=await setup(f);
  const testDate=dateInTimeZone(new Date(),"America/Santo_Domingo");
  const month=testDate.slice(0,7);
  const concept=await f.run([a("concept","finance.concept.create",{concept:"Synthetic household utility",categoryIds:[category]})]);
  const conceptId=concept.receipt.results[0].entityId!;
  const created=await f.run([
   a("budget","finance.budget.addition.create",{month,categoryId:category,conceptId,assignedMinor:10000,spaceId}),
   a("obligation","finance.obligation.create",{title:"Synthetic utility obligation",concept:"Synthetic utility obligation",conceptId,kind:"expense",expectedAmountMinor:8000,reservedMinor:0,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:testDate}),
  ]);
  const obligationId=created.receipt.results[1].entityId!;
  const occurrenceId=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligationId)?.id);
  await runWithDomainDatabase(f.database,()=>v2Action(actor.userId,{action:"finance.obligation.pay",occurrenceId,amountMinor:3000,occurredOn:testDate,conceptId}));
  const ui=await runWithDomainDatabase(f.database,()=>v2StateFor(actor.userId));
  const uiRow=ui.finance.budgets.find((row)=>row.month===month&&row.categoryId===category)!;
  const mcp=await createMcpReadService(f.database,actor).getBudget({month,limit:20}) as {items:Array<Record<string,unknown>>;summary:Record<string,unknown>};
  const mcpRow=mcp.items.find((row)=>row.categoryId===category)!;
  for(const field of ["effectiveAssignedMinor","spentMinor","remainingMinor","netRemainingMinor","excessMinor","taskRemainderMinor","obligationCoveredRemainingMinor","obligationUncoveredRemainingMinor","freeRemainderMinor"] as const){
   assert.equal(mcpRow[field],uiRow[field],`UI and MCP must share ${field}.`);
  }
  assert.equal(uiRow.effectiveAssignedMinor,10000);
  assert.equal(uiRow.spentMinor,3000);
  assert.equal(uiRow.obligationCoveredRemainingMinor,5000);
  assert.equal(uiRow.freeRemainderMinor,2000);
  assert.equal(uiRow.remainingMinor,7000);
  assert.equal(mcp.summary.obligationCoverageMinor,ui.finance.summary.obligationCoverageMinor);
  assert.equal(mcp.summary.obligationUncoveredMinor,ui.finance.summary.obligationUncoveredMinor);
  assert.equal(mcp.summary.committedMinor,ui.finance.summary.committedMinor);
  assert.equal(f.sqlite.prepare("SELECT obligation_coverage_snapshot FROM finance_transactions WHERE obligation_occurrence_id=?").get(occurrenceId)?.obligation_coverage_snapshot,"specific");
  const day=await createMcpReadService(f.database,actor).getFinancialDayProjection({date:testDate,detail_limit:50}) as {metrics:{committedMinor:number};commitments:{categories:{items:Array<Record<string,unknown>>}}};
  const dayRow=day.commitments.categories.items.find(row=>row.categoryId===category)!;
  assert.equal(dayRow.remainingMinor,uiRow.remainingMinor,"La proyección conserva concepto, espacio y cobertura del pago.");
  assert.equal(day.metrics.committedMinor,ui.finance.summary.committedMinor);

 }finally{f.close();}
});

test("obligaciones guardan clasificación o elegibilidad general explícita y rechazan relaciones contradictorias", async () => {
 const f=domainFixture();try{
  const [account,,category,spaceId]=await setup(f);
  const madeConcept=await f.run([a("concept","finance.concept.create",{concept:"Synthetic classified obligation",categoryIds:[category]})]);
  const conceptId=madeConcept.receipt.results[0].entityId!;
  const otherCategoryResult=await f.run([a("other-category","finance.category.create",{name:"Synthetic other category",kind:"expense"})]);
  const otherCategory=otherCategoryResult.receipt.results[0].entityId!;
  const otherConceptResult=await f.run([a("other-concept","finance.concept.create",{concept:"Synthetic other-category concept",categoryIds:[otherCategory]})]);
  const otherConcept=otherConceptResult.receipt.results[0].entityId!;
  const dateValue="2026-11-25";
  const made=await f.run([
   a("general","finance.obligation.create",{title:"Synthetic general obligation",kind:"expense",expectedAmountMinor:5000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,budgetCoverageScope:"general"}),
   a("specific","finance.obligation.create",{title:"Synthetic classified obligation",kind:"expense",expectedAmountMinor:7000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,conceptId}),
   a("additional","finance.obligation.create",{title:"Synthetic additional obligation",kind:"expense",expectedAmountMinor:3000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,conceptId,budgetCoverageScope:"additional"}),
  ]);
  const generalId=made.receipt.results[0].entityId!;
  const specificId=made.receipt.results[1].entityId!;
  const additionalId=made.receipt.results[2].entityId!;
  assert.deepEqual({...f.sqlite.prepare("SELECT concept_id,budget_coverage_scope FROM finance_obligations WHERE id=? AND owner_id=?").get(generalId,actor.userId)},{concept_id:null,budget_coverage_scope:"general"});
  assert.deepEqual({...f.sqlite.prepare("SELECT concept_id,budget_coverage_scope FROM finance_obligations WHERE id=? AND owner_id=?").get(specificId,actor.userId)},{concept_id:conceptId,budget_coverage_scope:null});
  assert.deepEqual({...f.sqlite.prepare("SELECT concept_id,budget_coverage_scope,covered_by_budget FROM finance_obligations WHERE id=? AND owner_id=?").get(additionalId,actor.userId)},{concept_id:conceptId,budget_coverage_scope:"additional",covered_by_budget:0});
  const additionalRead=await createMcpReadService(f.database,actor).getObligation({obligation_id:additionalId}) as {obligation:{budgetCoverageScope:string}};
  assert.equal(additionalRead.obligation.budgetCoverageScope,"additional");

  const before=f.sqlite.prepare("SELECT COUNT(*) AS count FROM finance_obligations WHERE owner_id=?").get(actor.userId)?.count;
  await assert.rejects(()=>f.engine.prepare([a("wrong-category","finance.obligation.create",{title:"Synthetic invalid category relation",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,conceptId:otherConcept})]));
  await assert.rejects(()=>f.engine.prepare([a("income-scope","finance.obligation.create",{title:"Synthetic invalid income scope",kind:"income",expectedAmountMinor:1000,accountId:account,categoryId:"",spaceId,frequency:"once",nextDueDate:dateValue,budgetCoverageScope:"general"})]));
  await assert.rejects(
   ()=>f.engine.prepare([a("conflict","finance.obligation.create",{title:"Synthetic conflicting obligation",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,conceptId,budgetCoverageScope:"general"})]),
   (error)=>String((error as {code?:string}).code||"")==="obligation_coverage_scope_conflict",
  );
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM finance_obligations WHERE owner_id=?").get(actor.userId)?.count,before);

  await f.run([a("classify","finance.obligation.update",{id:generalId,title:"Synthetic general obligation",kind:"expense",expectedAmountMinor:5000,accountId:account,categoryId:category,spaceId,frequency:"once",nextDueDate:dateValue,conceptId,budgetCoverageScope:null})]);
  assert.deepEqual({...f.sqlite.prepare("SELECT concept_id,budget_coverage_scope FROM finance_obligations WHERE id=? AND owner_id=?").get(generalId,actor.userId)},{concept_id:conceptId,budget_coverage_scope:null});
 }finally{f.close();}
});

test("actualización de catálogos/presupuestos/metas y movimientos de tarea conserva la paridad",async()=>{
 const f=domainFixture();try{
  const [,zero,category,spaceId]=await setup(f);
  const concept=await f.run([a("concept","finance.concept.create",{concept:"Synthetic addition",categoryIds:[category]})]);
  const initial=await f.run([a("b","finance.budget.addition.create",{month:"2026-11",categoryId:category,conceptId:concept.receipt.results[0].entityId!,assignedMinor:1000,spaceId}),a("g","finance.goal.create",{title:"Synthetic goal",targetMinor:10000,categoryId:category,accountId:zero}),a("t","task.create",{title:"Synthetic task"}),a("m","task.movement.create",{taskId:ref("t"),amountMinor:123,description:"Synthetic legacy"})]);
  const [budget,goal,,movement]=initial.receipt.results.map(r=>r.entityId!);
  await f.run([a("c","finance.category.update",{id:category,name:"Synthetic revised category",kind:"expense",color:"#112233"}),a("b","finance.budget.update",{id:budget,month:"2026-12",categoryId:category,assignedMinor:2000,concept:"Synthetic revised",allocationType:"additional"}),a("g","finance.goal.update",{id:goal,title:"Synthetic revised goal",targetMinor:20000,categoryId:category}),a("a","finance.account.archive",{id:zero})]);
  assert.equal(f.sqlite.prepare("SELECT month FROM finance_budgets WHERE id=?").get(budget)?.month,"2026-12");
  assert.equal(f.sqlite.prepare("SELECT archived FROM finance_accounts WHERE id=?").get(zero)?.archived,1);
  await assert.rejects(()=>f.engine.prepare([a("c","finance.category.delete",{id:category})]));
  await f.run([a("b","finance.budget.delete",{id:budget}),a("m","task.movement.delete",{id:movement})]);
  const temp=await f.run([a("c","finance.category.create",{name:"Synthetic unused",kind:"expense"})]);
  await f.run([a("d","finance.category.delete",{id:temp.receipt.results[0].entityId!})]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM home_movements").get()?.n,0);
 }finally{f.close();}
});

test("asignar el espacio a una tarea recalcula la revisión de su presupuesto vinculado",async()=>{
 const f=domainFixture();try{
  const [, ,category,spaceId]=await setup(f);
  const madeConcept=await f.run([a("concept","finance.concept.create",{concept:"Synthetic task allocation",categoryIds:[category]})]);
  const conceptId=madeConcept.receipt.results[0].entityId!;
  const madeTask=await f.run([a("task","task.create",{title:"Synthetic forecast",scheduledDate:date,estimatedExpenseMinor:1000,expenseCategoryId:category,expenseConceptId:conceptId,financeSpaceId:spaceId})]);
  const taskId=madeTask.receipt.results[0].entityId!;
  const madeBudget=await f.run([a("budget","finance.budget.addition.create",{month:date.slice(0,7),categoryId:category,conceptId,assignedMinor:1000,spaceId})]);
  const budgetId=madeBudget.receipt.results[0].entityId!;
  f.sqlite.prepare("INSERT INTO finance_task_budget_allocations (id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
   .run(crypto.randomUUID(),actor.userId,taskId,budgetId,1000,new Date().toISOString(),new Date().toISOString());
  f.sqlite.prepare("UPDATE home_tasks SET finance_space_id=NULL,expense_adjustment_pending=1 WHERE id=?").run(taskId);
  await f.run([a("assign","finance.space.assign_task",{id:taskId,spaceId})]);
  const stored=f.sqlite.prepare("SELECT finance_space_id,expense_adjustment_pending FROM home_tasks WHERE id=?").get(taskId) as {finance_space_id:string|null;expense_adjustment_pending:number};
  assert.equal(stored.finance_space_id,spaceId);
  assert.equal(stored.expense_adjustment_pending,0);
 }finally{f.close();}
});

test("obligación de ingreso se actualiza y registra cobro sin reserva de gasto",async()=>{
 const f=domainFixture();try{
  const [account]=await setup(f);const made=await f.run([a("o","finance.obligation.create",{title:"Synthetic income",kind:"income",expectedAmountMinor:1000,frequency:"once",nextDueDate:date,accountId:account})]);const obligation=made.receipt.results[0].entityId!;
  await f.run([a("u","finance.obligation.update",{id:obligation,title:"Synthetic updated income",kind:"income",expectedAmountMinor:1200,frequency:"once",nextDueDate:date,accountId:account})]);
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  await f.run([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:1200})]);
  assert.equal(f.sqlite.prepare("SELECT type,amount_minor FROM finance_transactions").get()?.type,"income");
  const budget=await createMcpReadService(f.database,actor).getBudget({month:"2026-11"}) as {summary:{incomeReceivedMinor:number;incomeRemainingMinor:number}};assert.equal(budget.summary.incomeReceivedMinor,1200);assert.equal(budget.summary.incomeRemainingMinor,0);
 }finally{f.close();}
});


test("detener desde el mes vigente conserva pagos y reactivar reutiliza la ocurrencia parcial",async()=>{
 const f=domainFixture();try{
  const currentDate=dateInTimeZone(new Date(),"America/Santo_Domingo"),currentMonth=currentDate.slice(0,7);const [account,,category]=await setup(f);
  const made=await f.run([a("o","finance.obligation.create",{title:"Synthetic stoppable",kind:"expense",expectedAmountMinor:1000,reservedMinor:0,accountId:account,categoryId:category,nextDueDate:currentDate,frequency:"monthly"})]);const obligation=made.receipt.results[0].entityId!;
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id);
  const payment=await f.run([a("p","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:250,occurredOn:currentDate})]);const transaction=payment.receipt.results[0].entityId!;
  await f.run([a("s","finance.obligation.stop",{id:obligation,effectiveMonth:currentMonth})]);
  assert.equal(f.sqlite.prepare("SELECT status FROM finance_obligation_occurrences WHERE id=?").get(occurrence)?.status,"cancelled");
  assert.equal(f.sqlite.prepare("SELECT status,amount_minor FROM finance_transactions WHERE id=?").get(transaction)?.status,"confirmed");
  await f.run([a("r","finance.obligation.reactivate",{id:obligation,nextDueDate:currentDate})]);
  const restored=f.sqlite.prepare("SELECT id,status,paid_minor FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,currentDate);
  assert.equal(restored?.id,occurrence);assert.equal(restored?.status,"partial");assert.equal(restored?.paid_minor,250);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=? AND status='confirmed'").get(occurrence)?.n,1);
  assert.equal(f.sqlite.prepare("SELECT id FROM finance_obligations WHERE id=? AND active=1 AND stopped_from_month IS NULL").get(obligation)?.id,obligation);
 }finally{f.close();}
});

test("detención desde el mes siguiente deja abierto el mes actual y no crea vencimientos duplicados",async()=>{
 const f=domainFixture();try{
  const currentDate=dateInTimeZone(new Date(),"America/Santo_Domingo"),currentMonth=currentDate.slice(0,7),nextMonth=nextRecurringDate(`${currentMonth}-01`,"monthly").slice(0,7);const [account,,category]=await setup(f);
  const made=await f.run([a("o","finance.obligation.create",{title:"Synthetic next-month stop",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:currentDate,frequency:"monthly"})]);const obligation=made.receipt.results[0].entityId!;
  await f.run([a("s","finance.obligation.stop",{id:obligation,effectiveMonth:nextMonth})]);
  assert.equal(f.sqlite.prepare("SELECT status FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,currentDate)?.status,"pending");
  const nextDate=nextRecurringDate(currentDate,"monthly");
  await f.run([a("p","finance.obligation.pay",{occurrenceId:String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,currentDate)?.id),amountMinor:1000,occurredOn:currentDate})]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date>=? AND status!='cancelled'").get(obligation,`${nextMonth}-01`)?.n,0);
  await f.run([a("r","finance.obligation.reactivate",{id:obligation,nextDueDate:nextDate})]);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,nextDate)?.n,1);
 }finally{f.close();}
});

test("reactivar aplica los campos revisados, los expone en la propuesta y conserva pagos anteriores",async()=>{
 const f=domainFixture();try{
  const currentDate=dateInTimeZone(new Date(),"America/Santo_Domingo"),currentMonth=currentDate.slice(0,7),currentDay=currentDate.slice(8,10),previousMonthStart=new Date(`${currentMonth}-01T00:00:00.000Z`);previousMonthStart.setUTCMonth(previousMonthStart.getUTCMonth()-1);const firstDay=`${previousMonthStart.toISOString().slice(0,7)}-${currentDay==="15"?"14":"15"}`,cancelledDueDate=nextRecurringDate(firstDay,"monthly"),nextMonth=cancelledDueDate.slice(0,7);
  const space=await f.run([a("space","finance.space.create",{name:"Synthetic space"})]);
  const spaceId=space.receipt.results[0].entityId!;
  const setupResult=await f.run([a("account-a","finance.account.create",{name:"Synthetic reactivation A",type:"bank",bankName:"Synthetic Bank A",openingBalanceMinor:100000,openingBalanceDate:firstDay,spaceId}),a("account-b","finance.account.create",{name:"Synthetic reactivation B",type:"bank",bankName:"Synthetic Bank B",openingBalanceMinor:0,openingBalanceDate:firstDay,spaceId}),a("category-a","finance.category.create",{name:"Synthetic reactivation category A",kind:"expense"}),a("category-b","finance.category.create",{name:"Synthetic reactivation category B",kind:"expense"})]);
  const [accountA,accountB,categoryA,categoryB]=setupResult.receipt.results.map((result)=>result.entityId!);
  const made=await f.run([a("obligation","finance.obligation.create",{title:"Synthetic original obligation",concept:"Original concept",kind:"expense",expectedAmountMinor:1000,reservedMinor:0,accountId:accountA,categoryId:categoryA,spaceId,frequency:"monthly",nextDueDate:firstDay,incomePaymentMode:"fixed",expensePaymentMode:"fixed"})]);
  const obligation=made.receipt.results[0].entityId!;
  const firstOccurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,firstDay)?.id);
  const oldPayment=await f.run([a("old-payment","finance.obligation.pay",{occurrenceId:firstOccurrence,amountMinor:1000,occurredOn:firstDay})]);
  const oldTransaction=oldPayment.receipt.results[0].entityId!;
  await f.run([a("stop","finance.obligation.stop",{id:obligation,effectiveMonth:nextMonth})]);
  const cancelled=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=? AND status='cancelled'").get(obligation,cancelledDueDate)?.id);
  const requested={title:"Synthetic revised obligation",concept:"Revised concept",kind:"expense",expectedAmountMinor:2500,reservedMinor:500,accountId:accountB,categoryId:categoryB,frequency:"yearly",nextDueDate:currentDate,incomePaymentMode:"variable",expensePaymentMode:"variable"};
  const reactivated=await f.run([a("reactivate","finance.obligation.reactivate",{id:obligation,...requested})]);
  assert.deepEqual(reactivated.plan.payload.actions[0]?.input,{id:obligation,...requested});
  const stored=f.sqlite.prepare("SELECT title,concept,kind,expected_amount_minor,reserved_minor,account_id,category_id,frequency,income_payment_mode,expense_payment_mode,next_due_date,active,stopped_from_month FROM finance_obligations WHERE id=?").get(obligation) as Record<string,unknown>;
  assert.deepEqual({...stored},{title:requested.title,concept:requested.concept,kind:requested.kind,expected_amount_minor:requested.expectedAmountMinor,reserved_minor:requested.reservedMinor,account_id:accountB,category_id:categoryB,frequency:requested.frequency,income_payment_mode:requested.incomePaymentMode,expense_payment_mode:requested.expensePaymentMode,next_due_date:currentDate,active:1,stopped_from_month:null});
  assert.equal(f.sqlite.prepare("SELECT status,expected_minor FROM finance_obligation_occurrences WHERE id=?").get(firstOccurrence)?.status,"paid");
  assert.equal(f.sqlite.prepare("SELECT status,expected_minor FROM finance_obligation_occurrences WHERE id=?").get(cancelled)?.status,"cancelled");
  assert.equal(f.sqlite.prepare("SELECT amount_minor,status FROM finance_transactions WHERE id=?").get(oldTransaction)?.amount_minor,1000);
  const resumed=f.sqlite.prepare("SELECT id,status,expected_minor FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,currentDate) as {id:string;status:string;expected_minor:number};
  assert.equal(resumed.status,"pending");assert.equal(resumed.expected_minor,2500);
  await f.run([a("new-payment","finance.obligation.pay",{occurrenceId:resumed.id,amountMinor:2500,occurredOn:currentDate})]);
  const followingDate=nextRecurringDate(currentDate,"yearly");
  const following=f.sqlite.prepare("SELECT due_date,expected_minor,status FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,followingDate);
  assert.deepEqual({...following},{due_date:followingDate,expected_minor:2500,status:"pending"});
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,currentDate)?.n,1);
 }finally{f.close();}
});

test("reactivar rechaza una fecha distinta mientras hay un vencimiento pendiente y no cambia datos",async()=>{
 const f=domainFixture();try{
  const currentDate=dateInTimeZone(new Date(),"America/Santo_Domingo"),currentMonth=currentDate.slice(0,7),nextMonth=nextRecurringDate(`${currentMonth}-01`,"monthly").slice(0,7);const [account,,category]=await setup(f);
  const made=await f.run([a("obligation","finance.obligation.create",{title:"Synthetic pending reactivation",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:currentDate,frequency:"monthly"})]);const obligation=made.receipt.results[0].entityId!;
  await f.run([a("stop","finance.obligation.stop",{id:obligation,effectiveMonth:nextMonth})]);
  const beforeOccurrence=f.sqlite.prepare("SELECT id,due_date,status,expected_minor,paid_minor FROM finance_obligation_occurrences WHERE obligation_id=? AND status='pending'").get(obligation) as {id:string;due_date:string;status:string;expected_minor:number;paid_minor:number};
  const beforeObligation=f.sqlite.prepare("SELECT title,expected_amount_minor,next_due_date,active,stopped_from_month FROM finance_obligations WHERE id=?").get(obligation);
  const auditCount=(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id=? AND entity_type='obligation' AND entity_id=?").get(actor.userId,obligation) as {n:number}).n;
  const requestedDate=nextRecurringDate(currentDate,"monthly");
  await assert.rejects(()=>f.engine.prepare([a("reactivate","finance.obligation.reactivate",{id:obligation,nextDueDate:requestedDate})]),/Hay un vencimiento pendiente/);
  assert.deepEqual(f.sqlite.prepare("SELECT id,due_date,status,expected_minor,paid_minor FROM finance_obligation_occurrences WHERE id=?").get(beforeOccurrence.id),beforeOccurrence);
  assert.deepEqual(f.sqlite.prepare("SELECT title,expected_amount_minor,next_due_date,active,stopped_from_month FROM finance_obligations WHERE id=?").get(obligation),beforeObligation);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=? AND due_date=?").get(obligation,requestedDate)?.n,0);
  assert.equal((f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id=? AND entity_type='obligation' AND entity_id=?").get(actor.userId,obligation) as {n:number}).n,auditCount);
 }finally{f.close();}
});

test("modalidades fijas y variables conservan el histórico y exigen decisión para faltante variable",async()=>{
 const f=domainFixture();try{
  const [account,,category]=await setup(f);
  const made=await f.run([a("fixed","finance.obligation.create",{title:"Synthetic fixed",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:date,frequency:"monthly",expensePaymentMode:"fixed"}),a("variable","finance.obligation.create",{title:"Synthetic variable",kind:"expense",expectedAmountMinor:1000,accountId:account,categoryId:category,nextDueDate:date,frequency:"monthly",expensePaymentMode:"variable"})]);
  const fixed=made.receipt.results[0].entityId!,variable=made.receipt.results[1].entityId!;
  const fixedOccurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(fixed)?.id),variableOccurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(variable)?.id);
  await f.run([a("partial","finance.obligation.pay",{occurrenceId:fixedOccurrence,amountMinor:400,occurredOn:date})]);
  assert.equal(f.sqlite.prepare("SELECT status FROM finance_obligation_occurrences WHERE id=?").get(fixedOccurrence)?.status,"partial");
  const variableBefore=f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=?").get(variableOccurrence)?.n;
  await assert.rejects(()=>f.engine.prepare([a("needs-choice","finance.obligation.pay",{occurrenceId:variableOccurrence,amountMinor:400,occurredOn:date})]),/Indica explícitamente/);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=?").get(variableOccurrence)?.n,variableBefore);
  await f.run([a("close-shortfall","finance.obligation.pay",{occurrenceId:variableOccurrence,amountMinor:400,occurredOn:date,keepShortfall:false})]);
  assert.equal(f.sqlite.prepare("SELECT status,paid_minor FROM finance_obligation_occurrences WHERE id=?").get(variableOccurrence)?.status,"paid");
  const oldExpected=f.sqlite.prepare("SELECT expected_minor FROM finance_obligation_occurrences WHERE id=?").get(variableOccurrence)?.expected_minor;
  await f.run([a("edit-mode","finance.obligation.update",{id:variable,title:"Synthetic variable edited",kind:"expense",expectedAmountMinor:2000,accountId:account,categoryId:category,nextDueDate:date,frequency:"monthly",expensePaymentMode:"fixed"})]);
  assert.equal(f.sqlite.prepare("SELECT expected_minor FROM finance_obligation_occurrences WHERE id=?").get(variableOccurrence)?.expected_minor,oldExpected);
  assert.equal(f.sqlite.prepare("SELECT amount_minor FROM finance_transactions WHERE obligation_occurrence_id=? AND status='confirmed'").get(variableOccurrence)?.amount_minor,400);
  assert.equal(f.sqlite.prepare("SELECT expected_minor FROM finance_obligation_occurrences WHERE obligation_id=? AND status='pending'").get(variable)?.expected_minor,2000);
 }finally{f.close();}
});

test("el presupuesto muestra modalidad variable, previsto/recibido y faltante sin contar lo previsto como cobrado",async()=>{
 const f=domainFixture();try{
  const currentDate=dateInTimeZone(new Date(),"America/Santo_Domingo"),[account]=await setup(f);
  const made=await f.run([a("income","finance.obligation.create",{title:"Synthetic variable income",kind:"income",expectedAmountMinor:10000,accountId:account,nextDueDate:currentDate,frequency:"monthly",incomePaymentMode:"variable"})]);const obligation=made.receipt.results[0].entityId!;
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation)?.id),reads=createMcpReadService(f.database,actor);
  let budget=await reads.getBudget({month:currentDate.slice(0,7)}) as {summary:{incomeExpectedMinor:number;incomeReceivedMinor:number;incomeRemainingMinor:number};incomeRows:Array<{paymentMode:string;expectedMinor:number;receivedMinor:number;remainingMinor:number;status:string}>};
  assert.equal(budget.incomeRows[0].paymentMode,"variable");assert.equal(budget.incomeRows[0].expectedMinor,10000);assert.equal(budget.incomeRows[0].receivedMinor,0);assert.equal(budget.incomeRows[0].remainingMinor,10000);assert.equal(budget.summary.incomeReceivedMinor,0);
  await f.run([a("partial","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:4000,occurredOn:currentDate,keepShortfall:true})]);
  budget=await reads.getBudget({month:currentDate.slice(0,7)}) as typeof budget;
  assert.equal(budget.incomeRows[0].status,"partial");assert.equal(budget.incomeRows[0].receivedMinor,4000);assert.equal(budget.incomeRows[0].remainingMinor,6000);assert.equal(budget.summary.incomeReceivedMinor,4000);assert.equal(budget.summary.incomeRemainingMinor,6000);
 }finally{f.close();}
});

test("obligaciones únicas pagadas conservan asignación y ejecución histórica por MCP y servicio usado por UI",async()=>{
 const f=domainFixture();try{
  const [account,,category,spaceId]=await setup(f);
  const made=await f.run([
   a("fixed-once","finance.obligation.create",{title:"Synthetic fixed one-time",kind:"expense",expectedAmountMinor:100000,reservedMinor:0,accountId:account,categoryId:category,nextDueDate:date,frequency:"once",expensePaymentMode:"fixed",spaceId}),
   a("variable-once","finance.obligation.create",{title:"Synthetic variable one-time",kind:"expense",expectedAmountMinor:80000,reservedMinor:0,accountId:account,categoryId:category,nextDueDate:date,frequency:"once",expensePaymentMode:"variable",spaceId}),
  ]);
  const fixedId=made.receipt.results[0].entityId!,variableId=made.receipt.results[1].entityId!;
  const fixedOccurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(fixedId)?.id);
  const variableOccurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(variableId)?.id);
  const reads=createMcpReadService(f.database,actor,()=>new Date(`${date}T12:00:00.000Z`));
  const before=await reads.getBudget({month:"2026-11",space_id:spaceId,limit:50}) as {summary:{expenseBudgetedMinor:number;expenseActualMinor:number};items:Array<{categoryId:string;effectiveAssignedMinor:number;spentMinor:number;remainingMinor:number}>};
  assert.equal(before.summary.expenseBudgetedMinor,180000);
  assert.equal(before.items.find((row)=>row.categoryId===category)?.remainingMinor,180000);

  // This is the authenticated MCP proposal path.
  await f.run([a("pay-fixed","finance.obligation.pay",{occurrenceId:fixedOccurrence,amountMinor:100000,occurredOn:date})]);
  // The UI action adapter delegates to the same v2 domain service.
  await runWithDomainDatabase(f.database,()=>v2Action(actor.userId,{action:"finance.obligation.pay",occurrenceId:variableOccurrence,amountMinor:80000,occurredOn:date}),()=>new Date(`${date}T12:00:00.000Z`));

  const after=await reads.getBudget({month:"2026-11",space_id:spaceId,limit:50}) as {summary:{expenseBudgetedMinor:number;expenseActualMinor:number;obligationReservedMinor:number;committedMinor:number};items:Array<{categoryId:string;effectiveAssignedMinor:number;spentMinor:number;remainingMinor:number}>};
  assert.equal(after.summary.expenseBudgetedMinor,180000);
  assert.equal(after.summary.expenseActualMinor,180000);
  assert.equal(after.summary.obligationReservedMinor,0);
  assert.equal(after.summary.committedMinor,0);
  const paidCategory=after.items.find((row)=>row.categoryId===category)!;
  assert.equal(paidCategory.effectiveAssignedMinor,180000);
  assert.equal(paidCategory.spentMinor,180000);
  assert.equal(paidCategory.remainingMinor,0);
  assert.equal(f.sqlite.prepare("SELECT active FROM finance_obligations WHERE id=?").get(fixedId)?.active,0);
  assert.equal(f.sqlite.prepare("SELECT active FROM finance_obligations WHERE id=?").get(variableId)?.active,0);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=?").get(fixedId)?.n,1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_obligation_occurrences WHERE obligation_id=?").get(variableId)?.n,1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id IN (?,?) AND status='confirmed'").get(fixedOccurrence,variableOccurrence)?.n,2);
 }finally{f.close();}
});

test("excepciones ACH resuelven banco de origen por nombre, conservan cero y aplican paridad a cuentas, obligaciones y ediciones",async()=>{
 const f=domainFixture();try{
  const [account,destination,category,spaceId]=await setup(f);
  const banks=await f.run([a("bank-a","finance.bank.create",{displayName:"Banco A"}),a("bank-b","finance.bank.create",{displayName:"Banco B"}),a("bank-c","finance.bank.create",{displayName:"Banco C"})]);
  const bankA=banks.receipt.results[0].entityId!,bankB=banks.receipt.results[1].entityId!,bankC=banks.receipt.results[2].entityId!;
  // These legacy-style accounts intentionally have no bank_id; their names still identify catalog banks.
  f.sqlite.prepare("UPDATE finance_accounts SET bank_name=? WHERE id=?").run("Banco Á",account);
  f.sqlite.prepare("UPDATE finance_accounts SET bank_name=? WHERE id=?").run("BANCO B",destination);
  const newSpace=await f.run([a("space-b","finance.space.create",{name:"Synthetic second space"})]);
  const spaceB=newSpace.receipt.results[0].entityId!;
  const secondAccount=await f.run([a("account-b-space","finance.account.create",{name:"Synthetic destination in second space",type:"bank",bankName:"Banco B",openingBalanceMinor:0,openingBalanceDate:date,spaceId:spaceB})]);
  const crossSpaceDestination=secondAccount.receipt.results[0].entityId!;
  await f.run([a("global-fees","finance.settings.update",{timezone:"America/Santo_Domingo",safetyBufferMinor:0,transferSameBankRateBps:0,transferAchRateBps:5,transferLbtrSurchargeMinor:10000,transferBankFees:{}})]);

  // A fee change and an ACH expense in one proposal prove staging sees the new bank profile.
  const samePlan=await f.run([
   a("profile-a","finance.bank.fees.update",{id:bankA,sameBankRateBps:0,defaultAchRateBps:10,defaultLbtrSurchargeMinor:300,destinations:[{bankId:bankB,achRateBps:20,lbtrSurchargeMinor:1000},{bankId:bankC,achRateBps:0,lbtrSurchargeMinor:0}]}),
   a("external-b","finance.transaction.create",{type:"expense",accountId:account,amountMinor:100000,occurredOn:date,categoryId:category,description:"Synthetic external ACH",paymentMethod:"transfer",counterpartyBank:"bAnCo B",transferMode:"ach"}),
  ]);
  const externalId=samePlan.receipt.results[1].entityId!;
  let external=f.sqlite.prepare("SELECT fee_minor,source_bank_id_snapshot,destination_bank_id_snapshot,transfer_fee_rate_bps_snapshot FROM finance_transactions WHERE id=?").get(externalId)!;
  assert.deepEqual({...external},{fee_minor:200,source_bank_id_snapshot:bankA,destination_bank_id_snapshot:bankB,transfer_fee_rate_bps_snapshot:20});

  const zero=await f.run([a("external-zero","finance.transaction.create",{type:"expense",accountId:account,amountMinor:100000,occurredOn:date,categoryId:category,description:"Synthetic explicit-zero ACH",paymentMethod:"transfer",counterpartyBank:"Banco C",transferMode:"ach"})]);
  assert.equal(f.sqlite.prepare("SELECT fee_minor,transfer_fee_rate_bps_snapshot FROM finance_transactions WHERE id=?").get(zero.receipt.results[0].entityId!)?.fee_minor,0);
  assert.equal(f.sqlite.prepare("SELECT transfer_fee_rate_bps_snapshot FROM finance_transactions WHERE id=?").get(zero.receipt.results[0].entityId!)?.transfer_fee_rate_bps_snapshot,0);

  // The UI route delegates directly to this same domain action.
  const sourceDefault=await runWithDomainDatabase(f.database,()=>v2Action(actor.userId,{action:"finance.transaction.create",type:"expense",accountId:account,amountMinor:100000,occurredOn:date,categoryId:category,description:"Synthetic default ACH",paymentMethod:"transfer",counterpartyBank:"Banco sin excepción",transferMode:"ach"}),()=>new Date(`${date}T12:00:00.000Z`)) as {id:string};
  assert.equal(f.sqlite.prepare("SELECT fee_minor FROM finance_transactions WHERE id=?").get(sourceDefault.id)?.fee_minor,100);

  const sameSpaceTransfer=await f.run([a("own-same-space","finance.transaction.create",{type:"transfer",accountId:account,destinationAccountId:destination,amountMinor:100000,occurredOn:date,description:"Synthetic internal ACH in same space",transferMode:"ach"})]);
  assert.equal(f.sqlite.prepare("SELECT fee_minor FROM finance_transactions WHERE id=?").get(sameSpaceTransfer.receipt.results[0].entityId!)?.fee_minor,200);

  const crossTransfer=await f.run([a("own-cross-space","finance.transaction.create",{type:"transfer",accountId:account,destinationAccountId:crossSpaceDestination,amountMinor:100000,occurredOn:date,description:"Synthetic internal ACH across spaces",transferMode:"ach"})]);
  const transferId=crossTransfer.receipt.results[0].entityId!;
  const own=f.sqlite.prepare("SELECT type,amount_minor,fee_minor,category_id,source_bank_id_snapshot,destination_bank_id_snapshot FROM finance_transactions WHERE id=?").get(transferId)!;
  assert.equal(own.type,"transfer");assert.equal(own.amount_minor,100000);assert.equal(own.fee_minor,200);assert.ok(own.category_id,"the fee is classified as a bank-commission expense");assert.equal(own.source_bank_id_snapshot,bankA);assert.equal(own.destination_bank_id_snapshot,bankB);

  const obligation=await f.run([a("obligation","finance.obligation.create",{title:"Synthetic transfer-paid obligation",kind:"expense",expectedAmountMinor:100000,accountId:account,categoryId:category,nextDueDate:date,frequency:"once",expensePaymentMode:"fixed",spaceId})]);
  const occurrence=String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(obligation.receipt.results[0].entityId!)?.id);
  const obligationPay=await f.run([a("pay-by-ach","finance.obligation.pay",{occurrenceId:occurrence,amountMinor:100000,occurredOn:date,paymentMethod:"transfer",counterpartyBank:"Banco B",transferMode:"ach"})]);
  assert.equal(f.sqlite.prepare("SELECT fee_minor,transfer_fee_rate_bps_snapshot,source_bank_id_snapshot,destination_bank_id_snapshot FROM finance_transactions WHERE id=?").get(obligationPay.receipt.results[0].entityId!)?.fee_minor,200);
  assert.equal(f.sqlite.prepare("SELECT source_bank_id_snapshot FROM finance_transactions WHERE id=?").get(obligationPay.receipt.results[0].entityId!)?.source_bank_id_snapshot,bankA);

  await f.run([
   a("profile-change","finance.bank.fees.update",{id:bankA,sameBankRateBps:0,defaultAchRateBps:0,defaultLbtrSurchargeMinor:300,destinations:[{bankId:bankB,achRateBps:0,lbtrSurchargeMinor:0},{bankId:bankC,achRateBps:0,lbtrSurchargeMinor:0}]}),
   a("amount-only-edit","finance.transaction.update_amount",{id:externalId,amountMinor:200000}),
  ]);
  external=f.sqlite.prepare("SELECT amount_minor,fee_minor,transfer_fee_rate_bps_snapshot FROM finance_transactions WHERE id=?").get(externalId)!;
  assert.deepEqual({...external},{amount_minor:200000,fee_minor:400,transfer_fee_rate_bps_snapshot:20},"amount edits scale from the stored historical rate despite later configuration changes");
  await f.run([a("explicit-mode-edit","finance.transaction.update_amount",{id:externalId,amountMinor:200000,transferMode:"lbtr"})]);
  external=f.sqlite.prepare("SELECT amount_minor,fee_minor,transfer_mode,transfer_fee_rate_bps_snapshot,transfer_fee_surcharge_minor_snapshot FROM finance_transactions WHERE id=?").get(externalId)!;
  assert.deepEqual({...external},{amount_minor:200000,fee_minor:0,transfer_mode:"lbtr",transfer_fee_rate_bps_snapshot:0,transfer_fee_surcharge_minor_snapshot:0},"an explicit mode change recalculates with the current source/destination rule");

  const reads=createMcpReadService(f.database,actor,()=>new Date(`${date}T12:00:00.000Z`));
  const report=await reads.getFinanceReport({group_by:"type",date_from:date,date_to:date}) as {summary:{feesMinor:number;netCashImpactMinor:number}};
  assert.ok(report.summary.feesMinor>=500,"only each confirmed transaction’s fee contributes; no extra principal or fee transaction is created");
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE description='Synthetic external ACH' AND status='confirmed'").get()?.n,1,"editing a movement does not duplicate its confirmed transaction");
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE obligation_occurrence_id=? AND status='confirmed'").get(occurrence)?.n,1);
 }finally{f.close();}
});
