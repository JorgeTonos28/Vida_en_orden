"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { ActionFn, AppData, FinanceBudget, FinanceBudgetAllocation, FinanceConcept, FinanceGoal, FinanceTransaction, Task } from "@/lib/app-types";
import type { NotificationButtonRenderer, NotificationTarget } from "@/components/notifications-center";
import { Modal, dateLabel, localToday, money } from "@/components/v2-modules";
import { obligationActiveForMonth } from "@/lib/finance-math";
import { deriveTaskForecasts } from "@/lib/task-financial-planning";
import { attributeBudgetActuals } from "@/lib/budget-line-attribution";
import { effectiveTransactionDistributions } from "@/lib/domain/transaction-distribution";
import { FinanceSpaceSelect } from "@/components/finance-space-select";

const minor = (value: string) => Math.round((Number(value) || 0) * 100);
const previousMonth = (month: string) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const previous = new Date(year, monthNumber - 2, 1);
  return `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`;
};
const displayMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? new Date(`${month}-01T12:00:00`).toLocaleDateString("es-DO", { month: "long", year: "numeric" }) : "mes seleccionado";
const executedUncoveredForMonth = (forecast: ReturnType<typeof deriveTaskForecasts>["forecasts"][number], month: string) => forecast.executionCoverageByMonth.find((item) => item.month === month)?.uncoveredMinor || 0;
const BudgetChange = ({ current, previous, inline = false }: { current: number; previous: number; inline?: boolean }) => {
  // A zero prior value cannot be used as a percentage denominator, including
  // when the current value is also zero. Mark it as new/unavailable instead.
  if (previous === 0) return inline
    ? <span className="budgetNewDot" title="Nuevo vs. el mes anterior" aria-label="Nuevo vs. el mes anterior" />
    : <small className="budgetChange new">Nuevo vs. mes anterior</small>;
  const delta = (current - previous) / Math.abs(previous) * 100;
  return <small className={`budgetChange ${delta > 0 ? "up" : delta < 0 ? "down" : "flat"}`}>{delta > 0 ? "↑ " : delta < 0 ? "↓ " : "→ "}{Math.abs(delta).toLocaleString("es-DO", { maximumFractionDigits: 1 })}%{inline ? "" : " vs. mes anterior"}</small>;
};
const Empty = ({ children }: { children: React.ReactNode }) => <div className="empty compactEmpty">{children}</div>;
const MiniProgress = ({ value, tone = "blue" }: { value: number; tone?: string }) => <div className="progress"><span className={tone} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;

