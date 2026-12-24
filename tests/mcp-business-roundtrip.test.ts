import test from "node:test";
import {testDatabase} from "./helpers/d1.ts";
import {businessRoundTrip} from "./helpers/business-roundtrip.ts";
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import assert from "node:assert/strict";
import {getPlatformProxy,unstable_splitSqlQuery} from "wrangler";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
test("all proposal actions: signed proposal, execution, exact persistence, read-back, audit and replay (SQLite isolated)",async()=>{
 const f=testDatabase();try{await businessRoundTrip(f.database);}finally{f.close();}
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
