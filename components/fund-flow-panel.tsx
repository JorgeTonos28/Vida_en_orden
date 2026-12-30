"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import type { FinanceState } from "@/lib/app-types";
import { eligibleHistoricalFundPayments, fundHistoryForFinance, fundFlowAccounting, type FundFlow, type FundFlowLink } from "@/lib/finance-funds-in-transit";
const money = (minor: number) => (minor / 100).toLocaleString("es-DO", { style: "currency", currency: "DOP" });

export function FundFlowPanel({ finance }: { finance: FinanceState }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!finance.fundFlowAccounting) return null;
  const accounting = finance.fundFlowAccounting;
  return <section className="panel">
    <div className="panelHead"><div><h3>Fondos en tránsito y de terceros</h3>
      <p className="soft">Los fondos propios fuera de cuenta se muestran por separado. Los fondos ajenos pendientes reducen el disponible propio.</p></div></div>
    {(accounting.ownTransitMinor > 0 || accounting.thirdPartyOutstandingMinor > 0) && <div className="approvalStatusGrid">
      {accounting.ownTransitMinor > 0 && <article><b>Propios en tránsito</b><span>{money(accounting.ownTransitMinor)}</span></article>}
      {accounting.thirdPartyOutstandingMinor > 0 && <article><b>Pendiente de entregar</b><span>{money(accounting.thirdPartyOutstandingMinor)}</span></article>}
    </div>}
    <details className="approvalArchive"><summary>Revisar flujos ({accounting.results.length})</summary>
      {accounting.results.map(result => <article key={result.flowId} className="infoBox">
        <b>{result.kind === "own_transit" ? "Propios en tránsito" : "De terceros"} · {money(result.outstandingMinor)}</b>
        <small>{result.principalTransactionIds.map(id => finance.transactions.find(t => t.id === id)?.description || id).join(" · ") || "Sin movimientos al corte"}</small>
        <button type="button" onClick={() => { setEditing(result.flowId); setOpen(true); }}>Revisar vínculos</button>
      </article>)}
      <button type="button" onClick={() => { setEditing(null); setOpen(true); }}>Preparar flujo histórico</button>
    </details>
    {open && <FundFlowDraft key={editing || "new"} finance={finance} flowId={editing} close={() => setOpen(false)} />}
  </section>;
}

