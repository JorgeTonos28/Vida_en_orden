import { seedFinanceSpace } from "./helpers/finance-space.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { testDatabase } from "./helpers/d1.ts";
import { credential } from "./helpers/webauthn.ts";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { webAuthnVerifier } from "../lib/mcp/plans/approval.ts";
import { BUSINESS_TABLES } from "../lib/mcp/plans/tables.ts";
import { PlanError } from "../lib/mcp/plans/types.ts";

const actor={userId:"synthetic-category-owner",email:"owner@example.test",fullName:null};
const origin="https://approval.example.test",date="2026-11-30";

test("incompatible categories are typed and rejected without publishing a proposal or business effects",async()=>{
 const f=testDatabase(),key=credential(actor.userId);
 const engine=new ProposalEngine(f.database,{actor,registry:actionRegistry,verifier:webAuthnVerifier({origin,credentials:[key.pin]}),executionEnabled:false});
 try{
  f.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-account",actor.userId,"Synthetic account","bank","DOP",0,date,0,date,date,"Synthetic bank");
  seedFinanceSpace(f.sqlite,actor.userId,["synthetic-account"]);
  f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-expense-category",actor.userId,"Synthetic expense","expense",date,date);
  f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-income-category",actor.userId,"Synthetic income","income",date,date);
  const rows=()=>JSON.stringify(BUSINESS_TABLES.map(table=>[table.name,f.sqlite.prepare(`SELECT ${table.columns.join(",")} FROM ${table.name} ORDER BY ${table.primaryKey}`).all()]));
  const baseline=rows();
  const create=(type:"income"|"expense",categoryId:string)=>engine.prepare([{actionId:"movement",kind:"finance.transaction.create",input:{type,accountId:"synthetic-account",categoryId,amountMinor:1250,occurredOn:date,description:"Synthetic category check"}}]);
  for(const [type,categoryId] of [["income","synthetic-expense-category"],["expense","synthetic-income-category"]] as const){
   await assert.rejects(()=>create(type,categoryId),(error:unknown)=>error instanceof PlanError&&error.code==="category_type_mismatch"&&error.status===422&&error.message==="La categoría seleccionada no corresponde al tipo de movimiento."&&!error.message.includes(categoryId));
   assert.equal(rows(),baseline);
  }
  const updateId="synthetic-income-transaction";
  f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,description,created_at,updated_at,category_id) VALUES(?,?,?,?,?,?,?,?,?,?)").run(updateId,actor.userId,"income","synthetic-account",100,date,"Synthetic existing income",date,date,"synthetic-income-category");
  const beforeUpdate=rows();
  await assert.rejects(()=>engine.prepare([{actionId:"edit",kind:"finance.transaction.update_amount",input:{id:updateId,amountMinor:150,categoryId:"synthetic-expense-category"}}]),{code:"category_type_mismatch",status:422});
  assert.equal(rows(),beforeUpdate);
  for(const categoryId of ["synthetic-missing-category","synthetic-other-owner-category"]){
   if(categoryId.startsWith("synthetic-other"))f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(categoryId,"synthetic-other-owner","Private category","expense",date,date);
   await assert.rejects(()=>create("income",categoryId),(error:unknown)=>error instanceof PlanError&&error.code==="reference_not_found"&&error.status===404&&!error.message.includes(categoryId));
  }
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM mcp_proposals").get()?.n,0);
  for(const table of BUSINESS_TABLES)assert.equal(f.sqlite.prepare(`SELECT COUNT(*) n FROM mcp_stage_${table.name}`).get()?.n,0);
 }finally{f.close();}
});
