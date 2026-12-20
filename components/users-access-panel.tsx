"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type UserRow = { userId: string; email: string; fullName: string; status: "active" | "suspended" | "revoked"; invitedAt: number; activatedAt: number; updatedAt: number };
type InviteRow = { invitationId: string; email: string; status: "pending" | "accepted" | "expired" | "revoked"; createdAt: number; expiresAt: number; acceptedAt: number | null };
type Snapshot = { isOwner: boolean; siteInviteRequired: boolean; users: UserRow[]; invitations: InviteRow[] };

function dateLabel(value: number) {
  return Number.isFinite(value) ? new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";
}

export function UsersAccessPanel({ csrfToken }: { csrfToken: string }) {
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [shareLink, setShareLink] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/access", { cache: "no-store", credentials: "same-origin" });
    if (response.status === 403) { setVisible(false); setLoaded(true); return; }
    const body = await response.json() as Snapshot & { message?: string };
    if (!response.ok) throw new Error(body.message || "No se pudieron consultar los accesos.");
    if (!body.isOwner) { setVisible(false); setLoaded(true); return; }
    setSnapshot(body); setVisible(true); setLoaded(true);
  }, []);

  useEffect(() => { void Promise.resolve().then(refresh).catch(caught => { setError(caught instanceof Error ? caught.message : "No se pudo consultar los accesos."); setLoaded(true); }); }, [refresh]);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage(""); setShareLink("");
    try {
      const response = await fetch("/api/access", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json", "x-veo-csrf": csrfToken }, body: JSON.stringify({ action: "invite.create", email }) });
      const body = await response.json() as { inviteToken?: string; message?: string; error?: string };
      if (!response.ok || !body.inviteToken) throw new Error(body.message || body.error || "No se pudo crear la invitación.");
      setShareLink(`${window.location.origin}/join#${body.inviteToken}`);
      setEmail(""); setMessage("Invitación creada. Copia el enlace ahora; el token no se volverá a mostrar.");
      await refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo crear la invitación."); }
    finally { setBusy(false); }
  };

  const mutate = async (action: string, values: Record<string, string>, confirmation?: string) => {
    if (confirmation && !window.confirm(confirmation)) return;
    setBusy(true); setError(""); setMessage(""); setShareLink("");
    try {
      const response = await fetch("/api/access", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json", "x-veo-csrf": csrfToken }, body: JSON.stringify({ action, ...values }) });
      const body = await response.json() as { message?: string; error?: string };
      if (!response.ok) throw new Error(body.message || body.error || "No se pudo actualizar el acceso.");
      setMessage("Acceso actualizado."); await refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo actualizar el acceso."); }
    finally { setBusy(false); }
  };

  const renew = async (invitationId: string) => {
    setBusy(true); setError(""); setMessage(""); setShareLink("");
    try {
      const response = await fetch("/api/access", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json", "x-veo-csrf": csrfToken }, body: JSON.stringify({ action: "invite.renew", invitationId }) });
      const body = await response.json() as { inviteToken?: string; message?: string; error?: string };
      if (!response.ok || !body.inviteToken) throw new Error(body.message || body.error || "No se pudo renovar la invitación.");
      setShareLink(`${window.location.origin}/join#${body.inviteToken}`); setMessage("Invitación renovada. Copia el nuevo enlace; el token no se volverá a mostrar."); await refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo renovar la invitación."); }
    finally { setBusy(false); }
  };

  if (!loaded || !visible) return null;
  return <section className="panel usersAccessPanel">
    <div className="panelHead"><div><h2>Usuarios y accesos</h2><p className="soft">Cada invitado obtiene un espacio personal vacío. No se comparten registros ni configuraciones.</p></div></div>
    <div className="usersAccessNotice"><b>Acceso privado en dos pasos</b><span>Primero agrega a la persona como espectador autorizado en la configuración privada de ChatGPT Sites. Después crea aquí la invitación de Vida en Orden y comparte el enlace. Esta pantalla no cambia los permisos del Site ni envía correos.</span><small>El enlace solo funcionará para una sesión autenticada cuyo correo coincida con el destinatario.</small></div>
    <form className="usersAccessForm" onSubmit={submit}>
      <label>Correo de la persona invitada<input type="email" autoComplete="email" maxLength={320} required value={email} onChange={event => setEmail(event.target.value)} placeholder="correo verificado" /></label>
      <button className="primary" disabled={busy || !email.trim()}>{busy ? "Procesando…" : "Crear invitación"}</button>
    </form>
    {shareLink && <div className="usersAccessLink"><b>Enlace de aceptación, disponible una sola vez</b><input readOnly value={shareLink} aria-label="Enlace de invitación" onFocus={event => event.currentTarget.select()} /><button onClick={() => void navigator.clipboard?.writeText(shareLink).then(() => setMessage("Enlace copiado."), () => setMessage("Selecciona el enlace y cópialo manualmente."))}>Copiar enlace</button><small>Vence en 7 días. Evita publicarlo en espacios compartidos.</small></div>}
    {error && <p className="usersAccessError" role="alert">{error}</p>}{message && <p className="usersAccessMessage" role="status">{message}</p>}
    <div className="usersAccessList"><h3>Invitaciones</h3>{!snapshot?.invitations.length ? <p className="soft">No hay invitaciones registradas.</p> : snapshot.invitations.map(item => <article className="usersAccessRow" key={item.invitationId}><div><b>{item.email}</b><span>{item.status === "pending" ? "Pendiente" : item.status === "accepted" ? "Aceptada" : item.status === "expired" ? "Vencida" : "Revocada"} · vence {dateLabel(item.expiresAt)}</span></div><div className="usersAccessActions">{item.status === "pending" && <button disabled={busy} onClick={() => void mutate("invite.revoke", { invitationId: item.invitationId })}>Revocar</button>}{item.status === "expired" && <button disabled={busy} onClick={() => void renew(item.invitationId)}>Renovar</button>}</div></article>)}</div>
    <div className="usersAccessList"><h3>Usuarios activos y suspendidos</h3>{!snapshot?.users.length ? <p className="soft">Todavía no hay espacios invitados.</p> : snapshot.users.map(user => <article className="usersAccessRow" key={user.userId}><div><b>{user.fullName || user.email}</b><span>{user.email} · {user.status === "active" ? "Activo" : user.status === "suspended" ? "Suspendido" : "Revocado"} · desde {dateLabel(user.activatedAt)}</span></div><div className="usersAccessActions">{user.status === "active" ? <button disabled={busy} onClick={() => void mutate("user.suspend", { userId: user.userId }, `Suspender a ${user.email}? Sus sesiones quedarán revocadas y sus datos se conservarán.`)}>Suspender</button> : <button disabled={busy} onClick={() => void mutate("user.reactivate", { userId: user.userId })}>Reactivar</button>}<button className="danger" disabled={busy || user.status === "revoked"} onClick={() => void mutate("user.revoke", { userId: user.userId }, `Revocar el acceso de ${user.email}? Sus datos personales se conservarán.`)}>Revocar</button></div></article>)}</div>
  </section>;
}
