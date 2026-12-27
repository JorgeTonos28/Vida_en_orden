"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { approvalSections, approvalTabIndexForKey, belongsToApprovalSection, isPendingApproval } from "@/lib/approval-center-view";

type Authorization = { authorizationId: string; authorizedAt: number; expiresAt: number; revokedAt: number | null; scope: string; status: string };
type Proposal = { proposalId: string; revision: number; state: string; current: boolean; createdAt: number; expiresAt: number; risk: string; actionCount: number; actionKinds: string[]; affectedTables: string[]; changedRows: number; financialImpactAvailable: boolean; budgetEffectCount: number; financialWarningCount: number };
type HistoryKind = "authorization" | "operations" | "schema";
type Center = { historyNext: Record<HistoryKind, number | null>; ownerOnly: boolean; authorizationHistory: Authorization[]; proposalHistory: Proposal[]; schema: { currentManifest: { version: number; digest: string }; installed: { version: number; digest: string; installedAt: number; matchesCurrent: boolean } | null; history: Array<{ version: number; installedAt: number; metrics?: Record<string, unknown> }>; officialReviewUrl: string } };
type AuthorizationState = { temporaryAuthorizationActive: boolean; renewalRequired: boolean; businessWritesEnabled: boolean; authorization: Authorization | null; productionExecutionReady: boolean };
type SchemaState = { compatible: boolean; ready: boolean; manifestVersion: number; manifestDigest: string; objectsToAdd: Array<{ kind: "create" | "add_column"; name: string }>; conflicts: Array<{ name: string; reason: string }> };
const dateTime = (value: number) => value ? new Date(value).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "No disponible";
const statusLabel: Record<string, string> = { VALIDATED: "Pendiente de aprobación", PENDING_APPROVAL: "Pendiente de aprobación", APPROVED: "Aprobada; falta ejecución", COMMITTED: "Ejecutada", CANCELLED: "Cancelada", EXPIRED: "Caducada", INVALIDATED: "Reemplazada por otra revisión" };
const proposalUrl = (proposal: Proposal) => `/approvals/${encodeURIComponent(proposal.proposalId)}?revision=${proposal.revision}`;
const pendingProposal = isPendingApproval;
function ProposalHistory({ items, next, loading, more, risk }: {
  items: Proposal[]; next: number | null; loading: boolean; more: () => void; risk: "R3" | "R1/R2";
}) {
  const filtered = items.filter(item => belongsToApprovalSection(item.risk, risk));
  const card = (item: Proposal) => <article key={`${item.proposalId}:${item.revision}`}>
    <div className="approvalHistoryTitle"><b>{statusLabel[item.state] || item.state}</b><span>{item.risk}</span></div>
    <small>Revisión {item.revision} · {dateTime(item.createdAt)} · {item.actionCount} acción(es)</small>
    <small>Operaciones: {item.actionKinds.join(", ") || "No disponible"}</small>
    {item.affectedTables.length > 0 && <small>Áreas: {item.affectedTables.join(", ")}</small>}
    {item.financialImpactAvailable && <small>Impacto financiero: {item.budgetEffectCount} efecto(s) · {item.financialWarningCount} advertencia(s)</small>}
    {pendingProposal(item) && <small>Caduca {dateTime(item.expiresAt)}</small>}
    <a href={proposalUrl(item)}>{pendingProposal(item) ? "Revisar esta propuesta" : "Ver esta revisión"}</a>
  </article>;
  return <><h4 className="approvalSubheading">Pendientes {risk}</h4>
    {filtered.some(pendingProposal) ? <div className="approvalHistory">{filtered.filter(pendingProposal).map(card)}</div> : <div className="empty compactEmpty">No hay propuestas pendientes en las páginas cargadas.</div>}
    <details className="approvalArchive"><summary>Historial {risk}</summary>
      {filtered.some(item => !pendingProposal(item)) ? <div className="approvalHistory">{filtered.filter(item => !pendingProposal(item)).map(card)}</div> : <div className="empty compactEmpty">No hay revisiones cerradas en las páginas cargadas.</div>}
      {next != null && <button type="button" disabled={loading} onClick={more}>Ver más</button>}
    </details>
  </>;
}

