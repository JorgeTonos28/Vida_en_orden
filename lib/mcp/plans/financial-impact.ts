import { calculateAccountBalance, dateInTimeZone } from "../../finance-math.ts";
import type { FinancialImpact, Snapshot } from "./types.ts";
function balances(snapshot:Snapshot,date:string){
 const transactions=snapshot.finance_transactions.map(row=>({type:String(row.type),accountId:String(row.account_id),destinationAccountId:row.destination_account_id?String(row.destination_account_id):null,amountMinor:Number(row.amount_minor),feeMinor:Number(row.fee_minor||0),rechargeTaxMinor:Number(row.recharge_tax_minor||0),occurredOn:String(row.occurred_on),status:String(row.status)}));
 return snapshot.finance_accounts.map(row=>({id:String(row.id),name:String(row.name),balanceMinor:calculateAccountBalance(String(row.id),Number(row.opening_balance_minor),String(row.opening_balance_date),date,transactions)}));
}
export function financialImpact(before:Snapshot,after:Snapshot,beforeSummary:Record<string,number>,afterSummary:Record<string,number>,now:Date):FinancialImpact{
 const date=dateInTimeZone(now,"America/Santo_Domingo"),old=balances(before,date),next=balances(after,date);
 const accounts=[...new Set([...old.map(a=>a.id),...next.map(a=>a.id)])].map(id=>{const from=old.find(a=>a.id===id),to=next.find(a=>a.id===id);return {id,name:to?.name||from!.name,beforeMinor:from?.balanceMinor??null,afterMinor:to?.balanceMinor??null};}).filter(a=>a.beforeMinor!==a.afterMinor);
 const warnings:string[]=[];
 const fundLinks=(snapshot:Snapshot)=>JSON.stringify((snapshot.finance_fund_flow_links||[]).map(row=>[row.id,row.flow_id,row.transaction_id,row.role]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 if(fundLinks(before)!==fundLinks(after))warnings.push("La conciliación cambia el principal económico y los fondos ajenos pendientes. Los saldos bancarios se conservan; revisa los vínculos y el disponible antes de aprobar.");
 if(accounts.some(a=>a.afterMinor!==null&&a.afterMinor<0))warnings.push("Alguna cuenta quedaría con saldo negativo.");if(afterSummary.uncommittedMinor<0)warnings.push("El disponible no comprometido quedaría negativo.");
 if(after.finance_transactions.some(row=>String(row.occurred_on)>date&&!before.finance_transactions.some(old=>old.id===row.id)))warnings.push("Hay movimientos futuros; los saldos mostrados corresponden a la fecha de cálculo, sin anticiparlos.");
 const key=(row:Record<string,string|number|null>)=>JSON.stringify([row.type,row.account_id,row.destination_account_id,row.amount_minor,row.occurred_on,String(row.description||"").trim().toLowerCase()]);
 const counts=new Map<string,number>();for(const row of after.finance_transactions.filter(row=>row.status==="confirmed"))counts.set(key(row),(counts.get(key(row))||0)+1);
 const beforeKeys=new Map(before.finance_transactions.map(row=>[String(row.id),key(row)]));
 if(after.finance_transactions.some(row=>row.status==="confirmed"&&(counts.get(key(row))||0)>1&&beforeKeys.get(String(row.id))!==key(row)))warnings.push("Hay posibles movimientos repetidos por cuenta, tipo, importe, fecha y concepto; revisar antes de aprobar.");
 const transactionsBefore=new Map(before.finance_transactions.map(row=>[String(row.id),row]));
 const transactionsAfter=new Map(after.finance_transactions.map(row=>[String(row.id),row]));
 const categories=new Map((after.finance_categories??[]).map(row=>[String(row.id),String(row.name||"")]));
 const concepts=new Map((after.finance_concepts??[]).map(row=>[String(row.id),String(row.concept||"")]));
 const allocationRows=(snapshot:Snapshot,transaction:Record<string,string|number|null>)=>{
  const explicit=(snapshot.finance_transaction_distributions??[]).filter(line=>String(line.transaction_id)===String(transaction.id));
  const lines=explicit.length?explicit.map(line=>({categoryId:line.category_id?String(line.category_id):null,conceptId:line.concept_id?String(line.concept_id):null,amountMinor:Number(line.amount_minor||0),taskId:line.task_id?String(line.task_id):null,projectId:line.project_id?String(line.project_id):null})):[{categoryId:transaction.category_id?String(transaction.category_id):null,conceptId:transaction.concept_id?String(transaction.concept_id):null,amountMinor:Number(transaction.amount_minor||0),taskId:transaction.task_id?String(transaction.task_id):null,projectId:transaction.project_id?String(transaction.project_id):null}];
  const tax=Number(transaction.recharge_tax_minor||0);if(tax>0)lines.push({categoryId:transaction.category_id?String(transaction.category_id):null,conceptId:transaction.concept_id?String(transaction.concept_id):null,amountMinor:tax,taskId:transaction.task_id?String(transaction.task_id):null,projectId:transaction.project_id?String(transaction.project_id):null});
  const fee=Number(transaction.fee_minor||0);if(fee>0)lines.push({categoryId:transaction.fee_category_id?String(transaction.fee_category_id):null,conceptId:null,amountMinor:fee,taskId:null,projectId:null});
  return lines.map(line=>({...line,categoryName:line.categoryId?categories.get(line.categoryId)??null:null,conceptName:line.conceptId?concepts.get(line.conceptId)??null:null}));
 };
 const allocationKey=(lines:ReturnType<typeof allocationRows>)=>JSON.stringify(lines.map(({categoryId,conceptId,amountMinor,taskId,projectId})=>({categoryId,conceptId,amountMinor,taskId,projectId})));
 const distributionChanges=[...new Set([...transactionsBefore.keys(),...transactionsAfter.keys()])].flatMap(id=>{
  const old=transactionsBefore.get(id),next=transactionsAfter.get(id);const oldActive=!!old&&String(old.type)==="expense"&&String(old.status)==="confirmed";const nextActive=!!next&&String(next.type)==="expense"&&String(next.status)==="confirmed";
  if(!oldActive&&!nextActive)return [];
  const oldAlloc=oldActive?allocationRows(before,old!):[];const nextAlloc=nextActive?allocationRows(after,next!):[];
  if(allocationKey(oldAlloc as ReturnType<typeof allocationRows>)===allocationKey(nextAlloc as ReturnType<typeof allocationRows>))return [];
  const tx=next??old!;return [{transactionId:id,month:String(tx.occurred_on).slice(0,7),bankTotalMinor:Number(tx.amount_minor||0)+Number(tx.recharge_tax_minor||0)+Number(tx.fee_minor||0),before:oldAlloc,after:nextAlloc}];
 });
 const effects=new Map<string,{month:string;categoryId:string|null;categoryName:string|null;conceptId:string|null;conceptName:string|null;beforeMinor:number;afterMinor:number}>();
 for(const change of distributionChanges){for(const [side,lines] of [["before",change.before],["after",change.after]] as const)for(const line of lines){const key=JSON.stringify([change.month,line.categoryId,line.conceptId]);const prior=effects.get(key)??{month:change.month,categoryId:line.categoryId,categoryName:line.categoryName,conceptId:line.conceptId,conceptName:line.conceptName,beforeMinor:0,afterMinor:0};prior[side==="before"?"beforeMinor":"afterMinor"]+=line.amountMinor;effects.set(key,prior);}}
 const budgetEffects=[...effects.values()].filter(effect=>effect.beforeMinor!==effect.afterMinor).map(effect=>({...effect,deltaMinor:effect.afterMinor-effect.beforeMinor}));
 const attributionChanges=distributionChanges.map(change=>{const transaction=transactionsAfter.get(change.transactionId)??transactionsBefore.get(change.transactionId)!;return {transactionId:change.transactionId,month:change.month,amountMinor:Number(transaction.amount_minor||0)+Number(transaction.recharge_tax_minor||0),from:{categoryId:change.before[0]?.categoryId??null,conceptId:change.before[0]?.conceptId??null},to:{categoryId:change.after[0]?.categoryId??null,conceptId:change.after[0]?.conceptId??null}};});
 return {date,month:date.slice(0,7),before:beforeSummary,after:afterSummary,accounts,warnings,...(attributionChanges.length?{attributionChanges}:{}),...(distributionChanges.length?{distributionChanges,budgetEffects}:{})};
}
