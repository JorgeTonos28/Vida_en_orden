import { patchFields, patchDefinition, mergeUpdate } from "./patch-input.ts";
import { z } from "zod";
import { v2Action } from "../../domain/v2-service.ts";
import { action } from "../../domain/home-service.ts";
import type { ActionDefinition } from "./types.ts";
import { actionDefinition, string, enumeration, integer, bool, id, array, optional as o, nullable as n, date, emptyDate, color, timezone, type Field } from "./fields.ts";
const fin = (kind: string,targetTable: ActionDefinition["targetTable"],fields: Record<string,Field>) => patchDefinition(actionDefinition({ kind,phase:5,risk:"R2",targetTable,execute:async(actor,input)=>v2Action(actor.userId,{action:kind,...await mergeUpdate(kind,actor,input)}) },patchFields(kind,fields)));
const month: Field = {schema:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),json:{type:"string",pattern:"^\\d{4}-(0[1-9]|1[0-2])$"}};
const account = {name:string(200,1),type:enumeration(["bank","cash","savings","credit"]),bankName:o(string(200)),bankId:o(n(id))};
const category = {name:string(200,1),kind:enumeration(["income","expense"]),color:o(color)};
const payment = {paymentMethod:o(enumeration(["standard","transfer"])),counterpartyBank:o(string(200)),transferMode:o(enumeration(["same_bank","ach","lbtr"]))};
const transactionPayment = {...payment,paymentMethod:o(enumeration(["standard","transfer","recharge"]))};
const taskAdjustment: Field = { schema: z.array(z.object({ allocationId:z.string().min(1).max(160), amountMinor:z.number().int().min(0).max(1_000_000_000_000) }).strict()).max(100), json:{ type:"array",maxItems:100,items:{ type:"object",properties:{ allocationId:{type:"string",minLength:1,maxLength:160},amountMinor:{type:"integer",minimum:0,maximum:1_000_000_000_000} },required:["allocationId","amountMinor"],additionalProperties:false } } };
const distributionLine: Field = { schema: z.object({ id:z.string().min(1).max(160).optional(), categoryId:z.string().min(1).max(160), conceptId:z.string().min(1).max(160), amountMinor:z.number().int().min(1).max(1_000_000_000_000), detail:z.string().max(2000).optional(), taskId:z.string().min(1).max(160).nullable().optional(), projectId:z.string().min(1).max(160).nullable().optional() }).strict(), json:{type:"object",properties:{id:{type:"string",minLength:1,maxLength:160},categoryId:{type:"string",minLength:1,maxLength:160},conceptId:{type:"string",minLength:1,maxLength:160},amountMinor:{type:"integer",minimum:1,maximum:1_000_000_000_000},detail:{type:"string",maxLength:2000},taskId:{anyOf:[{type:"string",minLength:1,maxLength:160},{type:"null"}]},projectId:{anyOf:[{type:"string",minLength:1,maxLength:160},{type:"null"}]}},required:["categoryId","conceptId","amountMinor"],additionalProperties:false}};
const distributionLines: Field = { schema:z.array(distributionLine.schema).min(2).max(50),json:{type:"array",minItems:2,maxItems:50,items:distributionLine.json} };
const distributionLinesPatch: Field = { schema:z.array(distributionLine.schema).max(50),json:{type:"array",maxItems:50,items:distributionLine.json} };
const budgetCoverageScope: Field = { schema:z.enum(["general","additional"]).nullable(),json:{anyOf:[{type:"string",enum:["general","additional"]},{type:"null"}]} };
const obligation = {title:string(200,1),concept:o(string(500,1)),conceptId:o(n(id)),budgetCoverageScope:o(budgetCoverageScope),kind:enumeration(["income","expense"]),expectedAmountMinor:integer(1),reservedMinor:o(integer()),accountId:o(n(id)),categoryId:o(n(id)),spaceId:o(n(id)),frequency:enumeration(["once","weekly","monthly","yearly"]),incomePaymentMode:o(enumeration(["fixed","variable"])),expensePaymentMode:o(enumeration(["fixed","variable"])),incomeReliable:o(n(bool)),nextDueDate:date};
const goal = {title:string(200,1),targetMinor:integer(1),targetDate:o(emptyDate),priority:o(enumeration(["baja","media","alta"])),accountId:o(n(id)),categoryId:o(n(id)),spaceId:o(n(id)),linkedTaskId:o(n(id)),linkedProjectId:o(n(id))};
const bankFees: Field = {schema:z.record(z.string().min(1).max(100),z.object({achRateBps:z.number().int().min(0).max(10000),lbtrSurchargeMinor:z.number().int().min(0).max(1_000_000_000)}).strict()).refine((v)=>Object.keys(v).length<=20),json:{type:"object",maxProperties:20,propertyNames:{maxLength:100,minLength:1},additionalProperties:{type:"object",properties:{achRateBps:{type:"integer",minimum:0,maximum:10000},lbtrSurchargeMinor:{type:"integer",minimum:0,maximum:1_000_000_000}},required:["achRateBps","lbtrSurchargeMinor"],additionalProperties:false}}};
const bankFeeDestination: Field = {schema:z.object({bankId:id.schema,achRateBps:z.number().int().min(0).max(10000),lbtrSurchargeMinor:z.number().int().min(0).max(1_000_000_000)}).strict(),json:{type:"object",properties:{bankId:id.json,achRateBps:{type:"integer",minimum:0,maximum:10000},lbtrSurchargeMinor:{type:"integer",minimum:0,maximum:1_000_000_000}},required:["bankId","achRateBps","lbtrSurchargeMinor"],additionalProperties:false}};
const accountDetails = {id,bankId:o(n(id)),bankName:o(string(200)),holderName:o(string(200)),holderIdentification:o(string(64)),accountNumber:o(string(64)),accountType:o(enumeration(["","savings","current","other"])),currency:o(string(3,3)),safetyBufferMinor:o(n(integer()))};
const fundMovement: Field = { schema: z.object({ transactionId: id.schema, role: z.enum(["origin","settlement"]) }).strict(),
  json: { type: "object", properties: { transactionId: id.json, role: { type: "string", enum: ["origin","settlement"] } }, required: ["transactionId","role"], additionalProperties: false } };
