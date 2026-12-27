"use client";

import { useEffect, useState } from "react";

type InstallPlan = {
  compatible: boolean;
  ready: boolean;
  manifestVersion: number;
  manifestDigest: string;
  schemaDigest: string;
  csrfToken?: string;
  maintenance?: { writesSuspended: boolean; recoveryReadOnly: boolean; installAllowed: boolean };
  objectsToAdd: { kind: "create" | "add_column"; name: string }[];
  conflicts: { name: string; reason: string }[];
  error?: string;
  message?: string;
};

export default function SchemaInstallerClient() {
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");

  async function inspect() {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    setBusy(true);
    setPlan(null);
    setConfirmed(false);
    setMessage("");
    try {
      const response = await fetch("/api/admin/mcp-schema", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      const result = await response.json() as InstallPlan;
      if (!response.ok) throw new Error(result.message || "No se pudo inspeccionar el esquema.");
      setPlan(result);
      setMessage("");
    } catch (error) {
      setMessage(controller.signal.aborted
        ? "La inspección de D1 tardó demasiado. No se aplicaron cambios; puedes volver a intentarlo."
        : error instanceof Error ? error.message : "No se pudo inspeccionar el esquema.");
    } finally {
      window.clearTimeout(timeout);
      setBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void inspect(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function install() {
    if (!plan?.csrfToken || !confirmed) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/mcp-schema", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-veo-schema-csrf": plan.csrfToken },
        body: JSON.stringify({ action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest }),
      });
      const result = await response.json() as InstallPlan & { status?: string };
      if (!response.ok) throw new Error(result.message || "La instalación no se confirmó.");
      setPlan(result);
      setConfirmed(false);
      setMessage(result.ready ? "La estructura MCP quedó verificada. La ejecución de escrituras de negocio permanece deshabilitada." : "El instalador terminó; vuelve a inspeccionar el esquema.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La instalación no se confirmó.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <header className="space-y-2">
      <h1 className="text-2xl font-semibold">Preparar estructura MCP</h1>
      <p>Inspecciona D1 mediante el binding de esta aplicación. La instalación agrega únicamente objetos del manifiesto fijo; no acepta SQL ni modifica tareas, cuentas, movimientos o el ledger.</p>
    </header>
    {message && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded border p-3"><p>{message}</p><button className="rounded border px-3 py-2 disabled:opacity-50" disabled={busy} onClick={() => void inspect()}>Volver a inspeccionar</button></div>}
    {busy && <p role="status">Inspeccionando D1…</p>}
    {plan && <>
      <section className="space-y-2 rounded border p-4">
        <h2 className="font-semibold">Diagnóstico</h2>
        <p>Manifiesto MCP v{plan.manifestVersion}</p>
        <p className="break-all text-sm">SHA-256: {plan.manifestDigest}</p>
        <p className="break-all text-sm">Esquema inspeccionado: <code>{plan.schemaDigest}</code></p>
        <p>{plan.maintenance?.recoveryReadOnly ? "Recuperación de solo lectura. La instalación está deshabilitada."
          : plan.maintenance?.writesSuspended ? "Escrituras suspendidas para mantenimiento."
          : "Para instalar cambios, suspende primero las escrituras y verifica el cierre."}</p>
        <p>{plan.ready ? "Estructura lista y verificada." : plan.compatible ? `${plan.objectsToAdd.length} objetos o columnas por añadir.` : "Hay incompatibilidades; no se permite instalar."}</p>
      </section>
      {plan.objectsToAdd.length > 0 && <section className="space-y-2">
        <h2 className="font-semibold">Cambios exactos del manifiesto</h2>
        <ul className="max-h-72 list-disc space-y-1 overflow-auto pl-6 text-sm">
          {plan.objectsToAdd.map(item => <li key={`${item.kind}:${item.name}`}>{item.kind === "create" ? "Crear" : "Añadir columna"}: <code>{item.name}</code></li>)}
        </ul>
      </section>}
      {plan.conflicts.length > 0 && <section className="space-y-2" role="alert">
        <h2 className="font-semibold">Incompatibilidades detectadas</h2>
        <ul className="list-disc space-y-1 pl-6 text-sm">{plan.conflicts.map(item => <li key={`${item.name}:${item.reason}`}><code>{item.name}</code>: {item.reason}</li>)}</ul>
        <p>No se aplicaron cambios. La estructura requiere una revisión de compatibilidad.</p>
      </section>}
      {!plan.ready && plan.compatible && <section className="space-y-3 rounded border p-4">
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          <span>Confirmo que el plan mostrado corresponde a esta instalación y autorizo añadir únicamente estos objetos MCP.</span>
        </label>
        <button className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy || !confirmed || !plan.csrfToken || !plan.maintenance?.installAllowed} onClick={() => void install()}>
          {busy ? "Instalando…" : "Instalar esquema MCP"}
        </button>
      </section>}
    </>}
    <p className="text-sm">Esta operación prepara la infraestructura. El registro de WebAuthn, la exposición de propuestas y la ejecución de cambios de negocio siguen siendo controles separados.</p>
  </main>;
}
