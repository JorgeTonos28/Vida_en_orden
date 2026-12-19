import assert from "node:assert/strict";
import test from "node:test";
import { calculateSafetyBuffer } from "../lib/finance-safety-buffer.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { readFileSync } from "node:fs";
import { domainFixture, planAction } from "./helpers/domain.ts";
import { testDatabase } from "./helpers/d1.ts";

test("explicit buffers add once, scoped to their space; legacy is never added", () => {
  const accounts = [{id:"a",type:"bank",archived:false,safetyBufferMinor:100}, {id:"b",type:"bank",archived:false,safetyBufferMinor:200}, {id:"c",type:"credit",archived:false,safetyBufferMinor:900}];
  const spaces = [{id:"p",active:true,safetyBufferMinor:300,accountIds:["a"]}, {id:"b",active:true,safetyBufferMinor:400,accountIds:["b"]}];
  const input = {accounts,spaces,legacyMinor:6000};
  assert.equal(calculateSafetyBuffer(input),1000);
  assert.equal(calculateSafetyBuffer({...input,selectedSpaceId:"p"}),400);
  assert.equal(calculateSafetyBuffer({...input,selectedSpaceId:"b"}),600);
  assert.equal(calculateSafetyBuffer({...input,selectedSpaceId:"missing"}),0);
  const legacy = {accounts:[{id:"a",type:"bank",archived:false}],spaces:[{id:"p",active:true,safetyBufferMinor:null,accountIds:["a"]}],legacyMinor:6000};
  assert.equal(calculateSafetyBuffer(legacy),6000);
  assert.equal(calculateSafetyBuffer({...legacy,selectedSpaceId:"p"}),0);
  assert.equal(calculateSafetyBuffer({...legacy,accounts:[{...legacy.accounts[0],safetyBufferMinor:0}]}),0);
});

test("account buffer persists and selected space uses the same reserve in the financial summary", async () => {
  const f=testDatabase(); const owner="synthetic-buffer-owner";
  const run=(action:string,body:Record<string,unknown>)=>runWithDomainDatabase(f.database,()=>v2Action(owner,{action,...body}),()=>new Date("2026-12-15T15:00:00Z"));
  try {
    const space=await run("finance.space.create",{name:"Synthetic",safetyBufferMinor:30000}) as {id:string};
    const account=await run("finance.account.create",{name:"Synthetic",type:"bank",openingBalanceMinor:100000,openingBalanceDate:"2026-12-01",spaceId:space.id,safetyBufferMinor:10000}) as {id:string};
    await run("finance.space.select",{spaceId:space.id});
    const state=await runWithDomainDatabase(f.database,()=>v2StateFor(owner),()=>new Date("2026-12-15T15:00:00Z"));
    assert.equal(state.finance.summary.safetyBufferMinor,40000);
    assert.equal(state.finance.accounts[0].safetyBufferMinor,10000);
    const reads=createMcpReadService(f.database,{userId:owner,email:"synthetic@example.test",fullName:"Synthetic"},()=>new Date("2026-12-15T15:00:00Z"));
    const projection=await reads.getFinancialDayProjection({date:"2026-12-15"}) as {availability:{safetyBufferMinor?:number};projection?:unknown};
    assert.ok(JSON.stringify(projection).includes('"safetyBufferMinor":40000'));
    await run("finance.account.details.update",{id:account.id,safetyBufferMinor:0});
    assert.equal((await f.database.prepare("SELECT safety_buffer_minor FROM finance_accounts WHERE id=?").bind(account.id).first<{safety_buffer_minor:number}>())?.safety_buffer_minor,0);
    await assert.rejects(()=>run("finance.account.details.update",{id:account.id,safetyBufferMinor:-1}));
  } finally {f.close();}
});

test("la transición 28 a 29 conserva las cuentas y no inventa reservas",()=>{
  const f=testDatabase(28);
  try {
    f.sqlite.prepare("INSERT INTO finance_accounts (id,owner_id,name,type,bank_name,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run("a","synthetic","Cuenta","bank","","DOP",123456,"2026-12-01",0,"2026-12-01","2026-12-01");
    f.sqlite.exec(readFileSync(new URL("../drizzle/0029_superb_pride.sql",import.meta.url),"utf8"));
    const row=f.sqlite.prepare("SELECT opening_balance_minor,safety_buffer_minor FROM finance_accounts WHERE id='a'").get();
    assert.equal(row?.opening_balance_minor,123456);
    assert.equal(row?.safety_buffer_minor,null);
    assert.ok(f.sqlite.prepare("PRAGMA table_info(mcp_stage_finance_accounts)").all().some(r=>r.name==="safety_buffer_minor"));
  } finally {f.close();}
});

test("MCP propone y confirma el colchón de cuenta con autorización R3",async()=>{
  const f=domainFixture();
  try {
    const space=await f.run([planAction("s","finance.space.create",{name:"Synthetic"})]);
    const created=await f.run([planAction("a","finance.account.create",{name:"Synthetic",type:"bank",openingBalanceMinor:100000,openingBalanceDate:"2026-12-01",spaceId:space.receipt.results[0].entityId!})]);
    const id=created.receipt.results[0].entityId!;
    const updated=await f.run([planAction("u","finance.account.details.update",{id,safetyBufferMinor:12345})]);
    assert.equal(updated.plan.payload.risk,"R3");
    const reads=createMcpReadService(f.database,{userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"});
    const result=await reads.getAccount({account_id:id}) as {account:{safetyBufferMinor:number}};
    assert.equal(result.account.safetyBufferMinor,12345);
  } finally {f.close();}
});
