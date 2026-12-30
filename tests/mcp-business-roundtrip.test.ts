import test from "node:test";
import {businessRoundTrip} from "./helpers/business-roundtrip.ts";
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import assert from "node:assert/strict";
import {getPlatformProxy,unstable_splitSqlQuery} from "wrangler";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { createHash } from "node:crypto";
import { createSqliteD1 } from "../platform/sqlite/d1.ts";
import { createSyntheticBackup, restoreSyntheticBackup } from "../platform/sqlite/backup.ts";
import { initializeSyntheticStore, type SyntheticStore } from "../platform/sqlite/store.ts";

function tableDigests(store: SyntheticStore) {
 const tables=store.sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
 return Object.fromEntries(tables.map(({name})=>{
  const table=String(name),quoted='"'+table.replaceAll('"','""')+'"';
  const rows=store.sqlite.prepare("SELECT * FROM "+quoted).all().map(row=>JSON.stringify(row)).sort();
  return [table,{count:rows.length,digest:createHash("sha256").update(JSON.stringify(rows)).digest("hex")}];
 }));
}

test("all proposal actions and full synthetic backup preserve every table (persistent SQLite)",async()=>{
 const root=mkdtempSync(join(tmpdir(),"veo-domain-recovery-"));
 const live=initializeSyntheticStore(join(root,"live"));
 let restored: SyntheticStore | undefined;
 try {
  await businessRoundTrip(createSqliteD1(live.sqlite));
  const before=tableDigests(live);
  for(const name of ["finance_transactions","finance_transaction_distributions","finance_obligations","finance_fund_flows","audit_log"]) {
   assert.ok(before[name]?.count > 0, "Expected synthetic rows in "+name);
  }
  const backup=join(root,"backup");
  await createSyntheticBackup(live,backup);
  restored=await restoreSyntheticBackup(backup,join(root,"restored"));
  assert.deepEqual(tableDigests(restored),before);
 } finally {
  restored?.close();live.close();
  const target=resolve(root);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes("veo-domain-recovery-"));
  rmSync(target,{recursive:true,force:true,maxRetries:8,retryDelay:100});
 }
});
test("all proposal actions persist the approved delta under real local D1/workerd",async(t)=>{
 const root=mkdtempSync(join(tmpdir(),"veo-all-operations-")),config=join(root,"wrangler.json");let proxy;
 const progress=(stage:string)=>{if(process.env.VEO_TEST_PROGRESS==="1")process.stderr.write(`[synthetic D1] ${stage}\n`);};
 try{
  writeFileSync(config,JSON.stringify({name:"synthetic-all-operations",compatibility_date:"2026-05-15",compatibility_flags:["nodejs_compat"],d1_databases:[{binding:"DB",database_name:"synthetic-business",database_id:"00000000-0000-4000-8000-000000000000"}]}));
  progress("starting workerd");
  proxy=await getPlatformProxy<{DB:D1Database}>({configPath:config,envFiles:[],persist:false,remoteBindings:false});
  progress("workerd ready");
  for(const file of readdirSync(new URL("../drizzle/",import.meta.url)).filter(f=>/^\d{4}.*\.sql$/.test(f)).sort()){await proxy.env.DB.batch(unstable_splitSqlQuery(readFileSync(new URL("../drizzle/"+file,import.meta.url),"utf8")).map(sql=>proxy!.env.DB.prepare(sql)));progress(`migration ${file}`);}
  await proxy.env.DB.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic-owner')").bind(MCP_SCHEMA_MANIFEST.version,MCP_SCHEMA_MANIFEST.digest).run();
  progress("starting shared business roundtrip");
  t.diagnostic(JSON.stringify(await businessRoundTrip(proxy.env.DB)));
 }finally{await proxy?.dispose();const target=resolve(root);assert.ok(target.startsWith(resolve(tmpdir())+sep)&&target.includes("veo-all-operations-"));rmSync(target,{recursive:true,force:true,maxRetries:8,retryDelay:100});}
});
