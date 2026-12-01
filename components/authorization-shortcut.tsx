"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type AuthorizationStatus = {
  productionExecutionReady: boolean;
  renewalRequired: boolean;
  businessWritesEnabled: boolean;
};

export function AuthorizationShortcut({ placement }: { placement: "summary" | "settings" }) {
  const [status, setStatus] = useState<AuthorizationStatus | null>(null);

  useEffect(() => {
    let active = true;
    let requestNumber = 0;
    const refresh = () => {
      const currentRequest = ++requestNumber;
      fetch("/api/mcp/authorization", { credentials: "same-origin", cache: "no-store" })
        .then(async (response) => {
          const payload = await response.json() as AuthorizationStatus;
          if (!response.ok) throw new Error("Authorization status unavailable");
          if (active && currentRequest === requestNumber) setStatus(payload);
        })
        .catch(() => {
          if (active && currentRequest === requestNumber) setStatus(null);
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };

    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const needsAttention = !!status && (
    status.renewalRequired || !status.productionExecutionReady || !status.businessWritesEnabled
  );
  if (placement === "summary" && !needsAttention) return null;

  const title = needsAttention
    ? status?.renewalRequired ? "Autorización WebAuthn pendiente" : "Revisar autorización WebAuthn"
    : status?.businessWritesEnabled ? "Autorización R1/R2 activa" : "Autorización WebAuthn";
  const description = needsAttention
    ? status?.productionExecutionReady
      ? "Las escrituras R1/R2 están cerradas hasta renovar la autorización. Abre este Site desde el celular y confirma con el autenticador del dispositivo."
      : "La configuración del release no está lista para autorizar. Abre el estado para ver el detalle."
    : placement === "settings"
      ? status?.businessWritesEnabled
        ? "Desde aquí puedes revisar o renovar la autorización cuando sea necesario. Abre esta pantalla desde el acceso directo del Site en el celular para usar el autenticador de ese dispositivo."
        : "Consulta el estado y abre la autorización desde este mismo Site y navegador."
      : "";

  return (
    <section className={`panel authorizationShortcut ${placement === "summary" ? "authorizationNotice" : "authorizationSettings"}`}>
      <div className="authorizationShortcutCopy" role={placement === "summary" && needsAttention ? "status" : undefined} aria-live={placement === "summary" && needsAttention ? "polite" : undefined}>
        <span className="authorizationShortcutEyebrow">{needsAttention ? "Acción requerida" : "Seguridad y acceso"}</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <Link className="primary authorizationShortcutLink" href="/approvals/authorization">
        {needsAttention ? "Abrir autorización" : "Abrir estado WebAuthn"}
      </Link>
    </section>
  );
}
