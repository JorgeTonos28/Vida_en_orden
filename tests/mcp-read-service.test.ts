import { seedFinanceSpace } from "./helpers/finance-space.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createMcpReadService, McpReadError, type McpReadDatabase, type ReadPreparedStatement } from "../lib/mcp/read-service.ts";
import { domainFixture, planAction as a, localReference as ref } from "./helpers/domain.ts";
import { dateInTimeZone } from "../lib/finance-math.ts";

class RecordingStatement implements ReadPreparedStatement {
  values: unknown[] = [];
  readonly sql: string;
  constructor(sql: string) { this.sql = sql; }
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() { return (/COUNT\(/i.test(this.sql) ? { total: 0 } : null) as T | null; }
  async all<T>() { return { results: [] as T[] }; }
}

test("toda consulta del servicio MCP es SELECT y conserva el owner en consultas privadas", async () => {
  const statements: RecordingStatement[] = [];
  const database: McpReadDatabase = {
    prepare(sql) { const statement = new RecordingStatement(sql); statements.push(statement); return statement; },
  };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  await service.searchTasks({ status: "all" });
  await assert.rejects(() => service.getTask({ task_id: "missing" }), (error) => error instanceof McpReadError && error.code === "not_found");
  await service.listAccounts({});
  await service.getBudget({ month: "2026-11" });
  await service.listObligations({});
  await service.listGoals({});
  await service.searchAll({ query: "casa" });
  assert.ok(statements.length > 10);
  assert.ok(statements.every((statement) => /^\s*SELECT\b/i.test(statement.sql) || /^\s*PRAGMA table_info\([a-z_]+\)$/i.test(statement.sql)));
  const privateQueries = statements.filter((statement) => /^\s*SELECT\b/i.test(statement.sql) && /finance_|calendar_events|audit_log/.test(statement.sql));
  assert.ok(privateQueries.length > 0);
  assert.ok(privateQueries.every((statement) => statement.values.includes("owner-id")));
});

test("rechaza cursores manipulados antes de consultar", async () => {
  const database: McpReadDatabase = { prepare() { throw new Error("No debe consultar"); } };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  await assert.rejects(() => service.listAccounts({ cursor: "***" }), (error) => error instanceof McpReadError && error.code === "invalid_input");
});

test("calcula el presupuesto con el mismo líquido y colchón que Finanzas", async () => {
  const database: McpReadDatabase = {
    prepare(sql) {
      const statement = new RecordingStatement(sql);
      statement.first = async <T>() => {
        if (/finance_settings/.test(sql)) return { safety_buffer_minor: 5000 } as T;
        return (/COUNT\(/i.test(sql) ? { total: 0 } : null) as T | null;
      };
      statement.all = async <T>() => {
        if (/finance_categories/.test(sql)) return { results: [{ id: "cat-1", name: "Casa", color: "#fff" }] as T[] };
        if (/finance_budgets/.test(sql)) return { results: [{ id: "budget-1", category_id: "cat-1", assigned_minor: 50000, concept: "Base", allocation_type: "base" }] as T[] };
        if (/finance_accounts/.test(sql)) return { results: [{ id: "cash-1", type: "bank", opening_balance_minor: 100000, opening_balance_date: "2026-01-01", archived: 0 }] as T[] };
        if (/finance_transactions/.test(sql)) return { results: [{ type: "expense", account_id: "cash-1", destination_account_id: null, amount_minor: 10000, fee_minor: 0, fee_category_id: null, category_id: "cat-1", occurred_on: "2026-11-10", status: "confirmed", obligation_occurrence_id: null, goal_id: null, goal_reservation_consumed_minor: 0 }] as T[] };
        return { results: [] as T[] };
      };
      return statement;
    },
  };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  const result = await service.getBudget({ month: "2026-11" }) as { summary: Record<string, number>; comparison: { previousMonth: { available: boolean; reason: string | null; actualExpenses: { available: boolean; percent: number | null; reason: string | null } }; sameDayPreviousMonth: { available: boolean; reason: string | null } } };
  assert.deepEqual(result.summary, {
    liquidMinor: 90000,
    safetyBufferMinor: 5000,
    budgetRemainingMinor: 40000,
    obligationReservedMinor: 0,
    goalReservedMinor: 0,
    coveredByBudgetMinor: 0,
    committedMinor: 45000,
    uncommittedMinor: 45000,
    incomeExpectedMinor: 0,
    incomeReceivedMinor: 0,
    incomeRemainingMinor: 0,
    expenseBudgetedMinor: 50000,
    expenseActualMinor: 10000,
    taskForecastUnbudgetedMinor: 0,
    taskForecastCount: 0,
  });
  assert.equal(result.comparison.previousMonth.available,false);
  assert.equal(result.comparison.previousMonth.reason,"sin base comparable");
  assert.equal(result.comparison.previousMonth.actualExpenses.percent,null);
  assert.equal(result.comparison.previousMonth.actualExpenses.reason,"sin base comparable");
  assert.equal(result.comparison.sameDayPreviousMonth.available,false);
  assert.equal(result.comparison.sameDayPreviousMonth.reason,"sin base comparable");
});

test("get_task devuelve ancestros, herencia de área/proyecto, estados y discrepancias estructuradas",async()=>{
 const f=domainFixture();try{
  const made=await f.run([a("area","area.create",{name:"Synthetic read area"}),a("project","project.create",{name:"Synthetic read project",areaId:ref("area")}),a("parent","task.create",{title:"Synthetic read parent",areaId:ref("area"),projectId:ref("project"),startDate:"2026-11-20",scheduledDate:"2026-11-22",dueDate:"2026-11-24"}),a("child","task.create",{title:"Synthetic read child",parentId:ref("parent"),startDate:"2026-11-21",scheduledDate:"2026-11-22",dueDate:"2026-11-24"}),a("grandchild","task.create",{title:"Synthetic read grandchild",parentId:ref("child")})]);
  const [,,parent,child,grandchild]=made.receipt.results.map(r=>r.entityId!);await f.run([a("done","task.complete",{id:grandchild,done:true,keepParentPending:true})]);
  f.sqlite.prepare("UPDATE home_tasks SET due_date=? WHERE id=?").run("2026-11-26",child);
  const reads=createMcpReadService(f.database,{userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"});
  const result=await reads.getTask({task_id:child,limit:10}) as {task:Record<string,unknown>;relationships:{ancestors:Array<Record<string,unknown>>;descendants:Array<Record<string,unknown>>};ownerFinancialSummary:Record<string,unknown>};
  assert.equal(result.relationships.ancestors.length,1);assert.equal(result.relationships.ancestors[0].id,parent);assert.equal(result.task.effectiveAreaId,made.receipt.results[0].entityId);assert.equal(result.task.effectiveProjectId,made.receipt.results[1].entityId);assert.equal(result.task.done,false);assert.equal(result.relationships.descendants[0].id,grandchild);assert.equal(result.relationships.descendants[0].done,true);assert.equal(result.relationships.descendants[0].depth,1);
  const discrepancies=result.task.dateDiscrepancies as Array<{key:string;violationDays:number;parentId:string;childId:string}>;assert.ok(discrepancies.some(item=>item.key==="child-deadline-after-parent-deadline"&&item.violationDays===2&&item.parentId===parent&&item.childId===child));
 }finally{f.close();}
});

test("agenda separa cuadrícula pendiente del historial y conserva pagos, ACH y auditoría por dominio",async()=>{
 const f=domainFixture();try{
  const spaceId=seedFinanceSpace(f.sqlite,"synthetic-owner");
  const date=dateInTimeZone(new Date(),"America/Santo_Domingo"),made=await f.run([a("pending","task.create",{title:"Synthetic agenda pending",scheduledDate:date,dueDate:date}),a("completed","task.create",{title:"Synthetic agenda completed",scheduledDate:date}),a("event","event.create",{title:"Synthetic agenda event",startDate:date,allDay:true}),a("account","finance.account.create",{spaceId,name:"Synthetic agenda account",type:"bank",bankName:"Synthetic origin bank",openingBalanceMinor:50000,openingBalanceDate:date}),a("destination","finance.account.create",{spaceId,name:"Synthetic agenda destination",type:"bank",bankName:"Synthetic destination bank",openingBalanceMinor:0,openingBalanceDate:date}),a("category","finance.category.create",{name:"Synthetic agenda category",kind:"expense"}),a("concept","finance.concept.create",{concept:"Synthetic agenda payment",categoryIds:[ref("category")]}),a("settings","finance.settings.update",{timezone:"America/Santo_Domingo",safetyBufferMinor:0,transferSameBankRateBps:0,transferAchRateBps:5,transferLbtrSurchargeMinor:100,transferBankFees:{}}),a("obligation","finance.obligation.create",{title:"Synthetic agenda obligation",kind:"expense",expectedAmountMinor:2000,accountId:ref("account"),spaceId,categoryId:ref("category"),frequency:"monthly",nextDueDate:date})]);
  const ids=Object.fromEntries(made.receipt.results.map(r=>[r.actionId,r.entityId!]));
  await f.run([a("complete","task.complete",{id:ids.completed,done:true}),a("cancel","event.cancel",{id:ids.event}),a("pay","finance.obligation.pay",{occurrenceId:String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(ids.obligation)?.id),accountId:ids.account,conceptId:ids.concept,amountMinor:2000,occurredOn:date}),a("transfer","finance.transaction.create",{type:"transfer",accountId:ids.account,destinationAccountId:ids.destination,amountMinor:12345,occurredOn:date,description:"Synthetic ACH read",transferMode:"ach"})]);
  const nextUtcDay=new Date(`${date}T12:00:00.000Z`);nextUtcDay.setUTCDate(nextUtcDay.getUTCDate()+1);const rolloverStamp=`${nextUtcDay.toISOString().slice(0,10)}T00:30:00.000Z`;f.sqlite.prepare("UPDATE home_tasks SET created_at=?,completed_at=?,updated_at=? WHERE id=?").run(rolloverStamp,rolloverStamp,rolloverStamp,ids.completed);
  const reads=createMcpReadService(f.database,{userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"});
  const agenda=await reads.getAgenda({date_from:date,date_to:date,include_history:true,limit:50}) as {pendingItems:Array<{type:string;id:string;status:string}>;historyItems:Array<{type:string;id:string;date:string;activity:string;transaction?:{transferMode:string;feeMinor:number;totalDebitMinor:number;destinationBankName:string|null}}>;items:{obligations:Array<{status:string;paymentMode:string}>}};
  assert.ok(agenda.pendingItems.some(item=>item.type==="task"&&item.id===ids.pending&&item.status==="pending"));assert.ok(!agenda.pendingItems.some(item=>item.id===ids.completed));assert.ok(agenda.pendingItems.some(item=>item.type==="obligation"&&item.status==="paid")===false);
  assert.ok(agenda.historyItems.some(item=>item.type==="task"&&item.id===ids.completed&&item.activity==="completed"&&item.date===date));assert.ok(agenda.historyItems.some(item=>item.type==="event"&&item.id===ids.event&&item.activity==="cancelled"));assert.ok(agenda.historyItems.some(item=>item.type==="obligation"&&item.id===String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(ids.obligation)?.id)&&item.activity==="paid"));
  const obligations=await reads.listObligations({kind:"expense",status:"all",month:date.slice(0,7),payment_mode:"fixed",limit:50}) as {items:Array<{id:string;status:string;totalPaidMinor:number;paymentHistory:Array<{amountMinor:number}>}>};assert.equal(obligations.items[0].id,ids.obligation);assert.equal(obligations.items[0].totalPaidMinor,2000);assert.equal(obligations.items[0].paymentHistory[0].amountMinor,2000);
  const transfer=await reads.searchTransactions({query:"Synthetic ACH read",limit:10}) as {items:Array<{transferMode:string;feeMinor:number;totalDebitMinor:number;destinationBankName:string}>};assert.equal(transfer.items[0].transferMode,"ach");assert.equal(transfer.items[0].feeMinor,6);assert.equal(transfer.items[0].totalDebitMinor,12351);assert.equal(transfer.items[0].destinationBankName,"Synthetic destination bank");
  f.sqlite.prepare("INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES(?,?,'task',?,'updated','{}',?)").run("synthetic-home-audit","synthetic-owner",ids.pending,date+"T12:00:00.000Z");
  const homeAudit=await reads.listAuditLog({domain:"home",limit:50}) as {items:Array<{entityType:string}>};const financeAudit=await reads.listAuditLog({domain:"finance",limit:50}) as {items:Array<{entityType:string}>};assert.ok(homeAudit.items.some(item=>item.entityType==="task"));assert.ok(!homeAudit.items.some(item=>item.entityType==="transaction"));assert.ok(financeAudit.items.some(item=>item.entityType==="transaction"||item.entityType==="obligation"));assert.ok(!financeAudit.items.some(item=>item.entityType==="task"));
 }finally{f.close();}
});
