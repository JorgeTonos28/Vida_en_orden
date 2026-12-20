"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type State = "checking" | "ready" | "accepted" | "error" | "missing";

export default function JoinPage() {
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.resolve();
      if (!active) return;
      const token = window.location.hash.slice(1);
      window.history.replaceState(null, "", window.location.pathname);
      if (!token) { setState("missing"); return; }
      try {
        const response = await fetch("/api/access", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "invite.accept", token }) });
        const body = await response.json() as { accepted?: boolean; message?: string; error?: string };
        if (!response.ok || !body.accepted) throw new Error(body.message || "La invitación no es válida para esta cuenta.");
        if (active) { setState("accepted"); setMessage("Tu espacio personal está listo. Vida en Orden no copió datos de otras personas."); }
      } catch (caught) {
        if (active) { setState("error"); setMessage(caught instanceof Error ? caught.message : "No se pudo validar la invitación."); }
      }
    })();
    return () => { active = false; };
  }, []);

  return <main className="joinPage"><section className="privacyGateCard joinCard"><div className="joinMark">V</div><em>VIDA EN ORDEN</em><h1>{state === "accepted" ? "Invitación aceptada" : state === "checking" ? "Validando invitación…" : "Acceso por invitación"}</h1>{state === "checking" ? <p>Comprobando la identidad autenticada y el enlace.</p> : <p role={state === "error" ? "alert" : "status"}>{message || (state === "missing" ? "Abre el enlace completo que te compartió el propietario. Si todavía no tienes acceso al Site, primero debe autorizarte desde ChatGPT Sites." : "")}</p>}{state === "accepted" && <Link className="primary joinButton" href="/">Entrar en Vida en Orden</Link>}{state === "missing" && <Link className="joinBack" href="/">Volver</Link>}<small>La invitación requiere iniciar sesión en el Site con el correo destinatario. Este enlace no concede acceso al Site.</small></section></main>;
}