export const financialActions: readonly ActionDefinition[] = [
 actionDefinition({kind:"finance.fund_flow.reconcile",phase:5,risk:"R3",targetTable:"finance_fund_flows",
   execute:async(actor,input)=>v2Action(actor.userId,{action:"finance.fund_flow.reconcile",...input})},
   {id:o(id),expectedUpdatedAt:o(string(100,1)),kind:enumeration(["own_transit","third_party"]),spaceId:id,currency:string(3,3),movements:array(fundMovement,50)}),
 fin("finance.account.create","finance_accounts",{...account,openingBalanceMinor:integer(),openingBalanceDate:date,spaceId:o(n(id)),safetyBufferMinor:o(n(integer()))}),
 fin("finance.account.update","finance_accounts",{id,...account}),fin("finance.account.archive","finance_accounts",{id}),
 actionDefinition({kind:"finance.account.details.update",phase:5,risk:"R3",targetTable:"finance_accounts",execute:async(actor,input)=>v2Action(actor.userId,{action:"finance.account.details.update",...await mergeUpdate("finance.account.details.update",actor,input)})},patchFields("finance.account.details.update",accountDetails)),
 fin("finance.bank.create","finance_banks",{displayName:string(120,1)}),
 fin("finance.bank.update","finance_banks",{id,displayName:string(120,1)}),
 fin("finance.bank.archive","finance_banks",{id}),
 fin("finance.bank.restore","finance_banks",{id}),
 fin("finance.bank.fees.update","finance_banks",{id,sameBankRateBps:o(n(integer(0,10000))),defaultAchRateBps:o(n(integer(0,10000))),defaultLbtrSurchargeMinor:o(n(integer(0,1_000_000_000))),destinations:o(array(bankFeeDestination,20))}),
 fin("finance.space.create","finance_spaces",{name:string(100,1),safetyBufferMinor:o(n(integer()))}),
 fin("finance.space.update","finance_spaces",{id,name:string(100,1),safetyBufferMinor:o(n(integer()))}),
 fin("finance.space.archive","finance_spaces",{id}),
 fin("finance.space.assign_account","finance_space_accounts",{accountId:id,spaceId:o(n(id))}),
 fin("finance.space.assign_obligation","finance_obligations",{id,spaceId:o(n(id))}),
 fin("finance.space.assign_goal","finance_goals",{id,spaceId:o(n(id))}),
 fin("finance.space.assign_task","home_tasks",{id,spaceId:o(n(id))}),
 fin("finance.space.select","finance_space_preferences",{spaceId:o(n(id))}),
 fin("finance.space.set_default","finance_space_preferences",{spaceId:o(n(id))}),
 fin("finance.budget.assign_space","finance_budgets",{id,spaceId:o(n(id))}),
 fin("finance.category.create","finance_categories",category),fin("finance.category.update","finance_categories",{id,...category}),fin("finance.category.delete","finance_categories",{id}),
 fin("finance.transaction.create","finance_transactions",{type:enumeration(["income","expense","transfer","adjustment"]),accountId:id,destinationAccountId:o(n(id)),amountMinor:integer(1),occurredOn:date,categoryId:o(n(id)),conceptId:o(n(id)),detail:o(string(2000)),description:o(string(500)),taskId:o(n(id)),projectId:o(n(id)),goalId:o(n(id)),distributions:o(distributionLines),rechargeTaxMinor:o(integer()),rechargeCommissionMinor:o(integer()),...transactionPayment}),
 fin("finance.transaction.update_amount","finance_transactions",{id,amountMinor:integer(1),accountId:o(id),description:o(string(500)),detail:o(string(2000)),conceptId:o(n(id)),categoryId:o(n(id)),expectedUpdatedAt:o(string(100,1)),expectedDistributionRevision:o(string(160)),distributions:o(distributionLinesPatch),rechargeTaxMinor:o(integer()),rechargeCommissionMinor:o(integer()),...transactionPayment}),
 fin("finance.transaction.void","finance_transactions",{id,reason:string(500,1)}),
 fin("finance.budget.set","finance_budgets",{month,categoryId:id,assignedMinor:integer(),spaceId:o(n(id))}),fin("finance.budget.update","finance_budgets",{id,month,categoryId:id,assignedMinor:integer(),conceptId:o(n(id)),concept:o(string(500)),allocationDetail:o(string(1000)),allocationType:enumeration(["base","additional"]),spaceId:o(n(id))}),
 fin("finance.budget.reconcile","finance_budgets",{month,categoryId:id,spaceId:o(n(id)),allocations:array({schema:z.object({id:z.string().nullable().optional(),conceptId:id.schema,assignedMinor:z.number().int().min(0).max(1_000_000_000_000)}).strict(),json:{type:"object",properties:{id:{anyOf:[{type:"string",maxLength:160},{type:"null"}]},conceptId:id.json,assignedMinor:{type:"integer",minimum:0,maximum:1_000_000_000_000}},required:["conceptId","assignedMinor"],additionalProperties:false}},100)}),
 fin("finance.budget.addition.create","finance_budgets",{month,categoryId:id,conceptId:id,assignedMinor:integer(1),allocationDetail:o(string(1000)),spaceId:o(n(id))}),fin("finance.budget.delete","finance_budgets",{id}),
 fin("finance.concept.create","finance_concepts",{concept:string(500,1),categoryIds:o(array(id,100))}),
 fin("finance.concept.update","finance_concepts",{id,concept:string(500,1),categoryIds:o(array(id,100))}),
 fin("finance.concept.set_active","finance_concepts",{id,active:bool}),
 fin("finance.concept.relations.set","finance_concept_categories",{conceptId:id,categoryIds:array(id,100)}),
 fin("finance.transaction.review_legacy","finance_transactions",{id,categoryId:id,conceptId:id,detail:o(string(2000))}),
 fin("finance.transaction.reclassify","finance_transactions",{id,conceptId:id,categoryId:o(id),detail:o(string(2000))}),
 fin("finance.transaction.redistribute","finance_transaction_distributions",{id,expectedUpdatedAt:string(100,1),expectedDistributionRevision:string(160),distributions:distributionLinesPatch}),
 fin("finance.budget.review_legacy","finance_budgets",{id,conceptId:id}),
 fin("finance.task_budget.incorporate","finance_task_budget_allocations",{taskId:id,month,categoryId:id,conceptId:id,amountMinor:integer(1),budgetId:o(n(id)),spaceId:o(n(id))}),
 fin("finance.task_budget.adjust","finance_task_budget_allocations",{taskId:id,adjustments:taskAdjustment}),
 fin("finance.obligation.create","finance_obligations",obligation),fin("finance.obligation.update","finance_obligations",{id,...obligation}),
 fin("finance.obligation.stop","finance_obligations",{id,effectiveMonth:month}),fin("finance.obligation.reactivate","finance_obligations",{id,...obligation}),
 fin("finance.obligation.pay","finance_transactions",{occurrenceId:id,accountId:o(id),occurredOn:o(date),amountMinor:integer(1),description:o(string(500,1)),conceptId:o(n(id)),detail:o(string(2000)),keepShortfall:o(bool),taskId:o(n(id)),projectId:o(n(id)),...payment}),
 fin("finance.goal.create","finance_goals",goal),fin("finance.goal.update","finance_goals",{id,...goal}),
 fin("finance.goal.contribute","finance_goal_entries",{goalId:id,amountMinor:integer(1),occurredOn:o(date),note:o(string(2000))}),
 fin("finance.goal.entry.update","finance_goal_entries",{id,amountMinor:integer(1)}),fin("finance.goal.entry.revert","finance_goal_entries",{id}),
 fin("finance.settings.update","finance_settings",{timezone,safetyBufferMinor:integer(),transferSameBankRateBps:integer(0,10000),transferAchRateBps:integer(0,10000),transferLbtrSurchargeMinor:integer(0,1_000_000_000),rechargeTaxRateBps:o(integer(0,10000)),transferBankFees:bankFees}),
 actionDefinition({kind:"task.movement.create",phase:5,risk:"R2",targetTable:"home_movements",execute:(actor,input)=>action(actor.userId,actor.fullName||actor.email,{action:"addMovement",taskId:input.taskId,description:input.description,date:input.date,amount:Number(input.amountMinor)/100})},{taskId:id,amountMinor:integer(),description:o(string(500)),date:o(date)}),
 actionDefinition({kind:"task.movement.delete",phase:5,risk:"R2",targetTable:"home_movements",execute:(actor,input)=>action(actor.userId,actor.fullName||actor.email,{action:"deleteMovement",...input})},{id}),
];