function FundFlowDraft({ finance, flowId, close }: { finance: FinanceState; flowId: string | null; close: () => void }) {
  const existing = finance.fundFlowAccounting?.flows.find(flow => flow.id === flowId);
  const [kind, setKind] = useState<FundFlow["kind"]>(existing?.kind || "third_party");
  const [spaceId, setSpaceId] = useState(existing?.spaceId || finance.selectedSpaceId || finance.spaces.find(s => s.active)?.id || "");
  const [links, setLinks] = useState<Array<{ transactionId: string; role: FundFlowLink["role"] }>>(
    (finance.fundFlowAccounting?.links || []).filter(link => link.flowId === flowId).map(({ transactionId, role }) => ({ transactionId, role })),
  );
  const [transactionId, setTransactionId] = useState("");
  const [role, setRole] = useState<FundFlowLink["role"]>("origin");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [proposal, setProposal] = useState("");
  const request = useRef<{ body: string; key: string } | null>(null);
  const accountSpace = useMemo(() => new Map(finance.spaces.flatMap(space => space.accountIds.map(id => [id, space.id] as const))), [finance.spaces]);
  const accounts = useMemo(() => new Map(finance.accounts.map(account => [account.id, account])), [finance.accounts]);
  const used = new Set((finance.fundFlowAccounting?.links || []).filter(link => link.flowId !== flowId).map(link => link.transactionId));
  const ledger = useMemo(() => finance.transactions.map(t => ({ ...t, currency: accounts.get(t.accountId)?.currency || "", accountType: accounts.get(t.accountId)?.type, spaceId: accountSpace.get(t.accountId) || null })), [finance, accounts, accountSpace]);
  const history = useMemo(() => fundHistoryForFinance(finance), [finance]);
  const historicalPayments = useMemo(() => eligibleHistoricalFundPayments(history, ledger), [history, ledger]);
  const eligible = finance.transactions.filter(t => t.status === "confirmed" && ["income", "expense"].includes(t.type)
    && accountSpace.get(t.accountId) === spaceId && accounts.get(t.accountId)?.currency === finance.settings.currency
    && accounts.get(t.accountId)?.type !== "credit" && t.paymentMethod !== "recharge" && !t.rechargeTaxMinor
    && (t.type !== "income" || !t.feeMinor)
    && (!t.obligationOccurrenceId || historicalPayments.has(t.id)) && !t.taskId && !t.projectId && !t.goalId && !t.distributions?.length
    && !used.has(t.id) && !links.some(link => link.transactionId === t.id));
  const preview = useMemo(() => {
    try {
      const flow: FundFlow = { id: flowId || "draft", kind, spaceId, currency: finance.settings.currency };
      const draftLinks: FundFlowLink[] = links.map(link => ({ ...link, id: link.transactionId, flowId: flow.id }));
      return { result: fundFlowAccounting([flow], draftLinks, ledger, "9999-12-31", history), error: "" };
    } catch { return { result: null, error: "Revisa dirección, fechas, espacio y límite de liquidación." }; }
  }, [flowId, kind, spaceId, links, ledger, history]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!preview.result || busy || !spaceId || (!flowId && !links.length)) return;
    setBusy(true); setMessage("");
    try {
      const input = { ...(existing ? { id: existing.id, expectedUpdatedAt: existing.updatedAt } : {}), kind, spaceId, currency: finance.settings.currency, movements: links };
      const body = JSON.stringify(input);
      if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
      const session = await fetch("/api/finance/fund-flows/prepare", { cache: "no-store", credentials: "same-origin" });
      const csrf = await session.json() as { csrfToken?: string; message?: string };
      if (!session.ok || !csrf.csrfToken) throw Error(csrf.message || "No se pudo iniciar la revisión.");
      const response = await fetch("/api/finance/fund-flows/prepare", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", "x-veo-csrf": csrf.csrfToken }, body: JSON.stringify({ input, requestKey: request.current.key }) });
      const result = await response.json() as { proposalId?: string; revision?: number; message?: string };
      if (!response.ok || !result.proposalId) throw Error(result.message || "No se pudo preparar la propuesta.");
      setProposal(`/approvals/${encodeURIComponent(result.proposalId)}?revision=${result.revision}`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo preparar la propuesta."); }
    finally { setBusy(false); }
  };
  return <form className="form" onSubmit={submit}>
    <h4>{existing ? "Revisar flujo" : "Preparar flujo"}</h4>
    <p className="soft">Selecciona únicamente movimientos respaldados por evidencia. La propuesta requiere aprobación R3. Solo se admiten pagos vinculados a obligaciones únicas, cerradas y completamente pagadas.</p>
    <label>Tipo<select value={kind} disabled={!!existing} onChange={e => setKind(e.target.value as FundFlow["kind"])}>
      <option value="third_party">Fondos de terceros</option><option value="own_transit">Fondos propios en tránsito</option></select></label>
    <label>Espacio<select value={spaceId} disabled={!!existing} onChange={e => { setSpaceId(e.target.value); setLinks([]); setTransactionId(""); }}>
      <option value="">Selecciona</option>{finance.spaces.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>Movimiento<select value={transactionId} onChange={e => setTransactionId(e.target.value)}><option value="">Selecciona</option>
      {eligible.map(t => <option key={t.id} value={t.id}>{t.occurredOn} · {t.description || t.type} · {money(t.amountMinor)}</option>)}</select></label>
    <label>Función<select value={role} onChange={e => setRole(e.target.value as FundFlowLink["role"])}>
      <option value="origin">Origen</option><option value="settlement">Liquidación</option></select></label>
    <button type="button" disabled={!transactionId} onClick={() => { setLinks(old => [...old, { transactionId, role }]); setTransactionId(""); setProposal(""); }}>Añadir vínculo</button>
    {links.map(link => <div className="infoBox" key={link.transactionId}>
      <span>{link.role === "origin" ? "Origen" : "Liquidación"} · {finance.transactions.find(t => t.id === link.transactionId)?.description || link.transactionId}</span>
      <button type="button" onClick={() => { setLinks(old => old.filter(item => item.transactionId !== link.transactionId)); setProposal(""); }}>Quitar</button>
    </div>)}
    {preview.error ? <p role="status">{preview.error}</p> : <p>Principal pendiente al último movimiento · {money(preview.result?.results[0]?.outstandingMinor || 0)}</p>}
    {message && <p role="alert">{message}</p>}
    {proposal && <a href={proposal}>Revisar propuesta R3</a>}
    <div className="formActions"><button type="button" onClick={close}>Cerrar</button><button className="primary" disabled={busy || !preview.result || !spaceId || !!proposal || (!flowId && !links.length)}>Preparar propuesta</button></div>
  </form>;
}
