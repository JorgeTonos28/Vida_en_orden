"use client";

import { FormEvent, useState } from "react";
import type { ActionFn, AppData } from "@/lib/app-types";
import { calculateRateMinor, decimalToMinor, normalizeBankName, transferFeeFor } from "@/lib/finance-math";
import { Modal, legacyMoney, localToday, money } from "@/components/v2-modules";
import { ConceptInput } from "@/components/concept-input";
import { inspectTransactionDistribution } from "@/lib/domain/transaction-distribution";

const names: Record<string, string> = { income: "Ingreso", expense: "Gasto", transfer: "Transferencia", adjustment: "Ajuste" };
const minor = decimalToMinor;
const asAmount = (value: number) => (value / 100).toFixed(2);

export function TransferTransactionForm({ data, act, close, onManageConcepts, initialCategoryId = "", initialConceptId = "", initialDescription = "", expenseOnly = false }: { data: AppData; act: ActionFn; close: () => void; onManageConcepts?: () => void; initialCategoryId?: string; initialConceptId?: string; initialDescription?: string; expenseOnly?: boolean }) {
  const accounts = data.finance.accounts.filter((x) => !x.archived);
  const [form, setForm] = useState({ type: "expense", accountId: accounts[0]?.id || "", destinationAccountId: "", paymentMethod: "standard", transferMode: "ach", counterpartyBank: "", goalId: "", amount: "", occurredOn: localToday(), categoryId: initialCategoryId, conceptId: initialConceptId, detail: "", taskId: "", projectId: "", description: initialDescription });
  const [manualRechargeTax, setManualRechargeTax] = useState<string | null>(null);
  const [rechargeCommission, setRechargeCommission] = useState("0.00");
  const [includeRechargeCommission, setIncludeRechargeCommission] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [distributed, setDistributed] = useState(false);
  const [distributionLines, setDistributionLines] = useState<Array<{ key: string; categoryId: string; conceptId: string; amount: string; detail: string; taskId: string; projectId: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [showNewBank, setShowNewBank] = useState(false);
  const [newBankName, setNewBankName] = useState("");
  const change = (field: keyof typeof form, value: string) => { setSubmitError(""); setForm((current) => ({ ...current, [field]: value })); };
  const categories = data.finance.categories.filter((x) => x.kind === (form.type === "income" ? "income" : "expense"));
  const expenseConcepts = data.finance.concepts.filter((concept) => concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === form.categoryId && relation.conceptId === concept.id));
  const task = data.tasks.find((x) => x.id === form.taskId);
  const source = accounts.find((x) => x.id === form.accountId);
  const destination = accounts.find((x) => x.id === form.destinationAccountId);
  const expenseTransfer = form.type === "expense" && form.paymentMethod === "transfer";
  const recharge = form.type === "expense" && form.paymentMethod === "recharge";
  const bankAccounts = accounts.filter((account) => account.type === "bank" || account.type === "savings");
  const targetBank = form.type === "transfer" ? destination?.bankName || "" : expenseTransfer ? form.counterpartyBank : "";
  const targetBankRecord = data.finance.banks.find((bank) => bank.active && normalizeBankName(bank.displayName) === normalizeBankName(targetBank));
  const sameBank = !!source?.bankName && !!targetBank && (source.bankId && targetBankRecord?.id ? source.bankId === targetBankRecord.id : normalizeBankName(source.bankName) === normalizeBankName(targetBank));
  const transferMode = sameBank ? "same_bank" : form.transferMode === "lbtr" ? "lbtr" : "ach";
  const targetBankId = form.type === "transfer" ? destination?.bankId : targetBankRecord?.id;
  const fee = (form.type === "transfer" || expenseTransfer) && source && targetBank ? transferFeeFor(transferMode, source.bankName, targetBank, minor(form.amount), data.finance.settings, source.bankId, targetBankId) : 0;
  const rechargeRateBps = data.finance.settings.rechargeTaxRateBps ?? 20;
  const calculatedRechargeTax = calculateRateMinor(minor(form.amount), rechargeRateBps);
  const rechargeTaxMinor = manualRechargeTax === null ? calculatedRechargeTax : minor(manualRechargeTax);
  const rechargeCommissionMinor = minor(rechargeCommission);
  const rechargeDebitMinor = minor(form.amount) + rechargeTaxMinor + rechargeCommissionMinor;
  const safeMinor = (value: string) => { try { return value.trim() ? minor(value) : 0; } catch { return Number.NaN; } };
  const baseMinor = safeMinor(form.amount);
  const distributionCheck = inspectTransactionDistribution(distributionLines.map((line) => ({ categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail, taskId: line.taskId || null, projectId: line.projectId || null })), baseMinor);
  const distributionEnabled = data.finance.settings.schemaV18Ready === true && data.finance.settings.distributionSchemaReady === true && form.type === "expense" && !form.goalId;
  const setDistributionField = (key: string, field: "categoryId" | "conceptId" | "amount" | "detail" | "taskId" | "projectId", value: string) => {
    setDistributionLines((current) => current.map((line) => line.key !== key ? line : field === "categoryId" ? { ...line, categoryId: value, conceptId: data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === value && relation.conceptId === line.conceptId) ? line.conceptId : "" } : { ...line, [field]: value }));
  };
  const beginDistribution = () => {
    if (!distributionEnabled) return;
    const first = { key: crypto.randomUUID(), categoryId: form.categoryId, conceptId: form.conceptId, amount: form.amount, detail: "", taskId: form.taskId, projectId: form.projectId };
    setDistributionLines([first, { key: crypto.randomUUID(), categoryId: "", conceptId: "", amount: "", detail: "", taskId: "", projectId: "" }]);
    setForm((current) => ({ ...current, taskId: "", projectId: "" }));
    setDistributed(true);
  };
  const endDistribution = () => {
    if (!window.confirm("Volver al modo simple quitará las líneas de distribución de este borrador. ¿Quieres continuar?")) return;
    const first = distributionLines[0];
    if (first) setForm((current) => ({ ...current, categoryId: first.categoryId, conceptId: first.conceptId, taskId: first.taskId, projectId: first.projectId }));
    setDistributionLines([]);
    setDistributed(false);
  };
  const assignRemaining = (key: string) => {
    const otherMinor = distributionLines.filter((line) => line.key !== key).reduce((sum, line) => { const value = safeMinor(line.amount); return Number.isSafeInteger(value) && value > 0 ? sum + value : sum; }, 0);
    const remaining = baseMinor - otherMinor;
    if (Number.isSafeInteger(remaining) && remaining > 0) setDistributionLines((current) => current.map((line) => line.key === key ? { ...line, amount: asAmount(remaining) } : line));
  };
  const amountAndDate = <div className="formgrid"><label>{form.type === "transfer" ? "Importe enviado RD$*" : recharge ? "Importe de la recarga RD$*" : "Importe RD$*"}<input name="amount" required type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => change("amount", e.target.value)} /></label><label>Fecha*<input name="occurredOn" required type="date" value={form.occurredOn} onChange={(e) => change("occurredOn", e.target.value)} /></label></div>;
  const sourceOptions = recharge ? bankAccounts : accounts;
  const bankNames = [...new Set([...data.finance.banks.filter((bank) => bank.active).map((bank) => bank.displayName), ...accounts.map((x) => x.bankName), ...Object.keys(data.finance.settings.transferBankFees || {})].filter(Boolean))].sort();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError("");
    const fields = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      setSubmitting(true);
      if (recharge && data.finance.settings.rechargeSchemaReady !== true) throw new Error("El esquema para recargas todavía no está listo en el Site");
      if (distributed && !distributionCheck.valid) throw new Error(distributionCheck.errors.join(" "));
      await act("finance.transaction.create", { ...fields, type: form.type, paymentMethod: expenseTransfer ? "transfer" : recharge ? "recharge" : "standard", transferMode: form.type === "transfer" || expenseTransfer ? transferMode : null, amountMinor: minor(String(fields.amount || "0")), ...(distributed ? { categoryId: distributionLines[0]?.categoryId, conceptId: distributionLines[0]?.conceptId, taskId: null, projectId: null, goalId: null, distributions: distributionLines.map((line) => ({ categoryId: line.categoryId, conceptId: line.conceptId, amountMinor: safeMinor(line.amount), detail: line.detail, taskId: line.taskId || null, projectId: line.projectId || null })) } : {}), ...(recharge ? { rechargeTaxMinor, rechargeCommissionMinor } : {}), status: "confirmed" }, { errorDisplay: "inline" });
      close();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "No se pudo registrar el movimiento");
      setSubmitting(false);
    }
  };
  return <Modal title="Nuevo movimiento" onClose={close} wide>
    <form className="form" onSubmit={submit}>
      <div className="typeChooser">{(expenseOnly ? ["expense", "transfer"] : ["expense", "income", "transfer", "adjustment"]).map((type) => <button type="button" className={form.type === type ? "active" : ""} onClick={() => { if (distributed && !window.confirm("Cambiar el tipo de movimiento quitará la distribución del borrador. ¿Quieres continuar?")) return; setDistributed(false); setDistributionLines([]); setSubmitError(""); setManualRechargeTax(null); setRechargeCommission("0.00"); setIncludeRechargeCommission(false); setForm((current) => ({ ...current, type, categoryId: type === "expense" ? current.categoryId || initialCategoryId : "", conceptId: type === "expense" ? current.conceptId || initialConceptId : "", destinationAccountId: "", paymentMethod: "standard", counterpartyBank: "", goalId: "", transferMode: "ach" })); }} key={type}>{names[type]}</button>)}</div>
      <div className="formgrid">
        <label>Cuenta de origen*<select name="accountId" required value={form.accountId} onChange={(e) => change("accountId", e.target.value)}>{sourceOptions.map((account) => <option value={account.id} key={account.id}>{account.name}{account.bankName ? ` · ${account.bankName}` : ""} · {money(account.balanceMinor)}</option>)}</select></label>
        {form.type === "transfer" ? <label>Cuenta destino*<select name="destinationAccountId" required value={form.destinationAccountId} onChange={(e) => change("destinationAccountId", e.target.value)}><option value="">Selecciona…</option>{accounts.filter((account) => account.id !== form.accountId).map((account) => <option value={account.id} key={account.id}>{account.name}{account.bankName ? ` · ${account.bankName}` : ""}</option>)}</select></label> : !distributed && <label>Categoría{recharge ? "*" : ""}<select name="categoryId" required={recharge || form.type === "expense"} value={form.categoryId} onChange={(e) => { const categoryId=e.target.value; setSubmitError(""); const hasCurrent=data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===categoryId&&relation.conceptId===form.conceptId); setForm((current)=>({ ...current, categoryId, conceptId: hasCurrent ? current.conceptId : "" })); }}><option value="">Selecciona una categoría…</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>}
      </div>
      {form.type === "expense" && <div className="distributionMode"><div><b>Clasificación</b><span>{distributed ? "Este gasto se dividirá entre varias partidas y conceptos." : "El gasto se guardará con una sola partida y un solo concepto."}</span></div>{distributed ? <button type="button" onClick={endDistribution}>Volver al modo simple</button> : <button type="button" disabled={!distributionEnabled} onClick={beginDistribution}>Distribuir entre varios conceptos</button>}</div>}
      {form.type === "expense" && !distributed && data.finance.settings.schemaV18Ready === true && data.finance.settings.distributionSchemaReady !== true && <small className="soft">La distribución estará disponible cuando se instale la actualización del esquema.</small>}
      {form.type === "expense" && <div className="formgrid"><label>Método de pago<select name="paymentMethod" value={form.paymentMethod} onChange={(e) => { const method = e.target.value; setSubmitError(""); if (method !== "recharge") { setManualRechargeTax(null); setRechargeCommission("0.00"); setIncludeRechargeCommission(false); } setForm((current) => ({ ...current, paymentMethod: method, accountId: method === "recharge" && !bankAccounts.some((account) => account.id === current.accountId) ? bankAccounts[0]?.id || "" : current.accountId })); }}><option value="standard">Efectivo, tarjeta u otro</option><option value="transfer">Transferencia bancaria</option><option value="recharge" disabled={data.finance.settings.rechargeSchemaReady !== true}>Recarga</option></select></label>{expenseTransfer && <div className="bankDestinationField"><label>Banco destino*<input name="counterpartyBank" list="expense-bank-list" required value={form.counterpartyBank} onChange={(e) => change("counterpartyBank", e.target.value)} placeholder="Banco del destinatario" /><datalist id="expense-bank-list">{bankNames.map((bank) => <option value={bank} key={bank} />)}</datalist></label><button type="button" className="textButton" onClick={() => setShowNewBank((value) => !value)}>{showNewBank ? "Cancelar banco nuevo" : "+ Agregar banco"}</button>{showNewBank && <div className="inlineBankCreate"><label>Nombre para mostrar<input autoFocus maxLength={100} value={newBankName} onChange={(event) => setNewBankName(event.target.value)} placeholder="Nombre del banco" /></label><button type="button" className="secondary" disabled={!newBankName.trim()} onClick={async () => { const displayName = newBankName.trim(); await act("finance.bank.create", { displayName }, { errorDisplay: "inline" }); setForm((current) => ({ ...current, counterpartyBank: displayName })); setNewBankName(""); setShowNewBank(false); }}>Guardar banco</button></div>}</div>}</div>}
      {recharge && amountAndDate}
      {(form.type === "transfer" || expenseTransfer) && <>
        <div className="formgrid">
          <label>Modalidad<select name="transferMode" value={transferMode} onChange={(e) => change("transferMode", e.target.value)}>{sameBank ? <option value="same_bank">Mismo banco</option> : <><option value="ach">ACH (normal)</option><option value="lbtr">LBTR / inmediata</option></>}</select></label>
          <div className="transferPreview"><span>Comisión automática</span><b>{money(fee)}</b><small>{sameBank ? "Tarifa configurada para cuentas del mismo banco." : "Tarifa según el banco destino y la modalidad."}</small></div>
        </div>
        {(!source?.bankName || !targetBank) && <div className="warningBox"><b>Falta configurar el banco</b><span>Indica el banco de origen y destino para calcular la tarifa automáticamente.</span></div>}
        {fee > 0 && <div className="infoBox"><b>Total que saldrá de la cuenta de origen: {money(minor(form.amount) + fee)}</b><span>La cuenta destino recibirá {money(minor(form.amount))}. La comisión se registra como gasto bancario y no se suma al importe recibido.</span></div>}
      </>}
      {recharge && <>
        <div className="formgrid"><div className="transferPreview"><span>Comisión automática de recarga</span><b>{money(rechargeTaxMinor)}</b><small>{(rechargeRateBps / 100).toFixed(2)} % del importe · tasa independiente de las transferencias.</small></div><div className="transferPreview"><span>Débito total de la cuenta</span><b>{money(rechargeDebitMinor)}</b><small>Principal más la comisión/cargo aplicado.</small></div></div>
        <label className="inlineCheck"><input type="checkbox" checked={manualRechargeTax !== null} onChange={(e) => setManualRechargeTax(e.target.checked ? asAmount(calculatedRechargeTax) : null)} />Ajustar la comisión al importe real cobrado</label>
        {manualRechargeTax !== null && <label>Comisión/cargo real de recarga RD$<input type="number" min="0" step="0.01" value={manualRechargeTax} onChange={(e) => setManualRechargeTax(e.target.value)} /><small>El ajuste solo afecta este movimiento; los próximos seguirán usando la tasa configurada.</small></label>}
        <label className="inlineCheck"><input type="checkbox" checked={includeRechargeCommission} onChange={(e) => { setIncludeRechargeCommission(e.target.checked); if (!e.target.checked) setRechargeCommission("0.00"); }} />Añadir otra comisión bancaria cobrada por separado</label>
        {includeRechargeCommission && <label>Comisión bancaria adicional RD$<input type="number" min="0" step="0.01" value={rechargeCommission} onChange={(e) => setRechargeCommission(e.target.value)} /><small>Déjala en cero si el banco no cobró otra comisión aparte.</small></label>}
        <div className="infoBox"><b>Desglose antes de confirmar</b><span>Recarga: {money(minor(form.amount))} · Comisión/cargo de recarga: {money(rechargeTaxMinor)}{rechargeCommissionMinor > 0 ? ` · Comisión bancaria adicional: ${money(rechargeCommissionMinor)}` : ""}</span><span>Débito total de la cuenta: {money(rechargeDebitMinor)}</span></div>
      </>}
      {!recharge && amountAndDate}
      {form.type === "expense" ? data.finance.settings.schemaV18Ready === true ? <>{!distributed && <><label>Concepto*<select name="conceptId" required={!distributed} value={form.conceptId} onChange={(e) => change("conceptId", e.target.value)}><option value="">Selecciona un concepto…</option>{expenseConcepts.map((concept) => <option value={concept.id} key={concept.id}>{concept.concept}</option>)}</select></label>{!expenseConcepts.length && form.categoryId && <div className="warningBox"><b>Esta partida no tiene conceptos habilitados</b><span>Administra el catálogo y vuelve aquí para seleccionar el concepto sin perder este movimiento.</span><button type="button" onClick={onManageConcepts}>Gestionar conceptos</button></div>}</>}<label>Detalle<textarea name="detail" maxLength={2000} value={form.detail} onChange={(e) => change("detail", e.target.value)} placeholder="Información adicional del gasto (opcional)" /></label></> : <><ConceptInput concepts={data.finance.concepts.filter((concept) => concept.active)} name="description" value={form.description} onChange={(e) => change("description", e.target.value)} required placeholder="Concepto o descripción del gasto" /><div className="infoBox"><b>Compatibilidad temporal v17</b><span>El gasto se guarda con el formato existente. Tras instalar v18 quedará pendiente para que puedas asociarle un concepto y un detalle, sin reclasificación automática.</span></div></> : <ConceptInput concepts={data.finance.concepts.filter((concept) => concept.active)} name="description" value={form.description} onChange={(e) => change("description", e.target.value)} required={form.type !== "transfer"} placeholder={form.type === "transfer" ? "Persona o motivo de la transferencia" : "Descripción del movimiento"} />}
      {distributed && <section className="distributionEditor" aria-label="Líneas de distribución">
        <div className="distributionSummary"><div><span>Base imputable</span><b>{Number.isSafeInteger(baseMinor) ? money(baseMinor) : "—"}</b></div><div><span>Distribuido</span><b>{money(distributionCheck.distributedMinor)}</b></div><div><span>{distributionCheck.remainingMinor >= 0 ? "Restante" : "Exceso"}</span><b>{money(Math.abs(distributionCheck.remainingMinor))}</b></div></div>
        {(recharge || expenseTransfer) && <div className="infoBox"><b>El reparto cubre el importe principal</b><span>{recharge ? `El cargo de recarga (${money(rechargeTaxMinor)})` : `La comisión bancaria (${money(fee)})`} se conserva aparte según las reglas actuales. Débito total: {money(recharge ? rechargeDebitMinor : minor(form.amount) + fee)}.</span></div>}
        <div className="distributionCardList">{distributionLines.map((line, index) => {
          const concepts = data.finance.concepts.filter((concept) => concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === line.categoryId && relation.conceptId === concept.id));
          const categoryName = data.finance.categories.find((item) => item.id === line.categoryId)?.name || "Selecciona una partida";
          const conceptName = data.finance.concepts.find((item) => item.id === line.conceptId)?.concept || "Selecciona un concepto";
          return <article className="distributionCard" key={line.key}><header><div><b>Distribución {index + 1}</b><span>{categoryName} · {conceptName}</span></div><b>{money(safeMinor(line.amount) || 0)}</b></header>
            <label>Partida<select value={line.categoryId} onChange={(event) => setDistributionField(line.key,"categoryId",event.target.value)}><option value="">Selecciona…</option>{categories.filter((category) => category.kind === "expense").map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
            <label>Concepto<select value={line.conceptId} disabled={!line.categoryId} onChange={(event) => setDistributionField(line.key,"conceptId",event.target.value)}><option value="">Selecciona…</option>{concepts.map((concept) => <option value={concept.id} key={concept.id}>{concept.concept}</option>)}</select></label>
            <label>Importe RD$<input type="number" inputMode="decimal" min="0.01" step="0.01" value={line.amount} onChange={(event) => setDistributionField(line.key,"amount",event.target.value)} /></label>
            <details><summary>Detalle y vínculo opcional</summary><label>Detalle de esta línea<input maxLength={2000} value={line.detail} onChange={(event) => setDistributionField(line.key,"detail",event.target.value)} /></label><label>Vincular a tarea<select value={line.taskId} onChange={(event) => { const taskId=event.target.value; setDistributionLines((current)=>current.map((item)=>item.key===line.key?{...item,taskId,projectId:taskId?data.tasks.find((task)=>task.id===taskId)?.projectId||item.projectId:item.projectId}:item)); }}><option value="">Sin tarea</option>{data.tasks.filter((item)=>!item.archived).map((item)=><option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>Vincular a proyecto<select value={line.projectId} onChange={(event)=>setDistributionField(line.key,"projectId",event.target.value)}><option value="">Sin proyecto</option>{data.projects.map((item)=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label></details>
            <footer><button type="button" onClick={()=>assignRemaining(line.key)} disabled={!Number.isSafeInteger(baseMinor)||baseMinor<=0}>Asignar restante</button><button type="button" className="textDanger" onClick={()=>setDistributionLines((current)=>current.filter((item)=>item.key!==line.key))}>Eliminar línea</button></footer>
          </article>;
        })}</div>
        <button type="button" onClick={()=>setDistributionLines((current)=>[...current,{key:crypto.randomUUID(),categoryId:"",conceptId:"",amount:"",detail:"",taskId:"",projectId:""}])}>＋ Agregar línea</button>
        {!distributionCheck.valid && <div className="transferFormError" role="status"><b>Completa la distribución antes de guardar</b>{distributionCheck.errors.slice(0,3).map((error)=><span key={error}>{error}</span>)}</div>}
      </section>}
      {form.type === "expense" && !distributed && <><div className="formgrid"><label>Vincular a tarea<select name="taskId" value={form.taskId} onChange={(e) => { const id = e.target.value; setForm((current) => ({ ...current, taskId: id, projectId: id ? data.tasks.find((item) => item.id === id)?.projectId || current.projectId : current.projectId })); }}><option value="">Sin tarea</option>{data.tasks.filter((item) => !item.archived).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>Vincular a proyecto<select name="projectId" value={form.projectId} onChange={(e) => change("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div><label>Consumir reserva de una meta<select name="goalId" value={form.goalId} onChange={(e) => { const goal = data.finance.goals.find((item) => item.id === e.target.value); setForm((current) => ({ ...current, goalId: e.target.value, categoryId: goal?.categoryId || current.categoryId })); }}><option value="">Sin meta vinculada</option>{data.finance.goals.filter((goal) => goal.status !== "completed" && goal.reservedMinor > 0).map((goal) => <option value={goal.id} key={goal.id}>{goal.title} · disponible {money(goal.reservedMinor)}</option>)}</select></label>{form.goalId && <div className="infoBox"><b>Reserva aplicada automáticamente</b><span>Al guardar, se consumirá hasta el importe disponible de la meta. Si anulas el gasto, la reserva se restaurará.</span></div>}{task && <div className="infoBox"><b>{task.title}</b><span>Estimado: {legacyMoney(task.estimate)} · Gastado confirmado: {money(data.finance.taskSpend[task.id] || 0)}</span><small>Este movimiento actualizará el gasto real de la tarea sin duplicar el importe.</small></div>}</>}
      {form.occurredOn > localToday() && <div className="warningBox"><b>Movimiento futuro</b><span>Se guardará para la proyección, pero no afectará el saldo disponible de hoy.</span></div>}
      {submitError && <div className="transferFormError" role="alert" aria-live="polite"><b>No se pudo registrar el movimiento</b><span>{submitError}</span></div>}
      <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={submitting || (distributed && !distributionCheck.valid)}>{submitting ? "Guardando…" : "Registrar movimiento"}</button></div>
    </form>
  </Modal>;
}