export function ApprovalsCenter() {
  const [section, setSection] = useState<"operations" | "authorization" | "schema">("operations");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [loadingHistory, setLoadingHistory] = useState<HistoryKind | null>(null);
  const [historyError, setHistoryError] = useState("");
  const moreHistory = async (key: HistoryKind) => {
    const offset = center?.historyNext[key];
    if (offset == null || loadingHistory) return;
    setLoadingHistory(key);
    setHistoryError("");
    try {
      const response = await fetch(`/api/approvals/center?history=${key}&offset=${offset}`, { credentials: "same-origin", cache: "no-store" });
      const page = await response.json() as Center & { message?: string };
      if (!response.ok) throw new Error(page.message || "No se pudo cargar el historial.");
      setCenter((current) => {
        if (!current) return current;
        const merge = <T,>(old: T[], next: T[], id: (item: T) => string) => {
          const seen = new Set(old.map(id));
          return [...old, ...next.filter((item) => !seen.has(id(item)))];
        };
        return {
          ...current,
          historyNext: { ...current.historyNext, [key]: page.historyNext[key] },
          authorizationHistory: key === "authorization" ? merge(current.authorizationHistory, page.authorizationHistory, (item) => item.authorizationId) : current.authorizationHistory,
          proposalHistory: key === "operations" ? merge(current.proposalHistory, page.proposalHistory, (item) => `${item.proposalId}:${item.revision}`) : current.proposalHistory,
          schema: key === "schema" ? { ...current.schema, history: merge(current.schema.history, page.schema.history, (item) => `${item.version}:${item.installedAt}`) } : current.schema,
        };
      });
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "No se pudo cargar el historial.");
    } finally { setLoadingHistory(null); }
  };
  const [center, setCenter] = useState<Center | null>(null);
  const [authorization, setAuthorization] = useState<AuthorizationState | null>(null);
  const [schema, setSchema] = useState<SchemaState | null>(null);
  const [errors, setErrors] = useState<{ center: string; authorization: string; schema: string }>({ center: "", authorization: "", schema: "" });
  const [message, setMessage] = useState("Cargando estados y registros…");
  useEffect(() => {
    let cancelled = false;
    const recordError = (section: keyof typeof errors, error: unknown) => {
      if (cancelled) return;
      const text = error instanceof Error ? error.message : "No se pudo consultar este estado.";
      setErrors((current) => ({ ...current, [section]: text }));
    };
    Promise.all([
      fetch("/api/approvals/center", { credentials: "same-origin", cache: "no-store" }).then(async (response) => { const data = await response.json() as Center & { message?: string }; if (!response.ok) throw new Error(data.message || "No se pudo cargar el historial."); if (!cancelled) setCenter(data); }).catch((error) => recordError("center", error)),
      fetch("/api/mcp/authorization", { credentials: "same-origin", cache: "no-store" }).then(async (response) => { const data = await response.json() as AuthorizationState & { message?: string }; if (!response.ok) throw new Error(data.message || "No se pudo consultar R1/R2."); if (!cancelled) setAuthorization(data); }).catch((error) => recordError("authorization", error)),
      fetch("/api/admin/mcp-schema", { credentials: "same-origin", cache: "no-store" }).then(async (response) => { const data = await response.json() as SchemaState & { message?: string }; if (!response.ok) throw new Error(data.message || "No se pudo inspeccionar el esquema."); if (!cancelled) setSchema(data); }).catch((error) => recordError("schema", error)),
    ]).finally(() => { if (!cancelled) setMessage(""); });
    return () => { cancelled = true; };
  }, []);
  return <div className="approvalCenter">
    <div className="panelHead"><div><h2>Aprobaciones y propuestas</h2><p className="soft">Panel de lectura para estados, caducidad e historial. Las acciones siguen los flujos oficiales de WebAuthn y del instalador de esquema.</p></div></div>
    {historyError && <p role="status" className="infoBox">{historyError}</p>}
    {message && <div className="infoBox" role="status">{message}</div>}
    <div className="subnav approvalCenterNav" role="tablist" aria-label="Secciones de aprobaciones">
      {approvalSections.map(([key, label], index) =>
        <button key={key} ref={node => { tabRefs.current[index] = node; }} type="button" role="tab"
          id={`approval-tab-${key}`} aria-controls={`approval-panel-${key}`} aria-selected={section === key}
          tabIndex={section === key ? 0 : -1} className={section === key ? "active" : ""}
          onKeyDown={event => {
            const next = approvalTabIndexForKey(index, event.key);
            if (next < 0) return;
            event.preventDefault(); setSection(approvalSections[next]![0]); tabRefs.current[next]?.focus();
          }} onClick={() => setSection(key)}>{label}</button>)}
    </div>
    {section === "authorization" && <section role="tabpanel" id="approval-panel-authorization" aria-labelledby="approval-tab-authorization" className="panel approvalCenterSection"><div className="panelHead"><div><h3>Autorizaciones temporales R1/R2</h3><p className="soft">El permiso general no autoriza operaciones R3 ni cambios de esquema.</p></div><Link className="primary" href="/approvals/authorization">Abrir flujo WebAuthn</Link></div>{errors.authorization && <p role="status" className="infoBox">{errors.authorization}</p>}{authorization && <div className="approvalStatusGrid"><article><b>{authorization.temporaryAuthorizationActive ? "Vigente para este release" : authorization.renewalRequired ? "Requiere renovación WebAuthn" : "No vigente"}</b><small>Escrituras habilitadas: {authorization.businessWritesEnabled ? "sí" : "no"} · release listo: {authorization.productionExecutionReady ? "sí" : "no"}</small>{authorization.authorization && <small>Vence {dateTime(authorization.authorization.expiresAt)}</small>}</article></div>}{center?.authorizationHistory.length ? <details className="approvalArchive"><summary>Historial de autorizaciones ({center.authorizationHistory.length})</summary><div className="approvalHistory">{center.authorizationHistory.map((item) => <article key={item.authorizationId}><b>{item.status === "active" ? "Autorización registrada" : item.status === "expired" ? "Caducada" : "Revocada"}</b><small>{item.scope} · Emitida {dateTime(item.authorizedAt)} · Vence {dateTime(item.expiresAt)}{item.revokedAt ? ` · Revocada ${dateTime(item.revokedAt)}` : ""}</small></article>)}</div>{center.historyNext.authorization != null && <button type="button" disabled={!!loadingHistory} onClick={() => void moreHistory("authorization")}>Ver más</button>}</details> : center && <div className="empty compactEmpty">No hay autorizaciones anteriores registradas.</div>}{center && <ProposalHistory items={center.proposalHistory} next={center.historyNext.operations} loading={!!loadingHistory} more={() => void moreHistory("operations")} risk="R1/R2" />}</section>}
    {section === "operations" && <section role="tabpanel" id="approval-panel-operations" aria-labelledby="approval-tab-operations" className="panel approvalCenterSection">
      <h3>Propuestas R3</h3><p className="soft">Cada propuesta requiere su aprobación autenticada.</p>
      {errors.center && <p role="status" className="infoBox">{errors.center}</p>}
      {center && <ProposalHistory items={center.proposalHistory} next={center.historyNext.operations} loading={!!loadingHistory} more={() => void moreHistory("operations")} risk="R3" />}
    </section>}
    {section === "schema" && <section role="tabpanel" id="approval-panel-schema" aria-labelledby="approval-tab-schema" className="panel approvalCenterSection"><div className="panelHead"><div><h3>Propuestas de cambios de esquema</h3><p className="soft">El flujo de esquema no mantiene propuestas en cola: el diagnóstico oficial muestra los objetos pendientes y la confirmación correspondiente. El historial registra las instalaciones efectuadas.</p></div><a className="primary" href={center?.schema.officialReviewUrl || "/admin/mcp-schema"}>Abrir diagnóstico oficial</a></div>{errors.schema && <p role="status" className="infoBox">{errors.schema}</p>}{schema && <><div className="approvalStatusGrid"><article><b>Manifiesto MCP v{schema.manifestVersion} · {schema.ready ? "instalado y verificado" : schema.compatible ? "requiere revisión" : "hay incompatibilidades"}</b><small>Revisión {schema.manifestDigest.slice(0, 12)} · {schema.ready ? "sin objetos pendientes" : `${schema.objectsToAdd.length} objeto(s) pendiente(s) · ${schema.conflicts.length} incompatibilidad(es)`}</small></article></div>{!schema.ready && schema.objectsToAdd.length > 0 && <div className="approvalHistory">{schema.objectsToAdd.slice(0, 30).map((item) => <article key={`${item.kind}:${item.name}`}><b>{item.kind === "create" ? "Crear objeto" : "Añadir columna"}</b><small>{item.name}</small></article>)}</div>}{schema.conflicts.length > 0 && <div className="approvalHistory" role="alert">{schema.conflicts.slice(0, 20).map((item) => <article key={item.name}><b>Incompatibilidad: {item.name}</b><small>{item.reason}</small></article>)}</div>}</>}{center?.schema.installed && <p className="soft">Instalado v{center.schema.installed.version} el {dateTime(center.schema.installed.installedAt)} · coincide con el manifiesto actual: {center.schema.installed.matchesCurrent ? "sí" : "no"}</p>}{center?.schema.history.length ? <details className="approvalArchive"><summary>Historial de instalaciones ({center.schema.history.length})</summary><div className="approvalHistory">{center.schema.history.map((item, index) => <article key={`${item.version}:${item.installedAt}:${index}`}><b>Manifiesto v{item.version} instalado</b><small>{dateTime(item.installedAt)}</small></article>)}</div>{center.historyNext.schema != null && <button type="button" disabled={!!loadingHistory} onClick={() => void moreHistory("schema")}>Ver más</button>}</details> : center && <div className="empty compactEmpty">No hay instalaciones de esquema registradas en el historial.</div>}<p className="soft">Las diferencias se inspeccionan y confirman en el instalador oficial. Este centro no ejecuta DDL ni combina la autorización de esquema con R1/R2 o R3.</p></section>}
  </div>;
}
