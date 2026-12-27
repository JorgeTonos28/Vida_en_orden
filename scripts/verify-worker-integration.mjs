import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { request as httpsRequest, Agent } from "node:https";
import { createServer } from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { getPlatformProxy, unstable_dev, unstable_splitSqlQuery } from "wrangler";
import { credential } from "../tests/helpers/webauthn.ts";
import { MCP_TOOL_DEFINITIONS } from "../lib/mcp/server.ts";
import { MCP_PROTOCOL_VERSION } from "../lib/mcp/protocol.ts";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { sitesMigrationProjection } from "./sites-migration-projection.mjs";
import { calculateFinanceAvailabilityAtDate } from "../lib/finance-availability.ts";
import { dateInTimeZone } from "../lib/finance-math.ts";
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),build=join(root,"dist/server/wrangler.json");
const sitesMode=process.argv.slice(2).includes("--sites");
const recoveryMode=process.argv.slice(2).includes("--recovery");
const maintenanceAuthorizationMode=process.argv.slice(2).includes("--maintenance-authorization");
if(process.argv.slice(2).some(value=>value!=="--sites"&&value!=="--recovery"&&value!=="--maintenance-authorization"))throw Error("Unsupported integration option");
if(!existsSync(build))throw Error("Run npm run build before verify:worker.");
process.env.WRANGLER_SEND_METRICS="false";process.env.CLOUDFLARE_CF_FETCH_ENABLED="false";
const temp=mkdtempSync(join(tmpdir(),"veo-worker-verification-")),persist=join(temp,"state"),config=join(temp,"wrangler.json");let proxy,worker,certificate;
const agent=new Agent({keepAlive:true});
const port=await new Promise((resolvePort,reject)=>{const server=createServer();server.once("error",reject);server.listen(0,"127.0.0.1",()=>{const value=server.address().port;server.close(error=>error?reject(error):resolvePort(value));});});
const base=`https://localhost:${port}`,actor={userId:"local_preview_owner",email:"owner@example.test"},key=credential(actor.userId,base),syntheticSiteProjectId="appgprj_"+"a".repeat(32);
const identity={"oai-authenticated-user-id":actor.userId,"oai-authenticated-user-email":actor.email};
function request(path,body,extraHeaders={}){
 return new Promise((resolveResponse,reject)=>{
  const encoded=body===undefined?undefined:JSON.stringify(body);
  const req=httpsRequest(base+path,{method:encoded===undefined?"GET":"POST",family:4,agent,rejectUnauthorized:!!certificate,...(certificate?{ca:certificate}:{}),headers:{...identity,...(encoded?{"content-type":"application/json","content-length":Buffer.byteLength(encoded)}:{}),...extraHeaders}},response=>{
   const raw=response.socket.getPeerCertificate?.().raw;if(!certificate&&raw)certificate=`-----BEGIN CERTIFICATE-----\n${raw.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END CERTIFICATE-----\n`;
   const chunks=[];let size=0;response.on("data",chunk=>{size+=chunk.length;if(size>2*1024*1024){response.destroy(Error("Oversized local test response"));return;}chunks.push(chunk);});response.once("error",reject);response.on("end",()=>{const text=Buffer.concat(chunks).toString("utf8");let json;try{json=JSON.parse(text);}catch{/* HTML page response */}resolveResponse({status:response.statusCode,headers:response.headers,text,json});});
  });req.once("error",reject);req.setTimeout(30000,()=>req.destroy(Error("Local Worker timeout")));req.end(encoded);
 });
}
async function tool(name,args={}){
 const response=await request("/mcp",{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args,_meta:{"io.modelcontextprotocol/protocolVersion":MCP_PROTOCOL_VERSION,"io.modelcontextprotocol/clientInfo":{name:"isolated-worker-check",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}}},{"MCP-Protocol-Version":MCP_PROTOCOL_VERSION,"Mcp-Method":"tools/call","Mcp-Name":name});assert.equal(response.status,200,name);assert.ok(!response.json.error,name+": "+JSON.stringify(response.json));return response.json.result.structuredContent;
}
async function verifyMaintenanceAuthorization(setMode){
 const dbProxy=await getPlatformProxy({configPath:config,envFiles:[],persist:{path:join(persist,"v3")},remoteBindings:false});
 try{
  const db=dbProxy.env.DB;
  await db.prepare("UPDATE mcp_installation SET metadata_version=1 WHERE id=1").run();
  const counts=async()=>Promise.all(["finance_transactions","home_tasks","mcp_owner_authorizations","mcp_owner_authorization_challenges","mcp_plan_audit","mcp_execution_guards"].map(table=>db.prepare("SELECT COUNT(*) n FROM "+table).first().then(row=>row.n)));
  const before=await counts();
  const initial=await request("/api/mcp/authorization");assert.equal(initial.status,200,initial.text);
  assert.equal(initial.json.maintenancePaused,true);assert.equal(initial.json.authorizationCanBeRenewed,true);assert.equal(initial.json.businessWritesEnabled,false);
  const headers={origin:base,cookie:initial.headers["set-cookie"][0].split(";")[0],"x-veo-csrf":initial.json.csrfToken};
  const post=(body,overrides={})=>request("/api/mcp/authorization",body,{...headers,...overrides});
  assert.equal((await post({action:"challenge"},{"x-veo-csrf":"invalid"})).status,403);
  assert.equal((await post({action:"challenge"},{origin:"https://other.example"})).status,403);
  const challenge=await post({action:"challenge"});assert.equal(challenge.status,200,challenge.text);
  const value=challenge.json.publicKey.challenge;
  assert.equal((await post({action:"grant",challenge:value,proof:{}})).status,403);
  const grantBody={action:"grant",challenge:value,proof:key.assertion(value)};
  const granted=await Promise.all([post(grantBody),post(grantBody)]);
  assert.deepEqual(granted.map(item=>item.status).sort(),[200,403],"A challenge can only be consumed once");
  const success=granted.find(item=>item.status===200);
  assert.equal(success.json.maintenancePaused,true);assert.equal(success.json.businessWritesEnabled,false);
  const active=await request("/api/mcp/authorization",undefined,headers);assert.equal(active.status,200,active.text);
  assert.equal(active.json.temporaryAuthorizationActive,true);assert.equal(active.json.businessWritesEnabled,false);
  assert.equal((await post({action:"revoke",authorizationId:success.json.authorization.authorizationId})).status,503);
  assert.equal((await request("/api/action",{action:"synthetic-test-only"})).status,503);
  assert.equal((await request("/api/notifications")).status,503);
  const list=await request("/mcp",{jsonrpc:"2.0",id:1,method:"tools/list",params:{_meta:{"io.modelcontextprotocol/protocolVersion":MCP_PROTOCOL_VERSION,"io.modelcontextprotocol/clientInfo":{name:"synthetic-maintenance",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}}},{"MCP-Protocol-Version":MCP_PROTOCOL_VERSION,"Mcp-Method":"tools/list"});
  assert.equal(list.status,200,list.text);assert.ok(!JSON.stringify(list.json).includes("prepare_change_plan"));
  const after=await counts();assert.deepEqual(after.slice(0,2),before.slice(0,2));
  assert.equal(after[2]-before[2],1);assert.equal(after[3]-before[3],1);assert.equal(after[4]-before[4],1);assert.equal(after[5],before[5]);
  const audits=await db.prepare("SELECT event FROM mcp_plan_audit").all();
  assert.ok(audits.results.every(row=>row.event==="temporary_authorization_issued"));
  await setMode("open");
  const reopened=await request("/api/mcp/authorization",undefined,headers);assert.equal(reopened.status,200,reopened.text);
  assert.equal(reopened.json.maintenancePaused,false);assert.equal(reopened.json.businessWritesEnabled,true);
  console.log("PASS · Owner WebAuthn renewal during pause, single-use concurrency, CSRF/origin, isolated audit, business denial and reopening.");
 }finally{await dbProxy.dispose();}
}
const missingArgs={get_task:{task_id:"synthetic-missing"},list_task_relations:{task_id:"synthetic-missing"},get_area:{area_id:"synthetic-missing"},get_project:{project_id:"synthetic-missing"},get_calendar_event:{event_id:"synthetic-missing"},get_account:{account_id:"synthetic-missing"},get_transaction:{transaction_id:"synthetic-missing"},get_obligation:{obligation_id:"synthetic-missing"},get_goal:{goal_id:"synthetic-missing"},get_financial_day_projection:{date:"2026-11-15"},search_all:{query:"synthetic"},search_shopping_catalog:{query:"synthetic"},get_shopping_price_history:{presentation_id:"synthetic-missing"},compare_shopping_prices:{product_id:"synthetic-missing"},preview_shopping_import:{items:[]},find_shopping_receipt_candidates:{lines:[]},get_shopping_reconciliation:{receipt_id:"synthetic-missing"}};
try{
 const built=JSON.parse(readFileSync(build,"utf8"));
 writeFileSync(config,JSON.stringify({name:"veo-isolated-worker-check",main:resolve(root,"dist/server",built.main),no_bundle:true,rules:built.rules,compatibility_date:built.compatibility_date,compatibility_flags:built.compatibility_flags,assets:{directory:resolve(root,"dist/server",built.assets.directory)},vars:{...(recoveryMode?{VEO_WRITE_MODE:"open"}:{}),...(maintenanceAuthorizationMode?{VEO_WRITE_MODE:"paused",MCP_BUSINESS_WRITES_ENABLED:"true",MCP_PRODUCTION_EXECUTION_ENABLED:"true",MCP_PRODUCTION_EXECUTION_RELEASE_ID:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim()}:{}),MCP_OWNER_USER_ID:actor.userId,MCP_OWNER_EMAIL:actor.email,MCP_SITE_PROJECT_ID:syntheticSiteProjectId,MCP_PROPOSALS_ENABLED:"true",MCP_EXTENDED_READS_ENABLED:"true",MCP_APPROVAL_ORIGIN:base,MCP_SCHEMA_INSTALL_ORIGIN:base,MCP_APPROVAL_CREDENTIALS:JSON.stringify([key.pin])},d1_databases:[{binding:"DB",database_name:"synthetic-worker-db",database_id:"00000000-0000-4000-8000-000000000000"}],dev:{ip:"127.0.0.1",local_protocol:"https"}}));
 proxy=await getPlatformProxy({configPath:config,envFiles:[],persist:{path:join(persist,"v3")},remoteBindings:false});
 const files=sitesMode
  ? [...sitesMigrationProjection(join(root,"drizzle")).filter(item=>Number(item.file.slice(0,4))<=7),...readdirSync(join(root,"tests/fixtures/sites-phase2-migrations")).sort().map(file=>({file,sql:readFileSync(join(root,"tests/fixtures/sites-phase2-migrations",file),"utf8")}))]
  : readdirSync(join(root,"drizzle")).filter(file=>/^\d{4}.*\.sql$/.test(file)).sort().map(file=>({file,sql:readFileSync(join(root,"drizzle",file),"utf8")}));
 for(const file of files)await proxy.env.DB.batch(unstable_splitSqlQuery(file.sql).map(sql=>proxy.env.DB.prepare(sql)));
 if(!sitesMode)await proxy.env.DB.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic-owner')").bind(MCP_SCHEMA_MANIFEST.version,MCP_SCHEMA_MANIFEST.digest).run();
 if(sitesMode){
  const createdAt="2026-11-24T12:00:00.000Z";
  await proxy.env.DB.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").bind("synthetic-worker-account",actor.userId,"Synthetic worker account","bank",10000,"2026-11-01",createdAt,createdAt).run();
  await proxy.env.DB.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").bind("synthetic-worker-category",actor.userId,"Synthetic worker category","expense",createdAt,createdAt).run();
  await proxy.env.DB.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind("synthetic-worker-budget",actor.userId,"2026-11","synthetic-worker-category",5000,createdAt,createdAt).run();
  await proxy.env.DB.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("synthetic-worker-transaction",actor.userId,"expense","synthetic-worker-account",1000,"2026-11-24","confirmed","synthetic-worker-category","Synthetic expense",createdAt,createdAt).run();
  await proxy.env.DB.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").bind("synthetic-worker-task",actor.userId,"Synthetic preserved task",createdAt,createdAt).run();
 }
 if(recoveryMode){
  const db=proxy.env.DB,stamp=new Date().toISOString(),date=dateInTimeZone(new Date(),"America/Santo_Domingo");
  await db.batch([
   db.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES('synthetic-space',?,'Synthetic',1,?,?)").bind(actor.userId,stamp,stamp),
   db.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at) VALUES('synthetic-account',?,'Synthetic','bank','DOP',100000,'2020-01-01',0,?,?)").bind(actor.userId,stamp,stamp),
   db.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES('synthetic-assignment',?,'synthetic-space','synthetic-account',?)").bind(actor.userId,stamp),
   db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,fee_minor,description,created_at,updated_at) VALUES('synthetic-in',?,'income','synthetic-account',10000,?,0,'Synthetic',?,?)").bind(actor.userId,date,stamp,stamp),
   db.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,fee_minor,description,created_at,updated_at) VALUES('synthetic-out',?,'expense','synthetic-account',4000,?,25,'Synthetic',?,?)").bind(actor.userId,date,stamp,stamp),
   db.prepare("INSERT INTO finance_fund_flows(id,owner_id,kind,currency,space_id,created_at,updated_at) VALUES('synthetic-flow',?,'third_party','DOP','synthetic-space',?,?)").bind(actor.userId,stamp,stamp),
   ...[["synthetic-in","origin"],["synthetic-out","settlement"]].map(([id,role])=>db.prepare("INSERT INTO finance_fund_flow_links(id,owner_id,flow_id,transaction_id,role,created_at) VALUES(?,?,'synthetic-flow',?,?,?)").bind("link-"+id,actor.userId,id,role,stamp))
  ]);
 }
 await proxy.dispose();proxy=undefined;
 const startWorker=async()=>{
  worker=await unstable_dev(resolve(root,"dist/server",built.main),{config,envFiles:[],moduleRoot:join(root,"dist/server"),local:true,ip:"127.0.0.1",port,inspectorPort:0,localProtocol:"https",bundle:false,persistTo:persist,logLevel:"error",experimental:{forceLocal:true,watch:false,disableDevRegistry:true,disableExperimentalWarning:true,enableContainers:false,showInteractiveDevSession:false}});
 };
 const setMode=async(mode)=>{
  await worker.stop();worker=undefined;
  const runtime=JSON.parse(readFileSync(config,"utf8"));runtime.vars.VEO_WRITE_MODE=mode;
  writeFileSync(config,JSON.stringify(runtime));await startWorker();
 };
 await startWorker();
 if(maintenanceAuthorizationMode){
  await verifyMaintenanceAuthorization(setMode);
 }else if(recoveryMode){
  const plan=await request("/api/admin/mcp-schema");assert.equal(plan.status,200,plan.text);
  assert.equal(plan.json.maintenance.recoveryReadOnly,true);assert.equal(plan.json.maintenance.installAllowed,false);
  assert.equal(plan.json.ready,true);
  const state=await request("/api/state");assert.equal(state.status,200,state.text);
  const finance=state.json.finance, budget=await tool("get_budget",{month:dateInTimeZone(new Date(),"America/Santo_Domingo").slice(0,7),finance_space_id:"synthetic-space"});
  const date=dateInTimeZone(new Date(),"America/Santo_Domingo"),snapshot=calculateFinanceAvailabilityAtDate(finance,date,true,date);
  assert.equal(finance.summary.liquidMinor,105975);assert.equal(finance.summary.uncommittedMinor,99975);
  assert.equal(snapshot.thirdPartyOutstandingMinor,6000);assert.equal(snapshot.uncommittedMinor,99975);
  assert.equal(budget.summary.liquidMinor,finance.summary.liquidMinor);assert.equal(budget.summary.uncommittedMinor,finance.summary.uncommittedMinor);
  assert.equal(budget.fundFlowAccounting.thirdPartyOutstandingMinor,6000);
  const denied=await Promise.all(Array.from({length:12},()=>request("/api/action",{action:"synthetic-test-only"})));
  assert.ok(denied.every(result=>result.status===503));
  const csrf={origin:base,cookie:plan.headers["set-cookie"][0].split(";")[0],"x-veo-schema-csrf":plan.json.csrfToken};
  assert.equal((await request("/api/admin/mcp-schema",{action:"install",manifestVersion:MCP_SCHEMA_MANIFEST.version,manifestDigest:MCP_SCHEMA_MANIFEST.digest,schemaDigest:plan.json.schemaDigest},csrf)).status,409);
  assert.equal((await request("/api/notifications")).status,503);
  assert.equal((await request("/api/mcp/authorization",{action:"challenge"})).status,503,"Recovery cannot renew business authorization");
  const locked=await getPlatformProxy({configPath:config,envFiles:[],persist:{path:join(persist,"v3")},remoteBindings:false});
  try{
   await locked.env.DB.batch([
    locked.env.DB.prepare("INSERT INTO privacy_settings(owner_id,app_lock_enabled,finance_lock_enabled,updated_at) VALUES(?,1,1,?)").bind(actor.userId,Date.now()),
    locked.env.DB.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at) VALUES('synthetic-recovery-key',?,?,?,?,?,?)").bind(actor.userId,key.pin.id,key.pin.publicKey,0,"Synthetic",Date.now()),
   ]);
   assert.equal((await request("/api/state")).status,423,"Privacy remains locked without a session");
   assert.equal((await request("/api/backup")).status,423);
   const status=await request("/api/privacy");assert.equal(status.status,200,status.text);
   const cookies=new Map();
   const saveCookies=response=>{for(const value of response.headers["set-cookie"]||[]){const pair=value.split(";",1)[0],index=pair.indexOf("=");cookies.set(pair.slice(0,index),pair.slice(index+1));}};
   const cookie=()=>[...cookies].map(([name,value])=>`${name}=${value}`).join("; ");
   saveCookies(status);
   const privacyPost=(body)=>request("/api/privacy",body,{origin:base,cookie:cookie(),"x-veo-csrf":status.json.csrfToken});
   assert.equal((await privacyPost({action:"challenge",purpose:"settings"})).status,503,"Recovery cannot change privacy settings");
   for(const level of ["app","finance"]){
    const challenge=await privacyPost({action:"challenge",purpose:`unlock_${level}`});assert.equal(challenge.status,200,challenge.text);
    const invalid=await privacyPost({action:"unlock",level,challenge:challenge.json.challenge,proof:{}});assert.equal(invalid.status,403);
    const fresh=await privacyPost({action:"challenge",purpose:`unlock_${level}`});assert.equal(fresh.status,200,fresh.text);
    const unlock=await privacyPost({action:"unlock",level,challenge:fresh.json.challenge,proof:key.assertion(fresh.json.challenge)});
    assert.equal(unlock.status,200,unlock.text);saveCookies(unlock);
    assert.equal((await privacyPost({action:"unlock",level,challenge:fresh.json.challenge,proof:key.assertion(fresh.json.challenge)})).status,403,"Assertions cannot be replayed");
   }
   const unlocked=await request("/api/state",undefined,{cookie:cookie()});assert.equal(unlocked.status,200,unlocked.text);
   assert.equal(unlocked.json.finance.summary.uncommittedMinor,99975);
   assert.equal((await request("/api/action",{action:"synthetic-test-only"},{cookie:cookie()})).status,503);
  }finally{await locked.dispose();}
  console.log("PASS · Recovery build v34: business writes and installer denied, UI/MCP financial parity and verified WebAuthn unlock for both privacy levels.");
 }else{
 const capabilities=await tool("get_capabilities");assert.equal(capabilities.businessWritesEnabled,false);assert.equal(capabilities.tools.length,52);
 let successful=0,notFound=0;for(const definition of MCP_TOOL_DEFINITIONS){assert.equal(definition.annotations.readOnlyHint,true);if(sitesMode&&definition.name.includes("shopping_"))continue;const result=await tool(definition.name,missingArgs[definition.name]||{});if(result.error){assert.equal(result.error,"not_found",definition.name);notFound++;}else successful++;}assert.equal(successful+notFound,sitesMode?32:39);
 const references=await tool("validate_references");assert.equal(references.valid,true);if(!sitesMode)assert.ok(Object.values(references.checked).every(value=>value===0));
 const siteBaseline=sitesMode?{references,account:await tool("get_account",{account_id:"synthetic-worker-account",as_of:"2026-11-24"}),budget:await tool("get_budget",{month:"2026-11",limit:20})}:null;
 const home=await tool("get_configuration",{section:"home"});assert.equal(home.home?.taskOrganization?.available,!sitesMode);assert.ok(Array.isArray(home.home?.taskOrganization?.profiles?.strict));
 const preSetupHealth=await tool("get_change_plan_health");if(sitesMode)assert.equal(preSetupHealth.error,"migration_required");else assert.equal(preSetupHealth.metadataReady,false);
 console.log(`PASS · ${sitesMode?32:39} read tools through the built Worker (${successful} valid, ${notFound} expected not_found); ${sitesMode ? "synthetic Site data seeded for preservation checks" : "no business rows"}.`);
 if(sitesMode){
  const beforeInstall=await request("/api/admin/mcp-schema");assert.equal(beforeInstall.status,200,beforeInstall.text);assert.equal(beforeInstall.json.compatible,true,JSON.stringify(beforeInstall.json));assert.equal(beforeInstall.json.ready,false);assert.ok(beforeInstall.json.objectsToAdd.length>100);assert.ok(beforeInstall.json.objectsToAdd.some((item)=>item.name==="shopping_products"));assert.ok(beforeInstall.json.objectsToAdd.some((item)=>item.name==="mcp_stage_shopping_products"));
  assert.equal(beforeInstall.json.maintenance.writesSuspended,false);
  const openHeaders={origin:base,cookie:beforeInstall.headers["set-cookie"][0].split(";")[0],"x-veo-schema-csrf":beforeInstall.json.csrfToken};
  const installBody={action:"install",manifestVersion:MCP_SCHEMA_MANIFEST.version,manifestDigest:MCP_SCHEMA_MANIFEST.digest,schemaDigest:beforeInstall.json.schemaDigest};
  assert.equal((await request("/api/admin/mcp-schema",installBody,openHeaders)).status,409,"No DDL without suspension");
  await setMode("paused");
  const pausedPlan=await request("/api/admin/mcp-schema");assert.equal(pausedPlan.json.maintenance.writesSuspended,true);
  assert.equal(pausedPlan.json.maintenance.installAllowed,true);
  const denied=await Promise.all(Array.from({length:12},()=>request("/api/action",{action:"synthetic-test-only"})));
  assert.ok(denied.every(response=>response.status===503&&response.json.error==="writes_suspended"));
  assert.equal((await request("/api/notifications")).status,503);
  assert.equal((await request("/api/finance/fund-flows/prepare",{})).status,503);
  const preInstallPrivacy=await request("/api/privacy");
  assert.equal(preInstallPrivacy.status,503,"An unrecognized synthetic schema keeps privacy closed");
  const pausedTools=await request("/mcp",{jsonrpc:"2.0",id:1,method:"tools/list",params:{_meta:{"io.modelcontextprotocol/protocolVersion":MCP_PROTOCOL_VERSION,"io.modelcontextprotocol/clientInfo":{name:"synthetic-pause-check",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}}},{"MCP-Protocol-Version":MCP_PROTOCOL_VERSION,"Mcp-Method":"tools/list"});
  assert.equal(pausedTools.status,200,pausedTools.text);
  assert.ok(!JSON.stringify(pausedTools.json).includes("prepare_change_plan"),"MCP proposals are unavailable while paused");
  const csrfCookie=pausedPlan.headers["set-cookie"][0].split(";")[0],adminHeaders={origin:base,cookie:csrfCookie,"x-veo-schema-csrf":pausedPlan.json.csrfToken};
  assert.equal((await request("/api/admin/mcp-schema",{action:"install",manifestVersion:MCP_SCHEMA_MANIFEST.version,manifestDigest:MCP_SCHEMA_MANIFEST.digest,sql:"DROP TABLE home_tasks"},adminHeaders)).status,400);
  const install=await request("/api/admin/mcp-schema",{action:"install",manifestVersion:MCP_SCHEMA_MANIFEST.version,manifestDigest:MCP_SCHEMA_MANIFEST.digest,schemaDigest:beforeInstall.json.schemaDigest},adminHeaders);assert.equal(install.status,200,install.text);assert.equal(install.json.ready,true);assert.equal(install.json.status,"installed");
  assert.equal((await request("/api/privacy")).status,200,"Privacy reads remain available without writes after schema installation");
  const repeat=await request("/api/admin/mcp-schema",{action:"install",manifestVersion:MCP_SCHEMA_MANIFEST.version,manifestDigest:MCP_SCHEMA_MANIFEST.digest,schemaDigest:install.json.schemaDigest},adminHeaders);assert.equal(repeat.status,200,repeat.text);assert.equal(repeat.json.status,"already_ready");
  const account=await tool("get_account",{account_id:"synthetic-worker-account",as_of:"2026-11-24"});assert.equal(account.account.id,"synthetic-worker-account");assert.equal(account.account.balanceMinor,9000);
  const budget=await tool("get_budget",{month:"2026-11",limit:20});assert.equal(budget.summary.budgetRemainingMinor,4000);
  assert.equal(JSON.stringify(account),JSON.stringify(siteBaseline.account),"Installer changed the synthetic account read.");
  assert.equal(JSON.stringify(budget),JSON.stringify(siteBaseline.budget),"Installer changed the synthetic budget read.");
  assert.equal(JSON.stringify(await tool("validate_references")),JSON.stringify(siteBaseline.references),"Installer changed reference validation.");
  let shoppingReads=0;for(const definition of MCP_TOOL_DEFINITIONS.filter((item)=>item.name.includes("shopping_"))){const result=await tool(definition.name,missingArgs[definition.name]||{});if(result.error)assert.equal(result.error,"not_found",definition.name);shoppingReads++;}assert.equal(shoppingReads,7);
  console.log(`PASS · All 7 Shopping read tools execute after installing the v${MCP_SCHEMA_MANIFEST.version} manifest on a synthetic Sites schema.`);
  await setMode("open");
  const reopened=await request("/api/admin/mcp-schema");assert.equal(reopened.json.maintenance.writesSuspended,false);
  assert.equal((await tool("get_budget",{month:"2026-11",limit:20})).summary.budgetRemainingMinor,4000);
  const postInstallHealth=await tool("get_change_plan_health");assert.equal(postInstallHealth.schemaReady,true);assert.equal(postInstallHealth.metadataReady,false,"Schema install must not bootstrap proposal metadata implicitly.");assert.equal(postInstallHealth.businessWritesEnabled,false);
  console.log("PASS · Suspension blocked UI, MCP proposals and notification writes; the fixed installer worked only while paused and reopening preserved reads.");
  console.log("PASS · The Worker installed the fixed MCP DDL through its D1 binding on a synthetic Site phase-2 schema; re-run was idempotent and finance reads remained stable.");
 }
 const privacyBootstrap=await request("/api/privacy");assert.equal(privacyBootstrap.status,200,"Privacy bootstrap must succeed: "+privacyBootstrap.text);assert.ok(privacyBootstrap.json?.csrfToken,"Privacy bootstrap must initialize the synthetic device and CSRF token.");
 const notificationBootstrap=await request("/api/notifications?state=all");assert.equal(notificationBootstrap.status,200,notificationBootstrap.text);assert.equal(notificationBootstrap.headers["cache-control"],"private, no-store, max-age=0");assert.equal(notificationBootstrap.json.settings.internalEnabled,true);assert.equal(notificationBootstrap.json.settings.dailySummaryEnabled,true);assert.equal(notificationBootstrap.json.settings.weeklySummaryEnabled,true);assert.ok(notificationBootstrap.json.defaults.modules.includes("shopping"));
 const notificationCookies=notificationBootstrap.headers["set-cookie"],notificationCookie=Array.isArray(notificationCookies)?notificationCookies.map(value=>value.split(";",1)[0]).join("; "):String(notificationCookies||"").split(";",1)[0],notificationHeaders={origin:base,cookie:notificationCookie,"x-veo-notification-csrf":notificationBootstrap.json.csrfToken};
 const notificationPatch={action:"settings.update",settings:{dailySummaryEnabled:false}};assert.equal((await request("/api/notifications",notificationPatch,{...notificationHeaders,"x-veo-notification-csrf":"invalid"})).status,403);assert.equal((await request("/api/notifications",notificationPatch,notificationHeaders)).status,200);assert.equal((await request("/api/notifications?state=all")).json.settings.dailySummaryEnabled,false);assert.equal((await request("/api/notifications",{action:"settings.update",settings:{dailySummaryEnabled:true}},notificationHeaders)).status,200);
 console.log("PASS · Worker internal notification API enforces no-store, internal defaults and origin/CSRF, and persists only synthetic notification preferences.");
 // Regression: owner enrollment precedes the first proposal in the actual setup guide.
 const enrollment=await request("/api/mcp/enrollment"),enrollmentHeaders={origin:base,cookie:enrollment.headers["set-cookie"][0].split(";")[0],"x-veo-csrf":enrollment.json.csrfToken};
 assert.equal((await tool("get_change_plan_health")).metadataReady,false,"Enrollment GET must not initialize metadata");
 assert.equal((await request("/api/mcp/enrollment",{action:"options"},{...enrollmentHeaders,"x-veo-csrf":"bad"})).status,403);
 assert.equal((await tool("get_change_plan_health")).metadataReady,false,"Denied enrollment must not initialize metadata");
 const options=await request("/api/mcp/enrollment",{action:"options"},enrollmentHeaders);assert.equal(options.status,200,options.text);
 const candidate=await request("/api/mcp/enrollment",{action:"candidate",challenge:options.json.publicKey.challenge,proof:key.registration(options.json.publicKey.challenge)},enrollmentHeaders);assert.equal(candidate.status,200,candidate.text);assert.equal(candidate.json.trusted,false);
 assert.equal((await tool("get_change_plan_health")).metadataReady,true);
 const plan=await tool("prepare_change_plan",{actions:[{actionId:"t",kind:"task.create",input:{title:"Synthetic Worker approval"}}],idempotency_key:"worker-prepare"});assert.ok(plan.proposalId);
 assert.equal((await tool("get_change_plan_health")).metadataReady,true);
 assert.equal((await tool("get_financial_integrity_report",{month:new Date().toISOString().slice(0,7)})).status,"consistent");
 assert.equal((await tool("prepare_change_plan",{actions:[{actionId:"t",kind:"task.create",input:{title:"Synthetic Worker approval"}}],idempotency_key:"worker-prepare"})).proposalId,plan.proposalId);
 const path="/api/mcp/proposals/"+plan.proposalId,bootstrap=await request(path);assert.equal(bootstrap.status,200,bootstrap.text);assert.equal(bootstrap.json.credentialConfigured,true,"Synthetic test credential was not configured");const cookie=bootstrap.headers["set-cookie"][0].split(";")[0],csrf=bootstrap.json.csrfToken;
 const headers={origin:base,cookie,"x-veo-csrf":csrf};
 assert.equal((await request(path,{action:"challenge",digest:plan.digest,revision:1},{...headers,"x-veo-csrf":"bad"})).status,403);
 const challenge=await request(path,{action:"challenge",digest:plan.digest,revision:1},headers);assert.equal(challenge.status,200,challenge.text);
 const proof=key.assertion(challenge.json.publicKey.challenge);const approved=await request(path,{action:"approve",digest:plan.digest,revision:1,challenge:challenge.json.publicKey.challenge,proof},headers);assert.equal(approved.status,200,approved.text);assert.equal(approved.json.proposal.state,"APPROVED");
 assert.equal((await tool("commit_approved_change_plan",{proposal_id:plan.proposalId,revision:1,digest:plan.digest,idempotency_key:"worker-commit"})).error,"writes_disabled");
 assert.equal((await tool("search_tasks",{query:"Synthetic Worker approval",status:"all"})).items.length,0);
 const page=await request("/approvals/"+plan.proposalId);assert.equal(page.status,200);assert.equal(page.headers["x-frame-options"],"DENY");assert.ok(String(page.headers["content-security-policy"]).includes("frame-ancestors 'none'"));
 console.log("PASS · Worker WebAuthn cryptography, CSRF, candidate-only enrollment, anti-framing and closed MCP execution gate.");
 // Fresh QA acceptance through the transport: revision/cancellation must survive
 // independent requests without turning staging into persisted business rows.
 const invalidRevision=await tool("revise_change_plan",{proposal_id:plan.proposalId,expected_revision:1,actions:[{actionId:"t",kind:"task.create",input:{title:""}}]});
 assert.equal(invalidRevision.error,"invalid_input");
 assert.equal((await tool("get_approval_status",{proposal_id:plan.proposalId})).state,"APPROVED");
 const missingReference=await tool("revise_change_plan",{proposal_id:plan.proposalId,expected_revision:1,actions:[{actionId:"t",kind:"task.update",input:{id:"synthetic-missing",title:"Synthetic missing reference"}}]});
 // Typed domain failure must retain the approved head and its authorization.
 assert.equal(missingReference.error,"reference_not_found");
 const preserved=await tool("get_pending_proposal",{proposal_id:plan.proposalId});assert.equal(preserved.revision,1);assert.equal(preserved.digest,plan.digest);assert.equal(preserved.state,"APPROVED");
 const revised=await tool("revise_change_plan",{proposal_id:plan.proposalId,expected_revision:1,actions:[{actionId:"t",kind:"task.create",input:{title:"Synthetic Worker revised preview"}}]});
 assert.equal(revised.revision,2);assert.notEqual(revised.digest,plan.digest);
 assert.equal((await tool("get_pending_proposal",{proposal_id:plan.proposalId,revision:1})).state,"INVALIDATED");
 assert.equal((await tool("cancel_change_plan",{proposal_id:plan.proposalId,expected_revision:1})).error,"stale_proposal");
 const reloaded=await request(path);assert.equal(reloaded.status,200);assert.equal(reloaded.json.proposal.revision,2);assert.equal(reloaded.json.proposal.digest,revised.digest);
 const originalRetry=await tool("prepare_change_plan",{actions:[{actionId:"t",kind:"task.create",input:{title:"Synthetic Worker approval"}}],idempotency_key:"worker-prepare"});
 assert.equal(originalRetry.proposalId,plan.proposalId);assert.equal(originalRetry.revision,1);assert.equal(originalRetry.digest,plan.digest);
 assert.equal((await tool("cancel_change_plan",{proposal_id:plan.proposalId,expected_revision:2})).state,"CANCELLED");
 assert.equal((await tool("get_approval_status",{proposal_id:plan.proposalId})).state,"CANCELLED");
 assert.equal((await tool("commit_approved_change_plan",{proposal_id:plan.proposalId,revision:2,digest:revised.digest,idempotency_key:"cancelled-worker-commit"})).error,"writes_disabled");
 const afterPreview=await tool("validate_references");assert.equal(afterPreview.valid,true);if(sitesMode)assert.equal(JSON.stringify(afterPreview),JSON.stringify(siteBaseline.references));else assert.ok(Object.values(afterPreview.checked).every(value=>value===0));
 const homeConfiguration=await tool("get_configuration",{section:"home"});
 assert.equal(homeConfiguration.home?.taskOrganization?.available,true);
 assert.ok(Array.isArray(homeConfiguration.home?.taskOrganization?.profiles?.strict));
 assert.equal((await tool("get_change_plan_health")).staging.total,0);
 console.log("PASS · Worker revision, stale cancellation, request reload, original idempotency, cancellation and zero business effects.");
 const permitBootstrap=await request("/api/mcp/qa-permit");assert.equal(permitBootstrap.status,200);assert.equal(permitBootstrap.json.armed,false);assert.equal(permitBootstrap.json.businessWritesEnabled,false);
 const permitHeaders={origin:base,cookie:permitBootstrap.headers["set-cookie"][0].split(";")[0],"x-veo-csrf":permitBootstrap.json.csrfToken};
 assert.equal((await request("/api/mcp/qa-permit",{action:"options"},{...permitHeaders,"x-veo-csrf":"bad"})).status,403);
 assert.equal((await request("/api/mcp/qa-permit",{action:"options"},permitHeaders)).json.error,"writes_disabled");
 const permitPage=await request("/approvals/qa-permit");assert.equal(permitPage.status,200);assert.equal(permitPage.headers["x-frame-options"],"DENY");
 console.log("PASS · Administrative QA permit route is unarmed, owner/CSRF guarded and cannot activate execution.");
 const ca=join(temp,"localhost-ca.pem");writeFileSync(ca,certificate);
 await new Promise((resolveChild,reject)=>{const child=spawn(process.execPath,["--dns-result-order=ipv4first",join(root,"scripts/qa-v2.mjs")],{cwd:root,env:{...process.env,QA_BASE_URL:base,QA_OWNER_USER_ID:actor.userId,QA_OWNER_EMAIL:actor.email,NODE_EXTRA_CA_CERTS:ca},stdio:["ignore","pipe","pipe"]});child.stdout.on("data",chunk=>process.stdout.write(chunk));child.stderr.on("data",chunk=>process.stderr.write(chunk));child.once("error",reject);child.once("exit",code=>code===0?resolveChild():reject(Error("Local UI QA failed")));});
 console.log(`Worker integration verified (${sitesMode?"Sites schema projection":"full migration chain"}) with synthetic data and a self-signed loopback certificate; no remote database or Site contacted. Human/platform approval remains unverified.`);
 }
}finally{agent.destroy();await worker?.stop();await proxy?.dispose();const target=resolve(temp);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes("veo-worker-verification-"));rmSync(target,{recursive:true,force:true,maxRetries:8,retryDelay:150});}
