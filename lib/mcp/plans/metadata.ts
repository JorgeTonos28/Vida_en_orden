import type { DomainDatabase } from "../../domain/context.ts";
import type { McpReadDatabase } from "../read-service.ts";
import { BUSINESS_TABLES } from "./tables.ts";
import { PlanError } from "./types.ts";
import { MCP_SCHEMA_MANIFEST } from "../schema/manifest.generated.ts";

export const MCP_METADATA_VERSION = 1 as const;
export type RuntimeMetadata = { installation_id:string; business_revision:number; metadata_version:number };

export async function runtimeMetadata(database:McpReadDatabase):Promise<RuntimeMetadata|null>{
 try{return await database.prepare("SELECT installation_id,business_revision,metadata_version FROM mcp_installation WHERE id=1").first<RuntimeMetadata>();}
 catch{throw new PlanError("migration_required","Falta la migración de metadatos MCP; aplicar el esquema completo.",503);}
}

/** Read-only schema check shared by proposal preparation and explicit credential registration. */
export async function requireRuntimeSchema(database:McpReadDatabase){
 const entries=await database.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','trigger','index')").all<{name:string}>();
 const names=new Set(entries.results.map(row=>row.name));
 const expected=["mcp_installation","mcp_schema_installation","mcp_proposal_heads","mcp_proposals","mcp_approval_challenges","mcp_approvals","mcp_executions","mcp_execution_guards","mcp_plan_audit","mcp_registration_challenges","mcp_prepare_requests","mcp_stage_leases","mcp_approval_evidence",...BUSINESS_TABLES.flatMap(table=>[table.name,`mcp_stage_${table.name}`,...["insert","update","delete"].map(event=>`mcp_revision_${table.name}_${event}`)])];
 if([...expected,"audit_log_seed_context_idx"].some(name=>!names.has(name)))throw new PlanError("migration_required","Faltan tablas, triggers o índice de contexto de auditoría; aplicar todas las migraciones.",503);
 const obligationColumns=["income_payment_mode","expense_payment_mode","stopped_from_month","income_reliable","concept_id","budget_coverage_scope"];
 for(const table of ["finance_obligations","mcp_stage_finance_obligations"]){
  const info=await database.prepare(`PRAGMA table_info(${table})`).all<{name:string}>();
  const columns=new Set(info.results.map(row=>row.name));
  if(obligationColumns.some(column=>!columns.has(column)))throw new PlanError("migration_required","Faltan migraciones de modalidades, detención y certeza de ingresos.",503);
 }
 for(const [table,required] of [["mcp_installation",["metadata_version"]],["mcp_plan_audit",["metrics"]],["mcp_schema_installation",["manifest_version","manifest_digest","installed_at","installed_by"]]] as const){
  const info=await database.prepare(`PRAGMA table_info(${table})`).all<{name:string}>();
  const columns=new Set(info.results.map(row=>row.name));
  if(required.some(column=>!columns.has(column)))throw new PlanError("migration_required","Faltan columnas del contrato MCP vigente.",503);
 }
 for(const [table,column] of [["finance_settings","recharge_tax_rate_bps"],["finance_transactions","recharge_tax_minor"],["mcp_stage_finance_settings","recharge_tax_rate_bps"],["mcp_stage_finance_transactions","recharge_tax_minor"]] as const){
  const info=await database.prepare(`PRAGMA table_info(${table})`).all<{name:string}>();
  if(!info.results.some(row=>row.name===column))throw new PlanError("migration_required","Faltan columnas de contabilización de recargas en el manifiesto MCP vigente.",503);
 }
 try {
  const installed=await database.prepare("SELECT manifest_version,manifest_digest FROM mcp_schema_installation WHERE id=1").first<{manifest_version:number;manifest_digest:string}>();
  if(!installed||installed.manifest_version!==MCP_SCHEMA_MANIFEST.version||installed.manifest_digest!==MCP_SCHEMA_MANIFEST.digest)throw new PlanError("migration_required","El manifiesto MCP instalado no coincide con este release; completa la actualización de esquema antes de usar el motor.",503);
 } catch(error) {
  if(error instanceof PlanError)throw error;
  throw new PlanError("migration_required","Falta la marca del manifiesto MCP instalado.",503);
 }
 for(const table of ["finance_transactions","mcp_stage_finance_transactions"]){
  const info=await database.prepare(`PRAGMA table_info(${table})`).all<{name:string}>();
  if(!["distribution_revision","obligation_coverage_snapshot"].every(column=>info.results.some(row=>row.name===column)))throw new PlanError("migration_required","Faltan columnas de revisión de distribuciones; aplicar las migraciones MCP vigentes.",503);
 }
 await runtimeMetadata(database);
}

/** Only explicit authenticated prepare or enrollment POST calls this. No DDL or business DML. */
export async function initializeRuntimeMetadata(database:DomainDatabase,owner:string,now:number){
 const current=await runtimeMetadata(database);
 if(current?.metadata_version===MCP_METADATA_VERSION)return current;
 if(current&&current.metadata_version!==0)throw new PlanError("metadata_version_unsupported","Versión de metadatos no compatible; no se degrada automáticamente.",503);
 const pending="EXISTS(SELECT 1 FROM mcp_installation WHERE id=1 AND metadata_version=0)";
 await database.batch([
  database.prepare("INSERT OR IGNORE INTO mcp_installation(id,installation_id,business_revision,metadata_version) VALUES(?,?,0,0)").bind(1,crypto.randomUUID().replaceAll("-","")),
  database.prepare(`UPDATE mcp_proposals SET state='INVALIDATED' WHERE state IN ('VALIDATED','PENDING_APPROVAL','APPROVED') AND ${pending}`),
  database.prepare(`DELETE FROM mcp_approvals WHERE ${pending}`),
  database.prepare(`DELETE FROM mcp_approval_challenges WHERE ${pending}`),
  ...BUSINESS_TABLES.map(table=>database.prepare(`DELETE FROM mcp_stage_${table.name} WHERE ${pending}`)),
  database.prepare(`DELETE FROM mcp_stage_leases WHERE ${pending}`),
  database.prepare(`DELETE FROM mcp_execution_guards WHERE ${pending}`),
  database.prepare(`INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) SELECT ?,?,'system:metadata',0,'metadata_initialized',?,? WHERE ${pending}`).bind(crypto.randomUUID(),owner,now,JSON.stringify({version:MCP_METADATA_VERSION})),
  database.prepare("UPDATE mcp_installation SET metadata_version=? WHERE id=1 AND metadata_version=0").bind(MCP_METADATA_VERSION),
 ]);
 const result=await runtimeMetadata(database);
 if(result?.metadata_version!==MCP_METADATA_VERSION)throw new PlanError("metadata_initialization_failed","No se confirmó la inicialización de metadatos.",503);
 return result;
}

export async function requireRuntimeMetadata(database:McpReadDatabase){
 const info=await runtimeMetadata(database);
 if(info?.metadata_version!==MCP_METADATA_VERSION)throw new PlanError("initialization_required","Inicia el registro de tu autenticador o prepara una propuesta propia para inicializar metadatos; las lecturas no lo hacen.",503);
 return info;
}