export function BudgetPanel({ data, act, month, setMonth, manageCategories, assignBudget, openTransaction, newTransaction, openForecastTask, renderReminder, notificationTarget }: {
  data: AppData; act: ActionFn; month: string; setMonth: (month: string) => void; manageCategories: () => void; assignBudget: () => void; openTransaction: (transaction: FinanceTransaction) => void; newTransaction: (categoryId: string, conceptId?: string) => void; openForecastTask: (taskId: string) => void; renderReminder: NotificationButtonRenderer; notificationTarget?: NotificationTarget | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [selectedBudgetLineId, setSelectedBudgetLineId] = useState<string | null>(null);
  const [conceptId, setConceptId] = useState("");
  const [legacyConcept, setLegacyConcept] = useState("");
  const [amount, setAmount] = useState("");
  const [allocationDetail, setAllocationDetail] = useState("");
  const [editing, setEditing] = useState<FinanceBudgetAllocation | null>(null);
  const [budgetSpaceId, setBudgetSpaceId] = useState(data.finance.selectedSpaceId || "");
  const [conceptManagerOpen, setConceptManagerOpen] = useState(false);
  const [forecastTaskId, setForecastTaskId] = useState<string | null>(null);
  /* eslint-disable react-hooks/set-state-in-effect -- Este efecto aplica un destino elegido tras validar una notificación en el servidor. */
  useEffect(() => {
    if (notificationTarget?.module !== "budgets") return;
    setSelectedId(notificationTarget.entityId);
    setSelectedConceptId(notificationTarget.conceptId || null);
    if (notificationTarget.periodKey) setMonth(notificationTarget.periodKey);
  }, [notificationTarget, setMonth]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const monthForecasts = useMemo(() => deriveTaskForecasts({ tasks: data.finance.selectedSpaceId ? data.tasks.filter((task) => task.financeSpaceId === data.finance.selectedSpaceId) : data.tasks, taskSpend: data.finance.taskSpend, taskSpendByMonth: data.finance.taskSpendByMonth, allocations: data.finance.taskBudgetAllocations, month }).forecasts, [data.tasks, data.finance.selectedSpaceId, data.finance.taskSpend, data.finance.taskSpendByMonth, data.finance.taskBudgetAllocations, month]);
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const rowFor = (id: string): FinanceBudget => data.finance.budgets.find((item) => item.month === month && item.categoryId === id) || { id: `summary-${month}-${id}`, month, categoryId: id, manualAssignedMinor: 0, manualBaseMinor: 0, manualAdditionalMinor: 0, obligationPlannedMinor: 0, effectiveAssignedMinor: 0, spentMinor: 0, goalAllocatedMinor: 0, remainingMinor: 0 };
  // Una partida sólo es útil en la vista mensual si tiene actividad real:
  // presupuesto, obligación, aporte a meta o gasto reportado.
  const visibleCategories = categories.filter((category) => {
    const row = rowFor(category.id);
    return (
      row.effectiveAssignedMinor > 0 ||
      row.spentMinor > 0 ||
      row.obligationPlannedMinor > 0 ||
      row.goalAllocatedMinor > 0 ||
      row.manualAssignedMinor > 0 ||
      monthForecasts.some((forecast) => forecast.categoryId === category.id)
    );
  });
  const selected = categories.find((item) => item.id === selectedId);
  const allocations = data.finance.budgetAllocations.filter((item) => item.month === month && item.categoryId === selectedId);
  const goalEntries = data.finance.goalEntries.filter((entry) => !entry.voidedAt && entry.occurredOn.startsWith(month));
  const goalsThisMonth = goalEntries.flatMap((entry) => {
    const goal = data.finance.goals.find((item) => item.id === entry.goalId);
    return goal ? [{ entry, goal }] : [];
  });
  const selectedGoals = goalsThisMonth.filter(({ goal }) => goal.categoryId === selectedId);
  const selectedObligations = data.finance.occurrences.flatMap((occurrence) => {
    const obligation = data.finance.obligations.find((item) => item.id === occurrence.obligationId);
    return obligation?.kind === "expense" && obligation.categoryId === selectedId && occurrence.dueDate.startsWith(month) && occurrence.status !== "cancelled" && obligationActiveForMonth(obligation, month) ? [{ occurrence, obligation }] : [];
  });
  const categoryTransactions = useMemo(() => data.finance.transactions
    .filter((transaction) => transaction.status === "confirmed" && transaction.occurredOn.startsWith(month))
    .flatMap((transaction) => {
      const isFee = transaction.feeMinor > 0 && (transaction.feeCategoryId || (transaction.type === "transfer" ? transaction.categoryId : null)) === selectedId;
      const allocations = transaction.type === "expense" ? effectiveTransactionDistributions(transaction, transaction.distributions).filter((line) => line.categoryId === selectedId) : [];
      const categoryTax = transaction.type === "expense" && transaction.categoryId === selectedId ? transaction.rechargeTaxMinor || 0 : 0;
      const expenseRows = allocations.map((line) => {
        const catalogConcept = line.conceptId ? data.finance.concepts.find((concept) => concept.id === line.conceptId)?.concept : null;
        const expenseLabel = catalogConcept || (transaction.conceptReviewStatus === "pending" ? `Pendiente de clasificar · ${transaction.description || "Gasto histórico"}` : transaction.description || "Gasto");
        return { transaction, conceptId: line.conceptId, obligationOccurrenceId: transaction.obligationOccurrenceId, label: `${expenseLabel}${line.detail ? ` · ${line.detail}` : ""}`, amount: line.amountMinor, isFeeOnly: false };
      });
      if (categoryTax > 0) expenseRows.push({ transaction, conceptId: transaction.conceptId, obligationOccurrenceId: null, label: `Impuesto/cargo de recarga · ${transaction.description || "Recarga"}`, amount: categoryTax, isFeeOnly: false });
      const feeRows = isFee ? [{ transaction, conceptId: null, obligationOccurrenceId: null, label: `Comisión · ${transaction.description || "Transferencia"}`, amount: transaction.feeMinor, isFeeOnly: true }] : [];
      return [...expenseRows, ...feeRows];
    })
    .sort((a, b) => b.transaction.occurredOn.localeCompare(a.transaction.occurredOn) || b.amount - a.amount), [data.finance.transactions, data.finance.concepts, month, selectedId]);
  const reset = () => { setConceptId(""); setLegacyConcept(""); setAmount(""); setAllocationDetail(""); setEditing(null); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    if (data.finance.settings.schemaV18Ready !== true) {
      if (editing) await act("finance.budget.update", { id: editing.id, month, categoryId: selected.id, concept: legacyConcept, assignedMinor: minor(amount), allocationType: editing.allocationType });
      else await act("finance.budget.addition.create", { month, categoryId: selected.id, concept: legacyConcept, assignedMinor: minor(amount), spaceId: budgetSpaceId });
    } else if (editing) await act("finance.budget.update", { id: editing.id, month, categoryId: selected.id, conceptId, assignedMinor: minor(amount), allocationType: editing.allocationType, allocationDetail, spaceId: budgetSpaceId });
    else await act("finance.budget.addition.create", { month, categoryId: selected.id, conceptId, assignedMinor: minor(amount), allocationDetail, spaceId: budgetSpaceId });
    reset();
  };
  const openEdit = (item: FinanceBudgetAllocation) => { setBudgetSpaceId(item.spaceId || data.finance.selectedSpaceId || ""); setEditing(item); setConceptId(item.conceptId || ""); setLegacyConcept(item.concept); setAmount(String(item.assignedMinor / 100)); setAllocationDetail(item.allocationDetail || ""); };
  const addTo = (id: string) => { setEditing(null); setConceptId(id); setLegacyConcept(""); setAmount(""); setAllocationDetail(""); };
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString("es-DO", { month: "long", year: "numeric" });
  if (selected) {
    const row = rowFor(selected.id);
    const priorRow = data.finance.budgets.find((item) => item.month === previousMonth(month) && item.categoryId === selected.id);
    type BudgetLine = { id: string; concept: string; conceptId: string | null; amount: number; source: string; allocations: FinanceBudgetAllocation[]; unassigned: boolean; pending: boolean; actualOnly?: boolean; spendMinor?: number; spendUnverified?: boolean };
    const byConcept = new Map<string, FinanceBudgetAllocation[]>();
    for (const item of allocations.filter((allocation) => !!allocation.conceptId)) {
      const rows = byConcept.get(item.conceptId!) || []; rows.push(item); byConcept.set(item.conceptId!, rows);
    }
    // A concept can have allocations and several obligations. Display it once,
    // using the same effective amounts as the category's financial breakdown.
    for (const { obligation } of selectedObligations) {
      if (obligation.conceptId && !byConcept.has(obligation.conceptId)) byConcept.set(obligation.conceptId, []);
    }
    const coverageFor = (conceptId: string) => (row?.conceptBreakdown || []).filter((item) => item.conceptId === conceptId);
    const budgeted: BudgetLine[] = [
      ...[...byConcept].map(([id, rows]) => {
        const coverage = coverageFor(id);
        const obligations = selectedObligations.filter(({ obligation }) => obligation.conceptId === id);
        return {
          id: `concept-${id}`, concept: data.finance.concepts.find((concept) => concept.id === id)?.concept || rows[0]?.concept || obligations[0]?.obligation.concept || "Concepto",
          conceptId: id,
          amount: coverage.length ? coverage.reduce((sum, item) => sum + item.effectiveAssignedMinor, 0)
            : rows.reduce((sum, item) => sum + item.assignedMinor, 0) + obligations.reduce((sum, item) => sum + item.occurrence.expectedMinor, 0),
          spendMinor: coverage.length ? coverage.reduce((sum, item) => sum + item.spentMinor, 0) : undefined,
          source: obligations.length ? "Presupuesto y obligaciones por concepto" : rows.some((item) => item.sourceTaskId) ? "Presupuesto vinculado a tarea" : "Asignación por concepto",
          allocations: rows, unassigned: false, pending: false,
        };
      }),
      ...allocations.filter((allocation) => !allocation.conceptId && allocation.allocationType === "base").map((item) => ({ id: `legacy-base-${item.id}`, concept: `Vínculo pendiente · ${item.concept}`, conceptId: null, amount: item.assignedMinor, source: "Asignación base conservada; no se vincula por nombre", allocations: [item], unassigned: false, pending: true, spendUnverified: true })),
      ...allocations.filter((allocation) => !allocation.conceptId && allocation.allocationType !== "base").map((item) => ({ id: `legacy-${item.id}`, concept: data.finance.settings.schemaV18Ready === true ? `Pendiente de revisar · ${item.concept}` : item.concept, conceptId: null, amount: item.assignedMinor, source: data.finance.settings.schemaV18Ready === true ? "Clasificación histórica pendiente" : "Asignación por concepto · compatibilidad v17", allocations: [item], unassigned: false, pending: data.finance.settings.schemaV18Ready === true })),
      ...selectedObligations.filter(({ obligation }) => !obligation.conceptId).map(({ occurrence, obligation }) => ({ id: `obligation-${occurrence.id}`, concept: obligation.conceptId ? data.finance.concepts.find((concept) => concept.id === obligation.conceptId)?.concept || obligation.concept || obligation.title : `Sin vínculo presupuestario · ${obligation.concept || obligation.title}`, conceptId: obligation.conceptId || null, amount: occurrence.expectedMinor, source: obligation.conceptId ? "Obligación · vínculo por ID" : "Obligación · sin concepto explícito", allocations: [], unassigned: false, pending: !obligation.conceptId })),
      ...selectedGoals.map(({ entry, goal }) => ({ id: `goal-${entry.id}`, concept: entry.concept || goal.title, conceptId: null, amount: entry.amountMinor, source: "Meta", allocations: [], unassigned: false, pending: false })),
    ];
    const relatedConceptIds = new Set(data.finance.conceptCategories.filter((relation) => relation.active && relation.categoryId === selected.id).map((relation) => relation.conceptId));
    const assignedConceptIds = new Set(byConcept.keys());
    const attribution = attributeBudgetActuals(categoryTransactions.map((item) => ({ conceptId: item.conceptId, obligationOccurrenceId: item.obligationOccurrenceId, amountMinor: item.amount, isFeeOnly: item.isFeeOnly })), new Set([...relatedConceptIds, ...assignedConceptIds]), new Set(selectedObligations.map(({ occurrence }) => occurrence.id)));
    const spendByConcept = attribution.byConcept;
    const obligationSpend = attribution.byObligationOccurrence;
    const unassignedSpend = attribution.withoutConceptMinor;
    const invalidConcepts = attribution.unrelatedConcepts;
    const actualOnlyConcepts = [...spendByConcept.keys()].filter((id) => !byConcept.has(id));
    budgeted.push(...actualOnlyConcepts.map((id) => ({ id: `actual-${id}`, concept: data.finance.concepts.find((concept) => concept.id === id)?.concept || `Concepto ${id}`, conceptId: id, amount: 0, source: "Gasto asociado por ID · sin presupuesto asignado este mes", allocations: [], unassigned: false, pending: false, actualOnly: true })));
    budgeted.push(...[...invalidConcepts.keys()].map((id) => ({ id: `unrelated-${id}`, concept: `Relación pendiente · ${data.finance.concepts.find((concept) => concept.id === id)?.concept || `concepto ${id}`}`, conceptId: null, amount: 0, source: "El ID del concepto no está relacionado con esta partida", allocations: [], unassigned: false, pending: true, actualOnly: true, spendMinor: invalidConcepts.get(id) || 0 })));
    const selectedForecasts = monthForecasts.filter((item) => item.categoryId === selected.id && (item.unbudgetedMinor > 0 || executedUncoveredForMonth(item, month) > 0 || item.adjustmentPending));
    if (unassignedSpend > 0) budgeted.push({ id: "other-concepts", concept: "Movimientos sin concepto asociado", conceptId: null, amount: 0, source: "Revisión pendiente de ID de concepto", allocations: [], unassigned: true, pending: false });
    const selectedLine = budgeted.find((item) => item.id === selectedBudgetLineId);
    const selectedLineSpent = selectedLine ? selectedLine.spendMinor ?? (selectedLine.id.startsWith("obligation-") ? obligationSpend.get(selectedLine.id.slice("obligation-".length)) || 0 : selectedLine.unassigned ? unassignedSpend : selectedLine.conceptId ? spendByConcept.get(selectedLine.conceptId) || 0 : 0) : 0;
    return <section className="panel budgetDetail">
      <div className="panelHead"><div><button className="backButton" onClick={() => { setSelectedId(null); setSelectedConceptId(null); setSelectedBudgetLineId(null); reset(); }}>‹ Presupuesto</button><h2>{selected.name} · {monthLabel}</h2><p className="soft">La cobertura entre asignaciones y obligaciones depende de vínculos elegibles por espacio, partida y concepto; los fondos generales se limitan a su mismo espacio y partida.</p></div><div className="buttonRow">{renderReminder("budgets", { entityType: "budget", entityId: selected.id, periodKey: month })}<input aria-label="Mes del presupuesto" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div></div>
      <div className="budgetDetailMetrics"><div><span>Presupuesto efectivo</span><div className="budgetValueRow"><b>{money(row?.effectiveAssignedMinor || 0)}</b><BudgetChange current={row?.effectiveAssignedMinor || 0} previous={priorRow?.effectiveAssignedMinor || 0} inline /></div></div><div><span>Gastos reportados</span><div className="budgetValueRow"><b>{money(row?.spentMinor || 0)}</b><BudgetChange current={row?.spentMinor || 0} previous={priorRow?.spentMinor || 0} inline /></div></div><div><span>Neto consolidado</span><b>{money(row?.netRemainingMinor || 0)}</b></div><div><span>Remanentes positivos</span><div className="budgetValueRow"><b>{money(row?.remainingMinor || 0)}</b><BudgetChange current={row?.remainingMinor || 0} previous={priorRow?.remainingMinor || 0} inline /></div></div><div><span>Excesos por concepto</span><b>{money(row?.excessMinor || 0)}</b></div><div><span>Comprometido para tareas y obligaciones</span><b>{money((row?.taskRemainderMinor || 0) + (row?.obligationCoveredRemainingMinor || 0))}</b></div><div><span>Remanente libre</span><b>{money(row?.freeRemainderMinor || 0)}</b></div><div><span>Obligaciones sin cobertura</span><b>{money(row?.obligationUncoveredRemainingMinor || 0)}</b></div></div><div className="infoBox"><b>La categoría conserva saldos separados por concepto y espacio</b><span>El neto consolidado puede ocultar remanentes positivos y excesos simultáneos. El remanente presupuestario incluye fondos comprometidos; el remanente libre los excluye. La cobertura presupuestaria no confirma que exista liquidez suficiente.</span></div>
      {!!row?.conceptBreakdown?.some((item) => [item.assignedMinor, item.obligationPlannedMinor, item.spentMinor, item.remainingMinor, item.excessMinor, item.taskRemainderMinor, item.obligationCoveredRemainingMinor, item.freeRemainderMinor].some(Boolean)) && <details className="budgetCoverageBreakdown"><summary>Detalle de conciliación por concepto y espacio</summary>{row.conceptBreakdown.filter((item) => [item.assignedMinor, item.obligationPlannedMinor, item.spentMinor, item.remainingMinor, item.excessMinor, item.taskRemainderMinor, item.obligationCoveredRemainingMinor, item.freeRemainderMinor].some(Boolean)).map((item, index) => {
        const conceptName = item.conceptId ? data.finance.concepts.find((concept) => concept.id === item.conceptId)?.concept || "Concepto sin nombre" : "Fondo general sin concepto";
        const spaceName = data.finance.spaces.find((space) => space.id === item.spaceId)?.name || (item.spaceId ? "Espacio archivado" : "Sin espacio asignado");
        const details = [["asignado", item.assignedMinor], ["obligaciones", item.obligationPlannedMinor], ["cubierto", item.obligationCoveredMinor], ["sin cobertura", item.obligationUncoveredMinor], ["gasto", item.spentMinor]].filter(([, amount]) => Number(amount) !== 0);
        const remainder = [["tareas", item.taskRemainderMinor], ["obligaciones cubiertas", item.obligationCoveredRemainingMinor], ["libre", item.freeRemainderMinor], ["exceso", item.excessMinor]].filter(([, amount]) => Number(amount) !== 0);
        return <article key={`${item.spaceId || "none"}-${item.conceptId || "general"}-${index}`}><div><b>{conceptName}</b><small>{spaceName}{details.map(([label, amount]) => ` · ${label} ${money(Number(amount))}`).join("")}</small></div><strong>remanente {money(item.remainingMinor)}{remainder.length > 0 && <small>{remainder.map(([label, amount]) => `${label} ${money(Number(amount))}`).join(" · ")}</small>}</strong></article>;
      })}</details>}
      <div className="budgetSplit"><div><h3>Conceptos presupuestados</h3>{budgeted.length ? budgeted.map((item) => { const spent = item.spendMinor ?? (item.id.startsWith("obligation-") ? obligationSpend.get(item.id.slice("obligation-".length)) || 0 : item.unassigned ? unassignedSpend : item.conceptId ? spendByConcept.get(item.conceptId) || 0 : 0); const remaining = Math.max(0, item.amount - spent); const spentPct = item.spendUnverified ? null : item.amount > 0 ? spent / item.amount * 100 : null; const remainingPct = spentPct === null ? null : Math.max(0, 100 - spentPct); const pct = (value: number) => value.toLocaleString("es-DO", { maximumFractionDigits: 1 }); return <div className={`conceptRow budgetConceptRow${selectedBudgetLineId === item.id ? " budgetConceptSelected" : ""}${item.conceptId && selectedConceptId === item.conceptId ? " notificationTarget" : ""}`} key={item.id}><span><button type="button" className="budgetConceptSelect" aria-pressed={selectedBudgetLineId === item.id} onClick={() => { setSelectedBudgetLineId(item.id); setSelectedConceptId(null); reset(); if (item.conceptId) setConceptId(item.conceptId); }}><b>{item.concept}</b></button><small className="conceptBudgetInfo">{item.source} · Gastado {item.spendUnverified ? "pendiente de vincular por ID" : `${money(spent)}${spentPct === null ? " (—)" : ` (${pct(spentPct)}%)`}`} · Disponible {item.spendUnverified ? "pendiente de vincular por ID" : `${money(remaining)}${remainingPct === null ? " (—)" : ` (${pct(remainingPct)}%)`}`}</small>{item.conceptId && (() => {
          const coverage = coverageFor(item.conceptId);
          const totals = coverage.reduce((sum, part) => ({
            tasks: sum.tasks + part.taskRemainderMinor,
            obligations: sum.obligations + part.obligationCoveredRemainingMinor,
            uncovered: sum.uncovered + part.obligationUncoveredMinor,
            free: sum.free + part.freeRemainderMinor,
            excess: sum.excess + part.excessMinor,
          }), { tasks: 0, obligations: 0, uncovered: 0, free: 0, excess: 0 });
          const labels = [
            totals.tasks > 0 && `Tareas reservadas ${money(totals.tasks)}`,
            totals.obligations > 0 && `Obligaciones cubiertas ${money(totals.obligations)}`,
            totals.uncovered > 0 && `Obligaciones sin cobertura ${money(totals.uncovered)}`,
            totals.free > 0 && `Libre ${money(totals.free)}`,
            totals.excess > 0 && `Exceso ${money(totals.excess)}`,
          ].filter(Boolean);
          return labels.length ? <small className="conceptBudgetInfo">{labels.join(" · ")}</small> : null;
        })()}</span><strong>{money(item.unassigned || item.actualOnly ? spent : item.amount)}<small>{item.unassigned ? "gasto sin concepto" : item.spendUnverified ? "ejecución sin atribuir" : item.pending ? "relación por revisar" : item.actualOnly ? "gasto sin asignación mensual" : "asignado"}</small></strong><div className={`conceptBudgetBar${item.unassigned || item.actualOnly ? " unassigned" : ""}`} role="progressbar" aria-label={`Gastado de ${item.concept}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, spentPct || 0)}><i style={{ width: `${Math.max(0, Math.min(100, spentPct || 0))}%` }} /></div></div>; }) : <Empty>Esta partida aún no tiene conceptos presupuestados.</Empty>}</div>
        <div><div className="categoryExpenseHead"><h3>Gastos registrados</h3><button className="primary" onClick={() => newTransaction(selected.id)}>＋ Registrar gasto</button></div>{categoryTransactions.length ? <div className="categoryExpenseList">{categoryTransactions.map((item) => <button className="categoryExpenseRow" key={`${item.transaction.id}-${item.isFeeOnly ? "fee" : "amount"}`} onClick={() => openTransaction(item.transaction)}><span><b>{item.label}</b><small>{dateLabel(item.transaction.occurredOn)} · {item.isFeeOnly ? "Cargo bancario" : item.transaction.obligationOccurrenceId ? "Gasto de obligación" : "Movimiento confirmado"}{item.transaction.paymentMethod === "recharge" && !item.isFeeOnly ? ` · principal ${money(item.transaction.amountMinor)} + comisión/cargo ${money(item.transaction.rechargeTaxMinor || 0)}` : ""}{item.transaction.feeMinor > 0 && !item.isFeeOnly ? ` · comisión ${money(item.transaction.feeMinor)}` : ""}</small></span><strong>{money(item.amount)}</strong><i>›</i></button>)}</div> : <Empty>No hay gastos reportados en esta partida.</Empty>}</div></div>
      {selectedForecasts.length > 0 && <div className="incomeBudgetSection"><div className="panelHead"><div><h3>Gastos previstos y conciliación de tareas</h3><p className="soft">El estimado pendiente y el gasto ejecutado sin cobertura se muestran por separado. Las tareas sin fecha no se incluyen en la previsión estimada mensual.</p></div><strong>{money(selectedForecasts.reduce((sum, item) => sum + item.unbudgetedMinor, 0))}</strong></div>{selectedForecasts.map((item) => { const task=data.tasks.find((candidate)=>candidate.id===item.taskId),executionGap=executedUncoveredForMonth(item,month); return <div className="budgetCategory" key={item.taskId}><i style={{ background: selected.color }} /><div><button className="lineTitle" onClick={() => openForecastTask(item.taskId)}>{task?.title || "Tarea"}</button><span className="taskForecastContext">{taskForecastContext(data, task)}</span><span>{item.estimateMinor===null?"Sin estimado total":item.adjustmentPending?"Requiere revisar asignaciones anteriores o remanentes":"Estimado pendiente de presupuestar"} · gastado {money(item.spentMinor)}{executionGap>0?` · ${money(executionGap)} ejecutado sin cobertura en ${monthLabel}`:""}</span></div>{item.unbudgetedMinor > 0 && <strong>{money(item.unbudgetedMinor)}<small>sin presupuestar</small></strong>}{item.adjustmentPending ? <button onClick={() => openForecastTask(item.taskId)}>Revisar</button> : <button onClick={() => setForecastTaskId(item.taskId)}>{executionGap>0&&item.unbudgetedMinor===0?"Conciliar":"Incorporar"}</button>}</div>; })}</div>}
      {data.finance.settings.schemaV18Ready === true ? <>{!selectedLine && <div className="form budgetAdditionForm">{data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={budgetSpaceId} onChange={setBudgetSpaceId} />}<form className="form" onSubmit={submit}><h3>{editing ? `Editar ${data.finance.concepts.find((item)=>item.id===editing.conceptId)?.concept || editing.concept}` : "Añadir presupuesto por concepto"}</h3><div className="formgrid"><label>Concepto*<select required value={conceptId} onChange={(e) => setConceptId(e.target.value)}><option value="">Selecciona…</option>{data.finance.concepts.filter((item)=>item.active&&data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===selected.id&&relation.conceptId===item.id)).map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select></label><label>Importe adicional RD$*<input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label></div><label>Detalle de la asignación (opcional)<textarea maxLength={1000} rows={2} value={allocationDetail} onChange={(e) => setAllocationDetail(e.target.value)} placeholder="Ej.: ajuste para reparación del vehículo" /></label><div className="formActions">{editing && <button type="button" onClick={reset}>Cancelar edición</button>}<button type="button" onClick={() => setConceptManagerOpen(true)}>Gestionar conceptos</button><button className="primary">{editing ? "Guardar cambios" : "Añadir a esta partida"}</button></div></form></div>}{selectedLine && <Modal title={selectedLine.concept} onClose={() => { setSelectedBudgetLineId(null); reset(); }}><div className="form conceptModalForm">{selectedLine && <div className="conceptModalSummary"><div><span>Presupuesto efectivo</span><b>{money(selectedLine.amount)}</b></div><div><span>Gastado</span><b>{selectedLine.spendUnverified ? "Por revisar" : money(selectedLineSpent)}</b></div><div><span>Disponible</span><b>{selectedLine.spendUnverified ? "Por revisar" : money(Math.max(0, selectedLine.amount - selectedLineSpent))}</b></div></div>}{data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={budgetSpaceId} onChange={setBudgetSpaceId} />}{selectedLine && <div className="budgetAssignmentPanel"><div className="budgetAssignmentHead"><div><h3>Asignaciones · {selectedLine.concept}</h3><p className="soft">Consulta y administra las asignaciones de este concepto.</p></div><button type="button" onClick={() => { setSelectedBudgetLineId(null); reset(); }}>Cerrar</button></div>{selectedLine.allocations.length ? <div className="budgetAssignmentList">{selectedLine.allocations.map((allocation) => { const taskLinked = data.finance.taskBudgetAllocations.some((link) => link.budgetId === allocation.id); return <div className="budgetAssignmentItem" key={allocation.id}><span><b>{allocation.allocationType === "base" ? "Base" : "Adicional"}</b><small>{data.finance.spaces.find((space) => space.id === allocation.spaceId)?.name || "Espacio sin asignar"}{allocation.sourceTaskId ? " · Vinculada a una tarea" : ""}</small>{allocation.allocationDetail && <small className="allocationDetailText">{allocation.allocationDetail}</small>}</span><strong>{money(allocation.assignedMinor)}</strong><div><button type="button" disabled={selectedLine.pending} onClick={() => openEdit(allocation)}>Editar</button><button type="button" disabled={selectedLine.pending || taskLinked} title={taskLinked ? "Esta asignación está vinculada a una tarea" : undefined} className="textDanger" onClick={() => window.confirm("¿Eliminar esta asignación? Esta acción no cambia movimientos confirmados.") && act("finance.budget.delete", { id: allocation.id })}>Eliminar</button></div></div>; })}</div> : <p className="soft">Este elemento no tiene asignaciones manuales.</p>}{!selectedLine.unassigned && !selectedLine.pending && selectedLine.conceptId && !selectedLine.actualOnly && <div className="buttonRow budgetAssignmentActions">{renderReminder("budgets", { entityType: "budget_concept", entityId: selected.id, periodKey: month, conceptId: selectedLine.conceptId })}<button type="button" onClick={() => newTransaction(selected.id, selectedLine.conceptId!)}>Registrar gasto</button><button type="button" onClick={() => addTo(selectedLine.conceptId!)}>＋ Adicional</button></div>}</div>}<form className="form" onSubmit={submit}><h3>{editing ? `Editar ${data.finance.concepts.find((item)=>item.id===editing.conceptId)?.concept || editing.concept}` : "Añadir presupuesto por concepto"}</h3><div className="formgrid"><label>Concepto*<select required value={conceptId} onChange={(e) => setConceptId(e.target.value)}><option value="">Selecciona…</option>{data.finance.concepts.filter((item)=>item.active&&data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===selected.id&&relation.conceptId===item.id)).map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select></label><label>Importe adicional RD$*<input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label></div><label>Detalle de la asignación (opcional)<textarea maxLength={1000} rows={2} value={allocationDetail} onChange={(e) => setAllocationDetail(e.target.value)} placeholder="Ej.: ajuste para reparación del vehículo" /></label><div className="formActions">{editing && <button type="button" onClick={reset}>Cancelar edición</button>}<button type="button" onClick={() => setConceptManagerOpen(true)}>Gestionar conceptos</button><button className="primary">{editing ? "Guardar cambios" : "Añadir a esta partida"}</button></div></form></div></Modal>}</> : <form className="form budgetAdditionForm" onSubmit={submit}><h3>{editing ? `Editar ${editing.concept}` : "Añadir asignación existente"}</h3><div className="infoBox"><b>Compatibilidad temporal v17</b><span>La selección por ID se activará al instalar v18. Los cambios actuales conservan el texto existente para revisión individual posterior.</span></div><div className="formgrid"><label>Concepto*<input required maxLength={500} value={legacyConcept} onChange={(e) => setLegacyConcept(e.target.value)} /></label><label>Importe asignado RD$*<input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label></div><div className="formActions">{editing && <button type="button" onClick={reset}>Cancelar edición</button>}<button className="primary">{editing ? "Guardar cambios" : "Añadir a esta partida"}</button></div></form>}
      {forecastTaskId && <IncorporateTaskForecastModal taskId={forecastTaskId} month={month} data={data} act={act} close={() => setForecastTaskId(null)} onManageConcepts={() => setConceptManagerOpen(true)} />}
      {conceptManagerOpen && <ConceptManager data={data} act={act} close={() => setConceptManagerOpen(false)} />}
      <LegacyReviewQueue data={data} act={act} />
    </section>;
  }
  const income = data.finance.incomeBudgets.filter((item) => item.month === month);
  const priorMonth = previousMonth(month);
  const monthBudgetRows = data.finance.budgets.filter((item) => item.month === month);
  const previousBudgetRows = data.finance.budgets.filter((item) => item.month === priorMonth);
  const expenseTotalsFor = (targetMonth: string, rows: FinanceBudget[]) => {
    const goalSpentByCategory = new Map<string, number>();
    for (const transaction of data.finance.transactions) {
      if (transaction.type !== "expense" || transaction.status !== "confirmed" || !transaction.occurredOn.startsWith(targetMonth) || !transaction.categoryId || transaction.goalReservationConsumedMinor <= 0) continue;
      goalSpentByCategory.set(transaction.categoryId, (goalSpentByCategory.get(transaction.categoryId) || 0) + transaction.goalReservationConsumedMinor);
    }
    return rows.reduce((totals, row) => {
      const goalSpent = Math.min(row.spentMinor, goalSpentByCategory.get(row.categoryId) || 0);
      const nonGoalSpent = Math.max(0, row.spentMinor - goalSpent);
      const expenseBudget = Math.max(0, row.effectiveAssignedMinor - row.goalAllocatedMinor);
      totals.expenseBudget += expenseBudget;
      totals.goalAllocated += row.goalAllocatedMinor;
      totals.remaining += row.remainingMinor;
      if (expenseBudget > 0) totals.budgetSpent += nonGoalSpent;
      else totals.otherSpent += nonGoalSpent;
      return totals;
    }, { expenseBudget: 0, goalAllocated: 0, budgetSpent: 0, otherSpent: 0, remaining: 0 });
  };
  const currentExpenseTotals = expenseTotalsFor(month, monthBudgetRows);
  const previousExpenseTotals = expenseTotalsFor(priorMonth, previousBudgetRows);
  const expenseBudgetTotal = currentExpenseTotals.expenseBudget;
  const expenseGoalTotal = currentExpenseTotals.goalAllocated;
  const spentTotal = currentExpenseTotals.budgetSpent;
  const otherExpenseTotal = currentExpenseTotals.otherSpent;
  const budgetRemainingTotal = currentExpenseTotals.remaining;
  const incomeExpectedTotal = income.reduce((sum, item) => sum + item.expectedMinor, 0);
  const incomeReceivedFor = (targetMonth: string) => {
    const forecastOccurrences = new Set(data.finance.incomeBudgets.filter((item) => item.month === targetMonth).map((item) => item.id.slice("income-".length)));
    return data.finance.transactions.filter((item) => item.type === "income" && item.status === "confirmed" && item.occurredOn.startsWith(targetMonth)).reduce((totals, item) => {
      if (item.obligationOccurrenceId && forecastOccurrences.has(item.obligationOccurrenceId)) totals.forecast += item.amountMinor;
      else totals.other += item.amountMinor;
      return totals;
    }, { forecast: 0, other: 0 });
  };
  const incomeReceivedTotal = incomeReceivedFor(month).forecast;
  const otherIncomeReceivedTotal = incomeReceivedFor(month).other;
  const previousExpenseBudget = previousExpenseTotals.expenseBudget;
  const previousSpent = previousExpenseTotals.budgetSpent;
  const previousRemaining = previousBudgetRows.reduce((sum, item) => sum + item.remainingMinor, 0);
  const previousIncome = data.finance.incomeBudgets.filter((item) => item.month === priorMonth);
  const previousReceived = incomeReceivedFor(priorMonth).forecast;
  const previousExpected = previousIncome.reduce((sum, item) => sum + item.expectedMinor, 0);
  return <section className="panel"><div className="panelHead"><div><h2>Presupuesto de {monthLabel}</h2><p className="soft">Abre una partida para revisar asignaciones, gastos y previsiones de tareas.</p></div><div className="buttonRow">{renderReminder("budgets", undefined, "module")}<input aria-label="Mes del presupuesto" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /><button className="primary" onClick={assignBudget}>＋ Planificar conceptos</button><button onClick={() => setConceptManagerOpen(true)}>Gestionar conceptos</button><button onClick={manageCategories}>Gestionar categorías</button></div></div>
    <div className="budgetOverviewMetrics"><div><span>Presupuestado para gastos</span><div className="budgetValueRow"><b>{money(expenseBudgetTotal)}</b><BudgetChange current={expenseBudgetTotal} previous={previousExpenseBudget} inline /></div><small className="budgetMetricSecondary">A metas, aparte: {money(expenseGoalTotal)}</small></div><div><span>Ingresos previstos</span><div className="budgetValueRow"><b>{money(incomeExpectedTotal)}</b><BudgetChange current={incomeExpectedTotal} previous={previousExpected} inline /></div></div><div><span>Gastado</span><div className="budgetValueRow"><b>{money(spentTotal)}</b><BudgetChange current={spentTotal} previous={previousSpent} inline /></div><small className="budgetMetricSecondary">Otros gastos: {money(otherExpenseTotal)}</small></div><div><span>Disponible del presupuesto</span><div className="budgetValueRow"><b>{money(budgetRemainingTotal)}</b><BudgetChange current={budgetRemainingTotal} previous={previousRemaining} inline /></div></div><div><span>Ingresos recibidos</span><div className="budgetValueRow"><b>{money(incomeReceivedTotal)}</b><BudgetChange current={incomeReceivedTotal} previous={previousReceived} inline /></div><small className="budgetMetricSecondary">Otros ingresos: {money(otherIncomeReceivedTotal)}</small></div></div>
    <div className="budgetCategoryList">{visibleCategories.map((category) => { const row = rowFor(category.id)!; const oldRow = previousBudgetRows.find((item) => item.categoryId === category.id); const total = row.effectiveAssignedMinor || 0; const used = row.spentMinor + row.goalAllocatedMinor; return <button className="budgetCategory budgetCategoryButton" onClick={() => { setSelectedConceptId(null); setSelectedId(category.id); }} key={category.id}><i style={{ background: category.color }} /><div><b>{category.name}</b><span>{[[row.spentMinor, "gastado"], [row.remainingMinor, "remanente por concepto"], [row.excessMinor || 0, "exceso"], [row.freeRemainderMinor || 0, "libre"]].filter(([value]) => Number(value) > 0).map(([value, label]) => `${label} ${money(Number(value))}`).join(" · ") || "Sin movimientos del mes"}</span><MiniProgress value={total ? used / total * 100 : 0} tone={(row.excessMinor || 0) > 0 || used > total ? "red" : "blue"} /><small className="budgetSources">{[[row.manualBaseMinor, "Base"], [row.obligationPlannedMinor, "Obligaciones"], [row.manualAdditionalMinor, "Adicionales"], [row.goalAllocatedMinor, "Metas"]].filter(([value]) => Number(value) > 0).map(([value, label]) => `${label}: ${money(Number(value))}`).join(" · ") || "Sin asignaciones"}</small></div><strong>{money(total)}<small>presupuesto efectivo</small><BudgetChange current={row.effectiveAssignedMinor} previous={oldRow?.effectiveAssignedMinor || 0} inline /></strong></button>; })}</div>
    {visibleCategories.length === 0 && goalsThisMonth.length === 0 && income.length === 0 && monthForecasts.length === 0 && <Empty>No hay partidas con presupuesto, obligaciones, metas o gastos reportados para este mes.</Empty>}
    {goalsThisMonth.length > 0 && <div className="incomeBudgetSection goalBudgetSection"><div className="panelHead"><div><h3>Metas</h3><p className="soft">Aportes realizados en este mes e incorporados automáticamente al presupuesto.</p></div></div>{goalsThisMonth.map(({ entry, goal }) => { const category = categories.find((item) => item.id === goal.categoryId); return <div className="budgetCategory" key={entry.id}><i style={{ background: category?.color || "#1e8397" }} /><div><b>{goal.title}</b><span>{category?.name || "Metas"} · aporte del {dateLabel(entry.occurredOn)}</span><small className="budgetSources">Concepto: {entry.concept || goal.title}</small></div><strong>{money(entry.amountMinor)}<small>aporte a meta</small></strong></div>; })}</div>}
    {income.length > 0 && <div className="incomeBudgetSection"><div className="panelHead"><div><h3>Ingresos previstos</h3><p className="soft">Los ingresos recurrentes se incorporan automáticamente.</p></div></div>{income.map((item) => <div className="budgetCategory incomeBudgetCategory" key={item.id}><i style={{ background: "#21835a" }} /><div><b>{item.title}</b><span>Recibido {money(item.receivedMinor)} · pendiente {money(item.remainingMinor)}</span></div><strong>{money(item.expectedMinor)}<small>ingreso esperado</small></strong></div>)}</div>}
    {monthForecasts.length > 0 && <div className="incomeBudgetSection"><div className="panelHead"><div><h3>Gastos previstos y conciliación de tareas</h3><p className="soft">El estimado pendiente y el gasto ejecutado sin cobertura se muestran por separado.</p></div>{monthForecasts.some((item) => item.unbudgetedMinor > 0) && <strong>{money(monthForecasts.reduce((sum, item) => sum + item.unbudgetedMinor, 0))}</strong>}</div>{monthForecasts.map((item) => { const task=data.tasks.find((candidate)=>candidate.id===item.taskId),category=categories.find((candidate)=>candidate.id===item.categoryId),executionGap=executedUncoveredForMonth(item,month);return <div className="budgetCategory" key={item.taskId}><i style={{ background: category?.color || "#718096" }} /><div><button className="lineTitle" onClick={() => openForecastTask(item.taskId)}>{task?.title || "Tarea"}</button><span className="taskForecastContext">{taskForecastContext(data, task)}</span><span>{category?.name || "Partida por definir"} · {displayMonth(month)}{executionGap>0?` · ${money(executionGap)} ejecutado sin cobertura`:""}{item.adjustmentPending ? " · requiere revisar asignaciones o remanente" : ""}</span></div>{item.unbudgetedMinor > 0 && <strong>{money(item.unbudgetedMinor)}<small>sin presupuestar</small></strong>}{item.adjustmentPending ? <button onClick={() => openForecastTask(item.taskId)}>Revisar</button> : <button onClick={() => setForecastTaskId(item.taskId)}>{executionGap>0&&item.unbudgetedMinor===0?"Conciliar":"Incorporar"}</button>}</div>; })}</div>}
    <LegacyReviewQueue data={data} act={act} />
    {forecastTaskId && <IncorporateTaskForecastModal taskId={forecastTaskId} month={month} data={data} act={act} close={() => setForecastTaskId(null)} onManageConcepts={() => setConceptManagerOpen(true)} />}
    {conceptManagerOpen && <ConceptManager data={data} act={act} close={() => setConceptManagerOpen(false)} />}
  </section>;
}

type BudgetAssignmentProps = { data: AppData; act: ActionFn; month: string; setMonth: (month: string) => void; close: () => void };

export function BudgetAssignmentModal(props: BudgetAssignmentProps) {
  return props.data.finance.settings.schemaV18Ready === true
    ? <ConceptBudgetAssignmentModal {...props} />
    : <LegacyBudgetAssignmentModal {...props} />;
}

function LegacyBudgetAssignmentModal({ data, act, month, setMonth, close }: BudgetAssignmentProps) {
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const [spaceId, setSpaceId] = useState(data.finance.selectedSpaceId || "");
  const [form, setForm] = useState({ month, categoryId: categories[0]?.id || "", amount: "" });
  const existing = data.finance.budgets.find((item) => item.month === form.month && item.categoryId === form.categoryId);
  const baseAmount = existing?.manualBaseMinor ?? 0;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await act("finance.budget.set", { month: form.month, categoryId: form.categoryId, assignedMinor: minor(form.amount), spaceId });
    setMonth(form.month); close();
  };
  return <Modal title="Presupuesto de la partida" onClose={close}><form className="form" onSubmit={submit}>
    {data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={spaceId} onChange={setSpaceId} />}
    <div className="infoBox"><b>Compatibilidad temporal v17</b><span>El esquema actual permite conservar la planificación existente por texto y actualizar el presupuesto base de una partida. La gestión por concepto e ID se habilita al instalar v18.</span></div>
    <label>Mes*<input required type="month" value={form.month} onChange={(event) => setForm({ ...form, month: event.target.value })} /></label>
    <label>Partida*<select required value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <div className="infoBox"><b>Base vigente: {money(baseAmount)}</b><span>Se conservan los adicionales, movimientos y reservas existentes.</span></div>
    <label>Nuevo presupuesto base RD$*<input required type="number" min="0" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
    <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Guardar presupuesto base</button></div>
  </form></Modal>;
}

function ConceptBudgetAssignmentModal({ data, act, month, setMonth, close }: BudgetAssignmentProps) {
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const [spaceId, setSpaceId] = useState(data.finance.selectedSpaceId || "");
  const [form, setForm] = useState({ month, categoryId: categories[0]?.id || "" });
  const rowsFor = (targetMonth: string, categoryId: string) => data.finance.budgetAllocations.filter((item) => item.month === targetMonth && item.categoryId === categoryId && (!data.finance.spaceSchemaReady || item.spaceId === spaceId) && item.allocationType === "additional" && !!item.conceptId);
  type Draft = { key: string; id: string | null; conceptId: string; amount: string };
  const [drafts, setDrafts] = useState<Draft[]>(() => rowsFor(month, categories[0]?.id || "").map((item) => ({ key: item.id, id: item.id, conceptId: item.conceptId!, amount: String(item.assignedMinor / 100) })));
  const [newConceptId, setNewConceptId] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedCategory = categories.find((item) => item.id === form.categoryId);
  const currentAllocations = rowsFor(form.month, form.categoryId);
  const previous = previousMonth(form.month);
  const previousAllocations = rowsFor(previous, form.categoryId);
  const activeRelated = activeConceptsFor(data, form.categoryId);
  const proposedTotal = drafts.reduce((sum, item) => sum + minor(item.amount), 0);
  const changeSelection = (patch: Partial<typeof form>) => {
    const next = { ...form, ...patch }; setForm(next);
    setDrafts(rowsFor(next.month, next.categoryId).map((item) => ({ key: item.id, id: item.id, conceptId: item.conceptId!, amount: String(item.assignedMinor / 100) })));
    setNewConceptId(""); setNewAmount(""); setSubmitError("");
  };
  const addConcept = () => {
    const amountMinor = minor(newAmount);
    if (!newConceptId) { setSubmitError("Selecciona un concepto del catálogo."); return; }
    if (amountMinor <= 0) { setSubmitError("Indica un monto mayor que cero."); return; }
    if (drafts.some((item) => item.conceptId === newConceptId)) { setSubmitError("Ese concepto ya está en el borrador de esta partida y mes."); return; }
    setDrafts((items) => [...items, { key: `new-${newConceptId}`, id: null, conceptId: newConceptId, amount: String(amountMinor / 100) }]);
    setNewConceptId(""); setNewAmount(""); setSubmitError("");
  };
  const addPrevious = (item: FinanceBudgetAllocation) => {
    if (!item.conceptId || drafts.some((draft) => draft.conceptId === item.conceptId)) return;
    setDrafts((items) => [...items, { key: `previous-${item.id}`, id: null, conceptId: item.conceptId!, amount: String(item.assignedMinor / 100) }]);
    setSubmitError("");
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSubmitError(""); setSaving(true);
    try {
      await act("finance.budget.reconcile", { month: form.month, categoryId: form.categoryId, spaceId, allocations: drafts.map((item) => ({ id: item.id, conceptId: item.conceptId, assignedMinor: minor(item.amount) })) }, { errorDisplay: "inline" });
      setMonth(form.month); close();
    } catch (error) { setSubmitError(error instanceof Error ? error.message : "No se pudo guardar el presupuesto."); setSaving(false); }
  };
  return <Modal title="Planificar presupuesto por concepto" onClose={close} wide><form className="form budgetAssignmentForm" onSubmit={submit}>
    {data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={spaceId} onChange={(value) => { setSpaceId(value); setDrafts(data.finance.budgetAllocations.filter((item) => item.month === form.month && item.categoryId === form.categoryId && item.spaceId === value && item.allocationType === "additional" && !!item.conceptId).map((item) => ({ key: item.id, id: item.id, conceptId: item.conceptId!, amount: String(item.assignedMinor / 100) }))); setSubmitError(""); }} />}
    <div className="formgrid"><label>Mes*<input required type="month" value={form.month} onChange={(event) => changeSelection({ month: event.target.value })} /></label><label>Partida*<select required value={form.categoryId} onChange={(event) => changeSelection({ categoryId: event.target.value })}>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>
    <div className="infoBox"><b>La planificación queda vinculada por ID</b><span>Cada asignación usa el identificador del concepto, la partida y el mes. No se incorporan movimientos ni estimaciones de tareas automáticamente. Las asignaciones vinculadas a tareas requieren revisión desde la tarea.</span></div>
    <section className="budgetDraftSection"><div className="panelHead"><div><h3>Conceptos para {displayMonth(form.month)}</h3><p className="soft">Los importes de este mes se editan de forma independiente.</p></div><strong>{money(proposedTotal)}</strong></div>{drafts.length ? <div className="budgetDraftList">{drafts.map((item) => { const concept=data.finance.concepts.find((row)=>row.id===item.conceptId); const linked=currentAllocations.find((row)=>row.id===item.id); const shared=!!linked&&data.finance.taskBudgetAllocations.some((row)=>row.budgetId===linked.id); return <div className="budgetDraftRow" key={item.key}><span><b>{concept?.concept || "Concepto archivado"}</b>{linked && shared && <small>Vinculado a una o más tareas; la porción se protege.</small>}</span><label><span>Monto RD$</span><input aria-label={`Monto para ${concept?.concept || "concepto"}`} type="number" min="0" step="0.01" required value={item.amount} onChange={(event) => setDrafts((items) => items.map((draft) => draft.key === item.key ? { ...draft, amount: event.target.value } : draft))} /></label><button type="button" className="textDanger" disabled={shared} aria-label={`Quitar ${concept?.concept || "concepto"}`} onClick={() => setDrafts((items) => items.filter((draft) => draft.key !== item.key))}>Quitar</button></div>; })}</div> : <Empty>Agrega un concepto relacionado con esta partida.</Empty>}</section>
    <section className="budgetDraftSection"><div className="panelHead"><div><h3>Conceptos del mes anterior</h3><p className="soft">Al agregarlos, puedes fijar manualmente el importe del nuevo mes.</p></div></div>{previousAllocations.length ? <div className="budgetDraftList">{previousAllocations.map((item) => { const included = drafts.some((draft) => draft.conceptId === item.conceptId); return <div className="budgetPreviousRow" key={item.id}><span><b>{data.finance.concepts.find((row)=>row.id===item.conceptId)?.concept || item.concept}</b></span><strong>{money(item.assignedMinor)}</strong><button type="button" disabled={included} onClick={() => addPrevious(item)}>{included ? "Incluido" : "＋ Agregar"}</button></div>; })}</div> : <Empty>No hay conceptos presupuestados el mes anterior para esta partida.</Empty>}</section>
    <section className="budgetDraftSection"><div className="panelHead"><div><h3>Agregar desde el catálogo</h3><p className="soft">Para usar un concepto aquí, debe estar relacionado con {selectedCategory?.name || "la partida"}.</p></div></div><div className="budgetConceptComposer"><select aria-label="Concepto del catálogo" value={newConceptId} onChange={(event) => setNewConceptId(event.target.value)}><option value="">Selecciona…</option>{activeRelated.filter((item)=>!drafts.some((draft)=>draft.conceptId===item.id)).map((item)=><option value={item.id} key={item.id}>{item.concept}</option>)}</select><label>Monto RD$*<input type="number" min="0.01" step="0.01" value={newAmount} onChange={(event) => setNewAmount(event.target.value)} /></label><button type="button" onClick={addConcept}>＋ Agregar concepto</button></div>{!activeRelated.length && <p className="soft">Gestiona el catálogo desde Finanzas → Presupuesto → Gestionar conceptos.</p>}</section>
    {submitError && <div className="transferFormError" role="alert" aria-live="polite"><b>No se pudo guardar el presupuesto</b><span>{submitError}</span></div>}
    <div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving || !form.categoryId}>{saving ? "Guardando…" : "Guardar presupuesto"}</button></div>
  </form></Modal>;
}

export function GoalsPanel({ data, act, onNew }: { data: AppData; act: ActionFn; onNew: () => void }) {
  const [contribution, setContribution] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [manageId, setManageId] = useState<string | null>(null);
  const managedGoal = data.finance.goals.find((item) => item.id === manageId) || null;
  return <section className="panel"><div className="panelHead"><div><h2>Metas de ahorro</h2><p className="soft">Los aportes amplían el presupuesto del mes y la reserva se consume al vincular el gasto real.</p></div><button className="primary" onClick={onNew}>＋ Meta</button></div>{data.finance.goals.length ? <div className="goalGrid">{data.finance.goals.map((goal) => { const funded = goal.reservedMinor + goal.usedMinor, pct = goal.targetMinor ? funded / goal.targetMinor * 100 : 0; return <article className="goalCard" key={goal.id}><div className="goalTop"><span className={`status ${goal.status}`}>{goal.status === "completed" ? "Completada" : goal.status === "funded" ? "Financiada" : "Activa"}</span><small>{goal.targetDate ? dateLabel(goal.targetDate) : "Sin fecha objetivo"}</small></div><h3>{goal.title}</h3><strong>{money(goal.reservedMinor)}<small> disponible · {money(goal.usedMinor)} utilizado</small></strong><MiniProgress value={pct} tone={pct >= 100 ? "green" : "purple"} /><div className="goalFooter"><span>{Math.round(pct)}% · faltan {money(Math.max(0, goal.targetMinor - funded))}</span><div className="buttonRow"><button onClick={() => setManageId(goal.id)}>Gestionar</button>{goal.status !== "completed" && (contribution === goal.id ? <div className="payInline"><input autoFocus type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /><button className="primary" onClick={async () => { await act("finance.goal.contribute", { goalId: goal.id, amountMinor: minor(amount), occurredOn: localToday(), note: "Aporte" }); setContribution(null); setAmount(""); }}>Aportar</button></div> : <button onClick={() => setContribution(goal.id)}>Añadir reserva</button>)}</div></div></article>; })}</div> : <Empty>Crea una meta para separar dinero destinado a una compra o proyecto.</Empty>}{managedGoal && <GoalManager goal={managedGoal} data={data} act={act} close={() => setManageId(null)} />}</section>;
}

function goalFormState(goal?: FinanceGoal, defaultSpaceId = "") { return { title: goal?.title || "", target: goal ? String(goal.targetMinor / 100) : "", targetDate: goal?.targetDate || "", priority: goal?.priority || "media", accountId: goal?.accountId || "", categoryId: goal?.categoryId || "", spaceId: goal?.spaceId || goal?.effectiveSpaceId || defaultSpaceId, linkedTaskId: goal?.linkedTaskId || "", linkedProjectId: goal?.linkedProjectId || "" }; }

export function GoalFormModal({ data, act, close }: { data: AppData; act: ActionFn; close: () => void }) {
  const metas = data.finance.categories.find((item) => item.kind === "expense" && item.name === "Metas");
  const [form, setForm] = useState({ ...goalFormState(undefined, data.finance.selectedSpaceId || data.finance.defaultSpaceId || ""), categoryId: metas?.id || data.finance.categories.find((item) => item.kind === "expense")?.id || "" });
  return <GoalEditForm title="Nueva meta de ahorro" form={form} setForm={setForm} data={data} close={close} submit={async () => { await act("finance.goal.create", { ...form, targetMinor: minor(form.target) }); close(); }} />;
}

function GoalManager({ goal, data, act, close }: { goal: FinanceGoal; data: AppData; act: ActionFn; close: () => void }) {
  const [form, setForm] = useState(goalFormState(goal, data.finance.selectedSpaceId || data.finance.defaultSpaceId || ""));
  const [editEntry, setEditEntry] = useState<string | null>(null);
  const [entryAmount, setEntryAmount] = useState("");
  const entries = data.finance.goalEntries.filter((item) => item.goalId === goal.id);
  const used = data.finance.transactions.filter((item) => item.goalId === goal.id && item.status === "confirmed" && item.goalReservationConsumedMinor > 0);
  return <Modal title={`Gestionar · ${goal.title}`} onClose={close} wide><GoalEditForm embedded title="Datos de la meta" form={form} setForm={setForm} data={data} close={close} submit={async () => { await act("finance.goal.update", { id: goal.id, ...form, targetMinor: minor(form.target) }); close(); }} /><hr /><h3>Historial de aportes</h3>{entries.length ? entries.map((entry) => <div className={`conceptRow ${entry.voidedAt ? "voided" : ""}`} key={entry.id}><span><b>{entry.concept || goal.title}</b><small>{dateLabel(entry.occurredOn)}{entry.voidedAt ? " · Revertido" : ""}</small></span>{editEntry === entry.id ? <div className="payInline"><input type="number" min="0.01" step="0.01" value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} /><button className="primary" onClick={async () => { await act("finance.goal.entry.update", { id: entry.id, amountMinor: minor(entryAmount) }); setEditEntry(null); }}>Guardar</button><button onClick={() => setEditEntry(null)}>×</button></div> : <><strong>{money(entry.amountMinor)}</strong>{!entry.voidedAt && <div><button onClick={() => { setEditEntry(entry.id); setEntryAmount(String(entry.amountMinor / 100)); }}>Editar</button><button className="textDanger" onClick={() => window.confirm("¿Revertir este aporte? La operación quedará en el historial.") && act("finance.goal.entry.revert", { id: entry.id })}>Revertir</button></div>}</>}</div>) : <Empty>Esta meta todavía no tiene aportes.</Empty>}{used.length > 0 && <><h3>Reserva aplicada a gastos</h3>{used.map((item) => <div className="conceptRow" key={item.id}><span><b>{item.description}</b><small>{dateLabel(item.occurredOn)} · Movimiento confirmado</small></span><strong>{money(item.goalReservationConsumedMinor)}</strong></div>)}</>}</Modal>;
}

function GoalEditForm({ title, form, setForm, data, close, submit, embedded = false }: { title: string; form: ReturnType<typeof goalFormState>; setForm: (value: ReturnType<typeof goalFormState>) => void; data: AppData; close: () => void; submit: () => Promise<void>; embedded?: boolean }) {
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const content = <form className="form" onSubmit={async (event) => { event.preventDefault(); await submit(); }}><h3>{title}</h3><label>Nombre*<input required autoFocus={!embedded} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label><div className="formgrid"><label>Objetivo RD$*<input required type="number" min="0.01" step="0.01" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></label><label>Fecha objetivo<input type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} /></label></div><div className="formgrid"><label>Prioridad<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></label><label>Categoría presupuestaria*<select required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div><div className="formgrid"><label>Vincular a tarea<select value={form.linkedTaskId} onChange={(e) => setForm({ ...form, linkedTaskId: e.target.value })}><option value="">Sin tarea</option>{data.tasks.filter((item) => !item.archived).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>Vincular a proyecto<select value={form.linkedProjectId} onChange={(e) => setForm({ ...form, linkedProjectId: e.target.value })}><option value="">Sin proyecto</option>{data.projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>{data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={form.spaceId} onChange={(spaceId) => setForm({ ...form, spaceId })} />}<label>Cuenta de referencia<select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}><option value="">Sin cuenta específica</option>{data.finance.accounts.filter((item) => !item.archived).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><div className="infoBox"><b>Presupuesto automático</b><span>Cada aporte aumentará el presupuesto de la categoría elegida y aparecerá con el nombre de esta meta, sin reducir lo que ya habías destinado.</span></div><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Guardar</button></div></form>;
  return embedded ? content : <Modal title={title} onClose={close}>{content}</Modal>;
}

function activeConceptsFor(data: AppData, categoryId: string) {
  const related = new Set(data.finance.conceptCategories.filter((item) => item.active && item.categoryId === categoryId).map((item) => item.conceptId));
  return data.finance.concepts.filter((item) => item.active && related.has(item.id));
}

function taskForecastContext(data: AppData, task?: Task) {
  if (!task) return "Tarea no disponible";
  const parents: string[] = [];
  const seen = new Set<string>([task.id]);
  let parentId = task.parentId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = data.tasks.find((item) => item.id === parentId);
    if (!parent) break;
    parents.unshift(parent.title);
    parentId = parent.parentId;
  }
  const project = data.projects.find((item) => item.id === task.projectId)?.name;
  return [project ? `Proyecto: ${project}` : "Sin proyecto", parents.length ? `Jerarquía: ${[...parents, task.title].join(" › ")}` : "Tarea independiente", task.scheduledDate ? `Programada: ${dateLabel(task.scheduledDate)}` : "Sin fecha programada"].join(" · ");
}

export function ConceptManager({ data, act, close }: { data: AppData; act: ActionFn; close: () => void }) {
  const concepts = data.finance.concepts;
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(concepts.find((item) => item.active)?.id || null);
  const selected = concepts.find((item) => item.id === selectedId && item.active !== showArchived) || null;
  const [name, setName] = useState(selected?.concept || "");
  const [categoryIds, setCategoryIds] = useState<string[]>(selected ? data.finance.conceptCategories.filter((item) => item.active && item.conceptId === selected.id).map((item) => item.categoryId) : []);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const normalizeConcept = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("es-DO");
  const visibleConcepts = concepts.filter((item) => item.active !== showArchived && item.concept.toLocaleLowerCase("es-DO").includes(search.trim().toLocaleLowerCase("es-DO")));
  const duplicateGroups = new Map<string, FinanceConcept[]>();
  for (const concept of concepts) {
    const key = normalizeConcept(concept.concept);
    const group = duplicateGroups.get(key) || [];
    group.push(concept);
    duplicateGroups.set(key, group);
  }
  const duplicates = [...duplicateGroups.values()].filter((group) => group.length > 1);
  const choose = (concept: FinanceConcept | null) => { setSelectedId(concept?.id || null); setName(concept?.concept || ""); setCategoryIds(concept ? data.finance.conceptCategories.filter((item) => item.active && item.conceptId === concept.id).map((item) => item.categoryId) : []); setCreating(!concept); setError(""); };
  const toggleCategory = (id: string) => setCategoryIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(""); setSaving(true);
    try {
      if (creating) {
        await act("finance.concept.create", { concept: name, categoryIds });
        close();
      } else if (selected) await act("finance.concept.update", { id: selected.id, concept: name, categoryIds });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo guardar el concepto"); }
    finally { setSaving(false); }
  };
  const archive = async () => { if (!selected || !window.confirm(`¿Archivar “${selected.concept}”? Se conservarán sus movimientos y asignaciones anteriores.`)) return; await act("finance.concept.set_active", { id: selected.id, active: false }); };
  const switchArchiveView = () => { setShowArchived((current) => !current); setSelectedId(null); setName(""); setCategoryIds([]); setCreating(false); setError(""); };
  return <Modal title="Catálogo de conceptos" onClose={close} wide><div className="conceptManager"><aside className="conceptManagerList"><button className="primary" type="button" onClick={() => choose(null)}>＋ Nuevo concepto</button><button type="button" className="conceptArchiveToggle" aria-pressed={showArchived} onClick={switchArchiveView}>{showArchived ? `Ver activos (${concepts.filter((item) => item.active).length})` : `Ver archivados (${concepts.filter((item) => !item.active).length})`}</button><label className="conceptSearch">Buscar concepto<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre del concepto" /></label>{visibleConcepts.map((item) => <button type="button" className={item.id === selectedId && !creating ? "active" : ""} key={item.id} onClick={() => choose(item)}><b>{item.concept}</b><small>{item.active ? "Activo" : "Archivado"} · {data.finance.conceptCategories.filter((link) => link.conceptId === item.id && link.active).length} partidas</small></button>)}{!visibleConcepts.length && <p className="soft">No hay conceptos {showArchived ? "archivados" : "activos"} que coincidan con la búsqueda.</p>}</aside><form className="form" onSubmit={submit}><div className="infoBox"><b>Identificador persistente</b><span>Renombrar conserva el ID y los vínculos existentes. Archivar impide nuevas selecciones y mantiene el historial.</span></div>{data.finance.settings.schemaV18Ready !== true && <div className="warningBox"><b>Esquema v18 pendiente</b><span>El catálogo queda en modo de consulta hasta instalar la migración autorizada.</span></div>}{duplicates.length > 0 && <div className="warningBox"><b>Posibles conceptos duplicados</b><span>Coinciden al ignorar acentos y espacios. Revisa cada ID y sus usos; no se fusionan ni reclasifican automáticamente.</span>{duplicates.map((group) => <small key={normalizeConcept(group[0].concept)}>{group.map((item) => `“${item.concept}” · ID ${item.id} · ${data.finance.transactions.filter((row) => row.conceptId === item.id).length} movimientos · ${data.finance.budgetAllocations.filter((row) => row.conceptId === item.id).length} asignaciones`).join(" | ")}</small>)}</div>}<label>Nombre del concepto*<input required maxLength={500} value={name} onChange={(event) => setName(event.target.value)} /></label><fieldset className="conceptCategoryChoices"><legend>Partidas de gasto relacionadas</legend>{categories.map((category) => <label className="checkLabel" key={category.id}><input type="checkbox" checked={categoryIds.includes(category.id)} onChange={() => toggleCategory(category.id)} />{category.name}</label>)}</fieldset>{selected && <p className="soft">ID: {selected.id} · Uso: {data.finance.transactions.filter((item) => item.conceptId === selected.id).length} movimientos · {data.finance.budgetAllocations.filter((item) => item.conceptId === selected.id).length} asignaciones · {data.tasks.filter((item) => item.expenseConceptId === selected.id).length} tareas.</p>}{error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions">{selected && selected.active && <button type="button" className="textDanger" onClick={archive}>Archivar</button>}{selected && !selected.active && <button type="button" onClick={() => act("finance.concept.set_active", { id: selected.id, active: true })}>Reactivar</button>}<button type="button" onClick={close}>Cerrar</button><button className="primary" disabled={saving || data.finance.settings.schemaV18Ready !== true}>{saving ? "Guardando…" : creating ? "Crear concepto" : "Guardar cambios"}</button></div></form></div></Modal>;
}

function LegacyReviewQueue({ data, act }: { data: AppData; act: ActionFn }) {
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const [budgetId, setBudgetId] = useState<string | null>(null);
  const pendingTransactions = data.finance.transactions.filter((item) => item.type === "expense" && item.conceptId === null && item.conceptReviewStatus === "pending");
  const pendingBudgets = data.finance.budgetAllocations.filter((item) => item.conceptId === null);
  const transaction = pendingTransactions.find((item) => item.id === transactionId);
  const budget = pendingBudgets.find((item) => item.id === budgetId);
  if (!pendingTransactions.length && !pendingBudgets.length) return null;
  return <section className="incomeBudgetSection legacyConceptReview"><div className="panelHead"><div><h3>Revisión de datos históricos</h3><p className="soft">Los importes y movimientos se conservaron sin reclasificación automática. Revisa cada registro por separado.</p></div><span>{pendingTransactions.length + pendingBudgets.length} pendientes</span></div>{pendingTransactions.map((item) => <div className="budgetCategory" key={`tx-${item.id}`}><i style={{ background: "#a86a22" }} /><div><b>{item.description || "Movimiento sin descripción"}</b><span>{dateLabel(item.occurredOn)} · {data.finance.categories.find((category) => category.id === item.categoryId)?.name || "Sin partida"}</span></div><strong>{money(item.amountMinor + (item.rechargeTaxMinor || 0))}<small>monto sin cambios</small></strong><button onClick={() => setTransactionId(item.id)}>Revisar</button></div>)}{pendingBudgets.map((item) => <div className="budgetCategory" key={`budget-${item.id}`}><i style={{ background: "#a86a22" }} /><div><b>{item.concept || "Asignación histórica"}</b><span>{displayMonth(item.month)} · {data.finance.categories.find((category) => category.id === item.categoryId)?.name || "Sin partida"}</span></div><strong>{money(item.assignedMinor)}<small>asignación conservada</small></strong><button onClick={() => setBudgetId(item.id)}>Revisar</button></div>)}{transaction && <LegacyTransactionReviewModal transaction={transaction} data={data} act={act} close={() => setTransactionId(null)} />}{budget && <LegacyBudgetReviewModal budget={budget} data={data} act={act} close={() => setBudgetId(null)} />}</section>;
}

function LegacyTransactionReviewModal({ transaction, data, act, close }: { transaction: FinanceTransaction; data: AppData; act: ActionFn; close: () => void }) {
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const [categoryId, setCategoryId] = useState(transaction.categoryId || categories[0]?.id || "");
  const [conceptId, setConceptId] = useState("");
  const [detail, setDetail] = useState(transaction.detail || transaction.description || "");
  const [error, setError] = useState("");
  const concepts = activeConceptsFor(data, categoryId);
  const oldCategory = data.finance.categories.find((item) => item.id === transaction.categoryId)?.name || "Sin partida";
  const newCategory = categories.find((item) => item.id === categoryId)?.name || "Sin partida";
  const selectedConcept = concepts.find((item) => item.id === conceptId)?.concept || "Sin seleccionar";
  const historicalExpenseMinor = transaction.amountMinor + (transaction.rechargeTaxMinor || 0);
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); try { await act("finance.transaction.review_legacy", { id: transaction.id, categoryId, conceptId, detail }); close(); } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo revisar el movimiento"); } };
  return <Modal title="Revisar movimiento histórico" onClose={close}><form className="form" onSubmit={submit}>
    <div className="infoBox"><b>Antes</b><span>{dateLabel(transaction.occurredOn)} · {oldCategory} · {transaction.description || "Sin descripción"} · {money(historicalExpenseMinor)}</span><small>El texto original se conserva; inicialmente se propone usarlo como detalle, pero puedes editarlo.</small></div>
    <label>Partida*<select required value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setConceptId(""); }}>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <label>Concepto real*<select required value={conceptId} onChange={(event) => setConceptId(event.target.value)}><option value="">Selecciona el concepto</option>{concepts.map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select></label>
    <label>Detalle independiente<textarea maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} /></label>
    <div className="infoBox"><b>Vista previa · {transaction.occurredOn.slice(0, 7)}</b><span>Partida: {oldCategory} → {newCategory} · concepto: {selectedConcept} · detalle: {detail.trim() || "Sin detalle"}.</span><small>{oldCategory === newCategory ? `No cambia el gasto ejecutado de la partida. El total histórico de ${money(historicalExpenseMinor)} y el saldo de la cuenta permanecen iguales.` : `El gasto ejecutado del mes bajará ${money(historicalExpenseMinor)} en ${oldCategory} y subirá el mismo monto en ${newCategory}. No cambia el total de gastos, las asignaciones aprobadas ni el saldo de la cuenta.`}</small></div>
    {error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={data.finance.settings.schemaV18Ready !== true}>Confirmar esta corrección</button></div>
  </form></Modal>;
}

function LegacyBudgetReviewModal({ budget, data, act, close }: { budget: FinanceBudgetAllocation; data: AppData; act: ActionFn; close: () => void }) {
  const [conceptId, setConceptId] = useState("");
  const [error, setError] = useState("");
  const concepts = activeConceptsFor(data, budget.categoryId);
  const category = data.finance.categories.find((item) => item.id === budget.categoryId)?.name || "Partida";
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); try { await act("finance.budget.review_legacy", { id: budget.id, conceptId }); close(); } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo revisar la asignación"); } };
  return <Modal title="Revisar asignación histórica" onClose={close}><form className="form" onSubmit={submit}><div className="infoBox"><b>Registro conservado</b><span>{displayMonth(budget.month)} · {category} · texto original “{budget.concept}” · {money(budget.assignedMinor)}</span></div><label>Concepto del catálogo*<select required value={conceptId} onChange={(event) => setConceptId(event.target.value)}><option value="">Selecciona el concepto</option>{concepts.map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}</select></label><div className="infoBox"><b>Vista previa</b><span>Solo se agregará el vínculo al ID elegido. Mes, partida, descripción y monto de la asignación permanecerán intactos.</span></div>{error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={data.finance.settings.schemaV18Ready !== true}>Confirmar vínculo</button></div></form></Modal>;
}

export function IncorporateTaskForecastModal({ taskId, month, data, act, close, onManageConcepts }: { taskId: string; month: string; data: AppData; act: ActionFn; close: () => void; onManageConcepts: () => void }) {
  const task = data.tasks.find((item) => item.id === taskId);
  const forecasts = deriveTaskForecasts({ tasks: task ? [task] : [], taskSpend: data.finance.taskSpend, taskSpendByMonth: data.finance.taskSpendByMonth, allocations: data.finance.taskBudgetAllocations }).forecasts;
  const forecast = forecasts.find((item) => item.taskId === taskId);
  const categories = data.finance.categories.filter((item) => item.kind === "expense");
  const [spaceId, setSpaceId] = useState(task?.financeSpaceId || data.finance.selectedSpaceId || data.finance.defaultSpaceId || "");
  const [targetMonth, setTargetMonth] = useState(forecast?.month || forecast?.executionCoverageByMonth.find((item)=>item.uncoveredMinor>0)?.month || month);
  const [categoryId, setCategoryId] = useState(task?.expenseCategoryId || categories[0]?.id || "");
  const [conceptId, setConceptId] = useState(task?.expenseConceptId || "");
  const relatedConcepts = activeConceptsFor(data, categoryId);
  const matchingBudgets = data.finance.budgetAllocations.filter((item) => item.month === targetMonth && item.categoryId === categoryId && (item.conceptId === conceptId || (item.allocationType === "base" && item.conceptId === null)) && (!data.finance.spaceSchemaReady || item.spaceId === spaceId));
  const [budgetId, setBudgetId] = useState("");
  const currentTaskPortion = data.finance.taskBudgetAllocations.find((item) => item.taskId === taskId && item.budgetId === budgetId)?.amountMinor || 0;
  const selectedBudget = matchingBudgets.find((item) => item.id === budgetId);
  const otherTaskPortions = budgetId ? data.finance.taskBudgetAllocations.filter((item) => item.budgetId === budgetId && item.taskId !== taskId).reduce((sum, item) => sum + item.amountMinor, 0) : 0;
  const availableForMonth = (candidateMonth: string) => (forecast?.month===candidateMonth?forecast.unbudgetedMinor:0)+executedUncoveredForMonth(forecast!,candidateMonth);
  const [amount, setAmount] = useState(forecast ? String(((forecast.month?forecast.unbudgetedMinor:0)+executedUncoveredForMonth(forecast,forecast.month||targetMonth)) / 100) : "");
  const [error, setError] = useState("");
  const requestedPortionMinor = minor(amount);
  const addedMinor = Math.max(0, requestedPortionMinor - currentTaskPortion);
  const newBudgetTotalMinor = selectedBudget ? selectedBudget.assignedMinor : requestedPortionMinor;
  const budgetHasCapacity = !selectedBudget || otherTaskPortions + requestedPortionMinor <= selectedBudget.assignedMinor;
  const validPortion = requestedPortionMinor > currentTaskPortion && addedMinor <= (forecast ? availableForMonth(targetMonth) : 0) && budgetHasCapacity;
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(""); try { await act("finance.task_budget.incorporate", { taskId, month: targetMonth, categoryId, conceptId, amountMinor: requestedPortionMinor, spaceId, ...(budgetId ? { budgetId } : {}) }); close(); } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo incorporar el presupuesto"); } };
  if (!task || !forecast) return <Modal title="Conciliación no disponible" onClose={close}><p className="soft">La tarea ya no tiene gasto ejecutado sin cobertura ni saldo estimado pendiente.</p><div className="formActions"><button onClick={close}>Cerrar</button></div></Modal>;
  return <Modal title="Incorporar gasto previsto" onClose={close}><form className="form" onSubmit={submit}>
    {data.finance.spaceSchemaReady && <FinanceSpaceSelect spaces={data.finance.spaces} value={spaceId} onChange={(value) => { setSpaceId(value); setBudgetId(""); }} />}<div className="infoBox"><b>{task.title}</b><span>Estimado total {forecast.estimateMinor===null?"sin informar":money(forecast.estimateMinor)} · ejecutado confirmado {money(forecast.spentMinor)} · saldo estimado pendiente {forecast.remainingMinor===null?"sin estimado":money(forecast.remainingMinor)} · previsión aún sin presupuestar {money(forecast.unbudgetedMinor)} · gasto sin cobertura en {displayMonth(targetMonth)} {money(executedUncoveredForMonth(forecast,targetMonth))}</span><small>{taskForecastContext(data, task)}</small></div><div className="formgrid"><label>Mes*<input required type="month" value={targetMonth} onChange={(event) => { setTargetMonth(event.target.value); setBudgetId(""); }} /></label><label>Porción total de esta tarea en la asignación RD$*<input required type="number" min={((currentTaskPortion + 1) / 100).toFixed(2)} max={((currentTaskPortion + availableForMonth(targetMonth)) / 100).toFixed(2)} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label></div><label>Partida*<select required value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setConceptId(""); setBudgetId(""); }}>{categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Concepto*<select required value={conceptId} onChange={(event) => { setConceptId(event.target.value); setBudgetId(""); }}>{relatedConcepts.map((item) => <option value={item.id} key={item.id}>{item.concept}</option>)}{!relatedConcepts.length && <option value="">No hay conceptos habilitados</option>}</select></label>{!relatedConcepts.length && <div className="warningBox"><b>No hay conceptos habilitados</b><span>Abre el catálogo, crea o habilita un concepto para esta partida y vuelve aquí; el formulario conservará esta tarea.</span><button type="button" onClick={onManageConcepts}>Gestionar conceptos</button></div>}<label>Asignación existente para estos IDs<select value={budgetId} onChange={(event) => { const id = event.target.value; setBudgetId(id); const portion = data.finance.taskBudgetAllocations.find((item) => item.taskId === taskId && item.budgetId === id)?.amountMinor || 0; setAmount(String((portion + availableForMonth(targetMonth)) / 100)); }}><option value="">Crear una asignación nueva</option>{matchingBudgets.map((item) => <option value={item.id} key={item.id}>{item.allocationType === "base" ? "Asignación base" : item.concept} · total {money(item.assignedMinor)} · ID {item.id}</option>)}</select></label><div className="infoBox"><b>Vista previa · {displayMonth(targetMonth)}</b><span>Porción actual de esta tarea: {money(currentTaskPortion)} → {money(requestedPortionMinor)} · aumento de cobertura: {money(addedMinor)}.</span><span>Asignación total: {money(selectedBudget?.assignedMinor || 0)} → {money(newBudgetTotalMinor)} · otras tareas vinculadas que se conservan: {money(otherTaskPortions)}.</span><small>Se conserva el presupuesto existente seleccionado. Si eliges crear una asignación nueva, el importe indicado aumenta explícitamente el total presupuestado. No se crea un gasto ni se modifica ningún movimiento.</small></div>{!validPortion && <div className="warningBox">{requestedPortionMinor <= currentTaskPortion ? "La porción debe aumentar respecto al vínculo actual." : !budgetHasCapacity ? "La porción junto con las demás tareas supera el importe de la asignación existente. No se aumentará el presupuesto automáticamente." : "El aumento no puede superar el gasto ejecutado sin cobertura más el saldo estimado de este período."}</div>}{error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={data.finance.settings.schemaV18Ready !== true || !relatedConcepts.length || !validPortion}>Confirmar incorporación</button></div></form></Modal>;
}
