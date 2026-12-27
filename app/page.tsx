"use client";

import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ActionFn, AppData, Area, Project, Task } from "@/lib/app-types";
import { emptyData } from "@/lib/app-types";
import { createAuthenticator, fetchAppState, fetchPrivacyStatus, getAssertion, privacyCommand, type PrivacySettings, type PrivacyStatus, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from "@/lib/privacy/client";
import { withoutFinancialAccess } from "@/lib/privacy/projection";
import { financeSpaceScopeLabel } from "@/lib/finance-space-scope";
import { latestChildCompletionDate, taskDateIssuesForTask } from "@/lib/task-date-rules";
import { deriveTaskFinancialSummary } from "@/lib/task-financial-planning";
import { defaultTaskOrganizationConfig, normalizeTaskOrganizationConfig, organizeTaskTree, organizationChildrenMap, type OrganizationField, type OrganizationLayer, type OrganizationMode, type OrganizationProfile, type TaskOrganizationConfig } from "@/lib/task-organization";
import { calculateAfterIncomeAvailabilityMinor } from "@/lib/finance-projection";
import { Icon, type IconName } from "@/components/icons";
import { AuthorizationShortcut } from "@/components/authorization-shortcut";
import { NotificationsCenterButton, type NotificationButtonRenderer, type NotificationTarget } from "@/components/notifications-center";
import { ShoppingModule } from "@/components/shopping-module";
import { UsersAccessPanel } from "@/components/users-access-panel";
import { ApprovalsCenter } from "@/components/approvals-center";
import {
  ActivityModule, CalendarModule, FinanceModule, Modal, ProjectsModule, SettingsModule,
  dateLabel, eventOccursOn, legacyMoney, localToday, money,
} from "@/components/v2-modules";

type View = "summary" | "tasks" | "calendar" | "shopping" | "finance" | "activity" | "settings";
const priorities = ["P+++", "P++", "P+", "P", "NP++", "NP+", "NP"];
const viewInfo: Record<View, [string, string]> = {
  summary: ["Resumen", "Vista estratégica de tu vida, tu tiempo y tu dinero"],
  tasks: ["Tareas", "Acciones, subtareas y prioridades"],
  calendar: ["Planificación", "Calendario, eventos y cronograma"],
  shopping: ["Compras", "Listas, precios y compras en curso"],
  finance: ["Finanzas", "Cuentas, presupuesto, obligaciones y metas"],
  activity: ["Bitácora", "Historial de decisiones y cambios"],
  settings: ["Configuración", "Preferencias, privacidad y respaldo"],
};
const nav: Array<[View, IconName, string]> = [
  ["summary", "home", "Resumen"], ["tasks", "tasks", "Tareas"], ["calendar", "calendar", "Planificación"],
  ["shopping", "shopping", "Compras"], ["finance", "wallet", "Finanzas"], ["activity", "activity", "Bitácora"], ["settings", "settings", "Configuración"],
];

function organizedChildren(tasks: Task[], taskOrganization: AppData["taskOrganization"], financeLocked: boolean) {
  const config = normalizeTaskOrganizationConfig(taskOrganization);
  const mode = config.activeMode;
  const profile = config.profiles[mode].find((item) => item.id === config.activeProfileId[mode]) || config.profiles[mode][0];
  const tree = organizeTaskTree({ tasks, profile, mode, today: localToday(), financialAvailable: !financeLocked });
  return { config, mode, profile, tree, children: organizationChildrenMap(tree) };
}
function Pill({ children, tone = "blue" }: { children: ReactNode; tone?: string }) { return <span className={`pill ${tone}`}>{children}</span>; }
function Metric({ label, value, help, tone }: { label: string; value: ReactNode; help: string; tone?: string }) { return <div className={`metric ${tone || ""}`}><span>{label}</span><b>{value}</b><small>{help}</small></div>; }
function Chevron({ open }: { open: boolean }) { return <svg viewBox="0 0 20 20" className={`chevron ${open ? "open" : ""}`} aria-hidden="true"><path d="M7.4 4.8 12.6 10l-5.2 5.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>; }

function PrivacyGate({ level, busy, message, credentialCount, recoveryCodesRemaining, unlock, recover }: { level: "app" | "finance"; busy: boolean; message: string; credentialCount: number; recoveryCodesRemaining: number; unlock: () => void; recover: (code: string, nickname: string) => Promise<void> }) {
  const app = level === "app";
  const [recoveryCode, setRecoveryCode] = useState("");
  const [nickname, setNickname] = useState("Dispositivo recuperado");
  return <div className="privacyGate"><section className="privacyGateCard"><div className="privacyGateMark"><Icon name="info" size={25} /></div><em>{app ? "PRIVACIDAD DE LA APLICACIÓN" : "PRIVACIDAD FINANCIERA"}</em><h1>{app ? "Desbloquea Vida en Orden" : "Finanzas está bloqueada"}</h1><p>{app ? "Verifica tu identidad para volver a mostrar la información privada." : "La aplicación sigue disponible. Verifica tu identidad para consultar cuentas, saldos, movimientos y presupuestos."}</p>{credentialCount > 0 ? <button className="primary privacyUnlockButton" disabled={busy} onClick={unlock}><Icon name="info" size={16} />{busy ? "Verificando…" : "Verificar con passkey o llave de seguridad"}</button> : <div className="privacyLockedHint">No hay una passkey disponible en este dispositivo. Registra una nueva con un código de recuperación de un solo uso.</div>}<details className="privacyRecoveryDetails"><summary>Recuperar acceso con un código</summary><p>{recoveryCodesRemaining} códigos de recuperación disponibles. Usar uno registra una nueva passkey y cierra las sesiones abiertas.</p><input aria-label="Código de recuperación" value={recoveryCode} onChange={event => setRecoveryCode(event.target.value)} placeholder="Pega un código de recuperación" autoComplete="off" /><input aria-label="Nombre de la nueva passkey" maxLength={48} value={nickname} onChange={event => setNickname(event.target.value)} placeholder="Nombre del nuevo autenticador" /><button disabled={busy || recoveryCodesRemaining < 1 || !recoveryCode.trim() || !nickname.trim()} onClick={() => { void recover(recoveryCode.trim(), nickname.trim()); setRecoveryCode(""); }}>{busy ? "Recuperando…" : "Registrar nueva passkey"}</button></details>{message && <div className="privacyMessage" role="alert">{message}</div>}<small>Usa la biometría del dispositivo cuando esté disponible. En otros equipos, el navegador puede ofrecer PIN, patrón o una llave de seguridad.</small></section></div>;
}

function PrivacySettingsPanel({ status, busy, message, recoveryCodes, save, lock, addAuthenticator, revokeAuthenticator, generateRecoveryCodes, clearRecoveryCodes }: { status: PrivacyStatus; busy: boolean; message: string; recoveryCodes: string[]; save: (settings: Partial<PrivacySettings>) => Promise<void>; lock: (level: "app" | "finance") => Promise<void>; addAuthenticator: (nickname: string) => Promise<void>; revokeAuthenticator: (credentialId: string) => Promise<void>; generateRecoveryCodes: () => Promise<void>; clearRecoveryCodes: () => void }) {
  const [nickname, setNickname] = useState("");
  if (!status.schemaReady) return <section className="panel privacySettingsPanel"><div className="panelHead"><div><h2>Privacidad y bloqueo</h2><p className="soft">Dos niveles independientes, comprobados por el servidor.</p></div><span className="privacyStatePill"><i />Políticas desactivadas</span></div><div className="privacyNotice"><Icon name="info" size={16} /><span>La protección está preparada en el código, pero su esquema aún no está instalado. Los bloqueos permanecen desactivados y la configuración no está disponible hasta completar la migración aprobada.</span></div></section>;
  const canEnable = status.credentialCount >= 2 && status.recoveryCodesRemaining > 0;
  const requiredAfterRevoke = status.settings.appLockEnabled || status.settings.financeLockEnabled ? 2 : 1;
  const timeoutOptions = [1, 2, 5, 10, 15, 30, 60];
  return <section className="panel privacySettingsPanel">
    <div className="panelHead"><div><h2>Privacidad y bloqueo</h2><p className="soft">Dos niveles independientes, comprobados por el servidor.</p></div><span className="privacyStatePill"><i />{status.appUnlocked ? "App desbloqueada" : "App bloqueada"} · {status.financeUnlocked ? "Finanzas abiertas" : "Finanzas protegida"}</span></div>
    <div className="privacySettingsGrid">
      <article className="privacySettingCard"><div><b>Bloqueo general</b><small>Protege todos los módulos al reabrir la aplicación.</small></div><label className="privacySwitch"><input type="checkbox" checked={status.settings.appLockEnabled} disabled={busy || (!status.settings.appLockEnabled && !canEnable)} onChange={event => void save({ appLockEnabled: event.target.checked })} /><span>{status.settings.appLockEnabled ? "Activado" : "Desactivado"}</span></label><label>Bloquear por inactividad<select value={status.settings.appIdleMinutes} disabled={busy} onChange={event => void save({ appIdleMinutes: Number(event.target.value) })}>{timeoutOptions.map(value => <option key={value} value={value}>{value} min</option>)}</select></label><label className="privacyCheck"><input type="checkbox" checked={status.settings.appLockOnBackground} disabled={busy || (!status.settings.appLockOnBackground && !canEnable)} onChange={event => void save({ appLockOnBackground: event.target.checked })} /> Bloquear al pasar a segundo plano</label></article>
      <article className="privacySettingCard"><div><b>Bloqueo de Finanzas</b><small>Una verificación aparte para resumen, presupuestos, obligaciones, gastos y precios.</small></div><label className="privacySwitch"><input type="checkbox" checked={status.settings.financeLockEnabled} disabled={busy || (!status.settings.financeLockEnabled && !canEnable)} onChange={event => void save({ financeLockEnabled: event.target.checked })} /><span>{status.settings.financeLockEnabled ? "Activado" : "Desactivado"}</span></label><label>Bloquear por inactividad<select value={status.settings.financeIdleMinutes} disabled={busy} onChange={event => void save({ financeIdleMinutes: Number(event.target.value) })}>{timeoutOptions.map(value => <option key={value} value={value}>{value} min</option>)}</select></label><label className="privacyCheck"><input type="checkbox" checked={status.settings.financeLockOnBackground} disabled={busy || (!status.settings.financeLockOnBackground && !canEnable)} onChange={event => void save({ financeLockOnBackground: event.target.checked })} /> Bloquear al pasar a segundo plano</label></article>
    </div>
    {!canEnable && <div className="privacyNotice"><Icon name="info" size={16} /><span>Antes de activar políticas o bloquear manualmente, registra dos credenciales WebAuthn y genera códigos de recuperación de un solo uso. Guárdalos fuera de esta aplicación; el sitio no puede confirmar que las credenciales estén en dispositivos o medios físicos independientes.</span></div>}
    <div className="privacySettingsActions"><button disabled={busy || !canEnable} onClick={() => void lock("app")}>Bloquear la aplicación ahora</button><button disabled={busy || !canEnable} onClick={() => void lock("finance")}>Bloquear Finanzas ahora</button></div>
    <div className="privacyAuthenticatorSection"><div><h3>Passkeys de privacidad</h3><p className="soft">Estas passkeys son independientes de la autenticación de Sites y de las autorizaciones MCP. Úsalas solo para desbloquear esta aplicación.</p></div><div className="privacyAuthenticatorAdd"><input aria-label="Nombre del nuevo autenticador" maxLength={48} value={nickname} onChange={event => setNickname(event.target.value)} placeholder="Ej.: móvil personal" /><button disabled={busy || !nickname.trim() || !status.appUnlocked || !status.financeUnlocked} onClick={async () => { await addAuthenticator(nickname.trim()); setNickname(""); }}>{status.credentialCount ? "Agregar passkey o llave" : "Registrar primera passkey"}</button></div><div className="privacyAuthenticatorList">{status.authenticators.map(item => <div className="privacyAuthenticatorRow" key={item.credentialId}><span><b>{item.nickname}</b><small>Agregada {new Date(item.createdAt).toLocaleDateString("es-DO")}{item.lastUsedAt ? ` · usada ${new Date(item.lastUsedAt).toLocaleDateString("es-DO")}` : ""}</small></span><button disabled={busy || status.credentialCount <= requiredAfterRevoke || !status.appUnlocked || !status.financeUnlocked} onClick={() => void revokeAuthenticator(item.credentialId)}>Revocar</button></div>)}{!status.credentialCount && <div className="empty compactEmpty">Registra una passkey propia para administrar los bloqueos de privacidad.</div>}</div><div className="privacyRecoveryManager"><div><b>Códigos de recuperación de un solo uso</b><small>{status.recoveryCodesRemaining} disponibles. La app guarda solo hashes y nunca vuelve a mostrar códigos emitidos.</small></div><button disabled={busy || !status.credentialCount} onClick={() => void generateRecoveryCodes()}>{status.recoveryCodesRemaining ? "Reemplazar códigos" : "Generar 10 códigos"}</button></div>{recoveryCodes.length > 0 && <div className="privacyRecoveryCodes"><p>Guárdalos ahora en un lugar privado. Estos códigos se muestran una sola vez y sustituyen el conjunto anterior.</p><textarea readOnly value={recoveryCodes.join("\n")} aria-label="Códigos de recuperación generados" /><div><button onClick={() => void navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>Copiar códigos</button><button onClick={clearRecoveryCodes}>Ya los guardé</button></div></div>}</div>
    <p className="privacyLimitNote">WebAuthn requiere un origen seguro y un autenticador disponible. La biometría depende del dispositivo; equipos sin lector pueden usar el PIN del sistema o una llave FIDO compatible. El bloqueo por inactividad se valida en cada solicitud; el bloqueo al pasar a segundo plano también depende de que el navegador entregue el evento.</p>
    {message && <div className="privacyMessage" role="status">{message}</div>}
  </section>;
}

export default function Home() {
  const [data, setData] = useState<AppData>(emptyData);
  const [view, setView] = useState<View>("summary");
  const [tasksSubview, setTasksSubview] = useState<"tasks" | "projects">("tasks");
  const [routeRestored, setRouteRestored] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"privacy" | "users" | "finance" | "approvals">("privacy");
  const [loading, setLoading] = useState(true);
  const [privacy, setPrivacy] = useState<PrivacyStatus | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [detailId, setDetailId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [editor, setEditor] = useState<{ task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string } | null>(null);
  const [completionPrompt, setCompletionPrompt] = useState<{ task: Task; parent: Task; returnTo?: string } | null>(null);
  const [completion, setCompletion] = useState<{ task: Task; returnTo?: string; keepParentPending?: boolean; createSubtaskFor?: string } | null>(null);
  const [notificationTarget, setNotificationTarget] = useState<NotificationTarget | null>(null);
  useEffect(() => { let active = true; const timer = window.setTimeout(() => { if (!active) return; try { const saved = sessionStorage.getItem("veo:route-view:v1"); if (["summary","tasks","calendar","shopping","finance","activity","settings"].includes(saved || "")) setView(saved as View); if (sessionStorage.getItem("veo:route-task-subview:v1") === "projects") setTasksSubview("projects"); } catch { /* Route restoration is best effort. */ } finally { setRouteRestored(true); } }, 0); return () => { active = false; window.clearTimeout(timer); }; }, []);
  useEffect(() => { if (!routeRestored) return; try { sessionStorage.setItem("veo:route-view:v1", view); sessionStorage.setItem("veo:route-task-subview:v1", tasksSubview); } catch { /* The server remains authoritative for access. */ } }, [view, tasksSubview, routeRestored]);
  useEffect(() => {
    let active = true;
    (async () => {
      const status = await fetchPrivacyStatus();
      if (!active) return;
      setPrivacy(status);
      if (status.appUnlocked) setData(await fetchAppState());
      else setData(emptyData);
    })().catch((e) => { if (active) { const detail = e instanceof Error ? e.message : "No se pudo verificar el acceso."; setError(detail); setAccessDenied(/no tienes acceso|cuenta autorizada/i.test(detail)); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const refreshPrivacy = useCallback(async () => {
    const status = await fetchPrivacyStatus();
    setPrivacy(status);
    if (status.appUnlocked) {
      setData(await fetchAppState());
      if (!status.financeUnlocked) {
        setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]);
      }
    } else {
      setData(emptyData); setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]);
    }
    return status;
  }, []);
  const onPrivacyExpired = useCallback(() => { void refreshPrivacy().catch(() => undefined); }, [refreshPrivacy]);
  const authenticateFor = async (purpose: "unlock_app" | "unlock_finance" | "settings") => {
    if (!privacy) throw new Error("No se ha iniciado la sesión de privacidad.");
    const challenge = await privacyCommand<{ publicKey: PublicKeyCredentialRequestOptionsJSON; challenge: string; purpose: string }>(privacy.csrfToken, { action: "challenge", purpose });
    const proof = await getAssertion(challenge.publicKey);
    return { challenge: challenge.challenge, proof };
  };
  const unlock = async (level: "app" | "finance") => {
    if (!privacy) return;
    setPrivacyBusy(true); setPrivacyMessage("");
    try {
      const auth = await authenticateFor(level === "app" ? "unlock_app" : "unlock_finance");
      await privacyCommand(privacy.csrfToken, { action: "unlock", level, ...auth });
      await refreshPrivacy();
      setError("");
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo desbloquear."); }
    finally { setPrivacyBusy(false); }
  };
  const lock = useCallback(async (level: "app" | "finance", keepalive = false) => {
    if (!privacy) return;
    if (level === "app") { setData(emptyData); setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]); setPrivacy({ ...privacy, appUnlocked: false, financeUnlocked: false, appLocked: true, financeLocked: true }); }
    else { setData(previous => withoutFinancialAccess(previous)); setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]); setPrivacy({ ...privacy, financeUnlocked: false, financeLocked: true }); }
    setPrivacyMessage("");
    try { await privacyCommand(privacy.csrfToken, { action: "lock", level }, { keepalive }); }
    catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo registrar el bloqueo en el servidor."); }
  }, [privacy]);
  const lockRef = useRef(lock);
  useEffect(() => { lockRef.current = lock; }, [lock]);
  const savePrivacySettings = async (settings: Partial<PrivacySettings>) => {
    if (!privacy) return;
    setPrivacyBusy(true); setPrivacyMessage("");
    try {
      const auth = await authenticateFor("settings");
      await privacyCommand(privacy.csrfToken, { action: "save_settings", ...auth, settings });
      const next = await fetchPrivacyStatus(); setPrivacy(next);
      if (next.appUnlocked) setData(await fetchAppState()); else setData(emptyData);
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo guardar la configuración."); }
    finally { setPrivacyBusy(false); }
  };
  const addAuthenticator = async (nickname: string) => {
    if (!privacy) return;
    setPrivacyBusy(true); setPrivacyMessage("");
    try {
      const options = await privacyCommand<{ identity: PublicKeyCredentialRequestOptionsJSON | null; registration: PublicKeyCredentialCreationOptionsJSON; identityChallenge: string | null; registrationChallenge: string; bootstrap: boolean }>(privacy.csrfToken, { action: "authenticator_registration_options", nickname });
      const identityProof = options.identity ? await getAssertion(options.identity) : undefined;
      const registration = await createAuthenticator(options.registration);
      await privacyCommand(privacy.csrfToken, { action: "authenticator_add", ...(identityProof && options.identityChallenge ? { identityChallenge: options.identityChallenge, identityProof } : {}), registrationChallenge: options.registrationChallenge, registration, nickname });
      await refreshPrivacy(); setPrivacyMessage("Autenticador agregado.");
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo agregar el autenticador."); }
    finally { setPrivacyBusy(false); }
  };
  const revokeAuthenticator = async (credentialId: string) => {
    if (!privacy) return;
    setPrivacyBusy(true); setPrivacyMessage("");
    try {
      const auth = await authenticateFor("settings");
      await privacyCommand(privacy.csrfToken, { action: "authenticator_revoke", ...auth, credentialId });
      await refreshPrivacy(); setPrivacyMessage("Autenticador revocado. Las sesiones existentes se cerraron.");
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo revocar el autenticador."); }
    finally { setPrivacyBusy(false); }
  };
  const generateRecoveryCodes = async () => {
    if (!privacy) return;
    if (privacy.recoveryCodesRemaining && !window.confirm("Los códigos de recuperación actuales dejarán de funcionar. ¿Generar un nuevo conjunto?")) return;
    setPrivacyBusy(true); setPrivacyMessage(""); setRecoveryCodes([]);
    try {
      const auth = await authenticateFor("settings");
      const result = await privacyCommand<{ recoveryCodes: string[] }>(privacy.csrfToken, { action: "recovery_codes_generate", ...auth });
      setRecoveryCodes(result.recoveryCodes);
      await refreshPrivacy();
      setPrivacyMessage("Guarda estos códigos fuera de Vida en Orden. Solo se muestran en esta sesión.");
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudieron generar los códigos."); }
    finally { setPrivacyBusy(false); }
  };
  const recoverAuthenticator = async (recoveryCode: string, nickname: string) => {
    if (!privacy) return;
    setPrivacyBusy(true); setPrivacyMessage("");
    try {
      const options = await privacyCommand<{ registration: PublicKeyCredentialCreationOptionsJSON; registrationChallenge: string }>(privacy.csrfToken, { action: "recovery_registration_options", recoveryCode });
      const registration = await createAuthenticator(options.registration);
      await privacyCommand(privacy.csrfToken, { action: "authenticator_add_recovery", registrationChallenge: options.registrationChallenge, recoveryCode, registration, nickname });
      setRecoveryCodes([]);
      await refreshPrivacy();
      setPrivacyMessage("Autenticador recuperado. La aplicación quedó bloqueada; verifica la nueva passkey para continuar.");
    } catch (caught) { setPrivacyMessage(caught instanceof Error ? caught.message : "No se pudo recuperar el acceso."); }
    finally { setPrivacyBusy(false); }
  };
  useEffect(() => {
    if (!privacy) return;
    let lastActivity = Date.now();
    const onActivity = () => { lastActivity = Date.now(); };
    const obscureWhileRevalidating = () => {
      document.documentElement.classList.add("privacy-resuming");
    };
    let resumeCheckRunning = false;
    let savedScrollY = window.scrollY;
    const revalidateAfterResume = () => {
      if (resumeCheckRunning) return;
      resumeCheckRunning = true;
      savedScrollY = window.scrollY;
      obscureWhileRevalidating();
      void refreshPrivacy().catch(error => {
        setData(emptyData); setPrivacy(null); setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]);
        setError(error instanceof Error ? error.message : "No se pudo restaurar la privacidad.");
      }).finally(() => {
        document.documentElement.classList.remove("privacy-resuming");
        resumeCheckRunning = false;
        requestAnimationFrame(() => window.scrollTo(0, savedScrollY));
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        obscureWhileRevalidating();
        if (privacy.appUnlocked && privacy.settings.appLockOnBackground) void lockRef.current("app", true);
        else if (privacy.appUnlocked && privacy.settings.financeLockOnBackground) void lockRef.current("finance", true);
      } else revalidateAfterResume();
    };
    const onPageShow = () => { if (document.visibilityState === "visible") revalidateAfterResume(); };
    const onPageHide = () => { obscureWhileRevalidating(); if (privacy.appUnlocked && privacy.settings.appLockOnBackground) void lockRef.current("app", true); else if (privacy.appUnlocked && privacy.settings.financeLockOnBackground) void lockRef.current("finance", true); };
    const timer = window.setInterval(() => {
      const idle = Date.now() - lastActivity;
      if (privacy.appUnlocked && privacy.settings.appLockEnabled && idle >= privacy.settings.appIdleMinutes * 60_000) void lockRef.current("app");
      else if (privacy.appUnlocked && privacy.settings.financeLockEnabled && privacy.financeUnlocked && idle >= privacy.settings.financeIdleMinutes * 60_000) void lockRef.current("finance");
    }, 1000);
    for (const event of ["pointerdown", "keydown", "touchstart"] as const) window.addEventListener(event, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("pagehide", onPageHide);
    return () => { window.clearInterval(timer); for (const event of ["pointerdown", "keydown", "touchstart"] as const) window.removeEventListener(event, onActivity); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pageshow", onPageShow); window.removeEventListener("pagehide", onPageHide); };
  }, [privacy, refreshPrivacy]);
  const act: ActionFn = async (action, payload = {}, options = {}) => {
    setError("");
    if (!privacy) throw new Error("No se ha iniciado la sesión de privacidad.");
    const response = await fetch("/api/action", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json", "x-veo-csrf": privacy.csrfToken }, body: JSON.stringify({ action, ...payload }) });
    const result = await response.json() as AppData & { error?: string; message?: string; actionResult?: { id?: string; warning?: string } };
    if (!response.ok) {
      if (result.error === "app_locked") { setData(emptyData); setPrivacy({ ...privacy, appUnlocked: false, financeUnlocked: false, appLocked: true, financeLocked: true }); }
      if (result.error === "finance_locked" && privacy.financeUnlocked) { setData(previous => withoutFinancialAccess(previous)); setDetailId(null); setTrail([]); setEditor(null); setCompletion(null); setCompletionPrompt(null); setRecoveryCodes([]); setPrivacy({ ...privacy, financeUnlocked: false, financeLocked: true }); }
      const text = result.message || result.error || "No se pudo guardar"; if (options.errorDisplay !== "inline") setError(text); throw new Error(text);
    }
    setData(result); window.dispatchEvent(new Event("veo:notification-reconcile")); setMessage(result.actionResult?.warning || "Cambios guardados"); window.setTimeout(() => setMessage(""), result.actionResult?.warning ? 5000 : 1800);
    return result.actionResult ?? null;
  };
  const tasks = data.tasks.filter((t) => !t.archived);
  const task = (id: string | null) => tasks.find((x) => x.id === id);
  const today = localToday();
  const counts = { total: tasks.length, done: tasks.filter((x) => x.done).length, open: tasks.filter((x) => !x.done).length, late: tasks.filter((x) => !x.done && x.dueDate && x.dueDate < today).length };
  const planned = tasks.reduce((s, x) => s + (x.estimate || 0), 0);
  const confirmedSpendMinor = Object.values(data.finance.taskSpend).reduce((s, x) => s + x, 0);
  const availableAfterIncome = calculateAfterIncomeAvailabilityMinor(data.finance.summary.uncommittedMinor, data.finance.obligations, data.finance.occurrences, today.slice(0, 7));

  const taskAncestors = (value: Task) => {
    const ancestors: string[] = [];
    const seen = new Set<string>([value.id]);
    let parentId = value.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      ancestors.unshift(parentId);
      parentId = tasks.find((item) => item.id === parentId)?.parentId || null;
    }
    return ancestors;
  };
  const openTask = (value: Task) => { setTrail(taskAncestors(value)); setDetailId(value.id); };
  const openChild = (value: Task) => { if (detailId) setTrail((x) => [...x, detailId]); setDetailId(value.id); };
  const goBack = () => setTrail((existing) => { const next = [...existing]; const previous = next.pop(); setDetailId(previous || null); return next; });
  const beginCompletion = (value: Task, returnTo?: string) => {
    if (value.done) { act("setDone", { id: value.id, done: false }).catch(() => undefined); return; }
    const parent = value.parentId ? task(value.parentId) : undefined;
    const siblings = parent ? tasks.filter((item) => item.parentId === parent.id) : [];
    const isLastPendingSubtask = !!parent && !parent.done && siblings.length > 0 && siblings.filter((item) => item.id !== value.id).every((item) => item.done);
    setDetailId(null);
    if (isLastPendingSubtask && parent) setCompletionPrompt({ task: value, parent, returnTo });
    else setCompletion({ task: value, returnTo });
  };
  const changeView = (next: View) => { setView(next); if (next === "tasks") setTasksSubview("tasks"); setDetailId(null); setEditor(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openNotificationTarget = async (target: NotificationTarget) => {
    const status = await refreshPrivacy();
    if (!status.appUnlocked || target.financeProtected && !status.financeUnlocked) return;
    setNotificationTarget(target); setDetailId(null); setTrail([]); setEditor(null);
    if (target.module === "tasks") { setView("tasks"); setTasksSubview("tasks"); setDetailId(target.entityId); }
    else if (target.module === "agenda") setView("calendar");
    else if (target.module === "shopping") setView("shopping");
    else if (target.module === "obligations" || target.module === "budgets") setView("finance");
    else setView("summary");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const renderReminder: NotificationButtonRenderer = (module, record, context) => <NotificationsCenterButton key={`${privacy?.financeUnlocked ? "finance-open" : "finance-locked"}:${module}:${record?.entityType || ""}:${record?.entityId || ""}:${record?.conceptId || ""}:${record?.occurrenceKey || record?.periodKey || ""}`} data={data} module={module} record={record} moduleContext={context === "module"} financeUnlocked={privacy?.financeUnlocked ?? false} onOpen={openNotificationTarget} onPrivacyExpired={onPrivacyExpired} />;

  if (loading) return <div className="loading"><div className="loaderMark">V</div><span>Comprobando privacidad…</span></div>;
  if (!privacy && accessDenied) return <div className="privacyGate"><section className="privacyGateCard"><div className="privacyGateMark"><Icon name="info" size={25} /></div><em>VIDA EN ORDEN</em><h1>Acceso por invitación</h1><p>Para entrar, el propietario debe autorizar tu cuenta como espectador del Site y enviarte una invitación de Vida en Orden.</p><a className="primary joinButton" href="/join">Ya tengo un enlace de invitación</a><small>La aplicación valida tu identidad desde ChatGPT Sites. No se muestran datos hasta confirmar que tienes un espacio autorizado.</small></section></div>;
  if (!privacy) return <div className="privacyGate"><section className="privacyGateCard"><div className="privacyGateMark"><Icon name="info" size={25} /></div><em>VIDA EN ORDEN</em><h1>No fue posible comprobar la privacidad</h1><p>{error || "La información permanece protegida hasta poder validar la sesión."}</p><button className="primary" onClick={() => { setAccessDenied(false); setLoading(true); void refreshPrivacy().catch(caught => setError(caught instanceof Error ? caught.message : "Error de privacidad")).finally(() => setLoading(false)); }}>Volver a intentar</button></section></div>;
  if (!privacy.appUnlocked) return <PrivacyGate level="app" busy={privacyBusy} message={privacyMessage} credentialCount={privacy.credentialCount} recoveryCodesRemaining={privacy.recoveryCodesRemaining} unlock={() => unlock("app")} recover={recoverAuthenticator} />;
  return <div className="app">
    <aside className="sidebar">
      <button className="brand" onClick={() => changeView("summary")}><b>V</b><span>Vida en Orden<small>ORGANIZACIÓN INTEGRAL</small></span></button>
      <nav>{nav.map(([id, icon, label]) => <button key={id} className={view === id ? "active" : ""} onClick={() => changeView(id)}><i><Icon name={icon} /></i>{label}</button>)}</nav>
      <div className="sideSummary"><span>Disponible sin comprometer</span>{privacy.financeUnlocked ? <><b className={data.finance.summary.uncommittedMinor < 0 ? "negative" : ""}>{money(data.finance.summary.uncommittedMinor)}</b><small>Espacio: {financeSpaceScopeLabel(data.finance)}</small><small className="sideSummaryAfterIncome">Después de ingresos <b>{money(availableAfterIncome)}</b></small><small>Saldo menos presupuesto, reservas y colchón</small></> : <b className="privacyValueLocked">Bloqueado</b>}</div>
    </aside>
    <main>
      <header><div><em>PANEL DE ORGANIZACIÓN PERSONAL</em><h1>{view === "tasks" && tasksSubview === "projects" ? "Áreas y proyectos" : viewInfo[view][0]}</h1><p>{view === "tasks" && tasksSubview === "projects" ? "Organiza tus tareas por ámbitos y proyectos" : viewInfo[view][1]}</p></div><div className="headerRight"><NotificationsCenterButton key={privacy.financeUnlocked ? "finance-open" : "finance-locked"} data={data} financeUnlocked={privacy.financeUnlocked} poll onOpen={openNotificationTarget} onPrivacyExpired={onPrivacyExpired} /><span>{new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" })}</span><button className="privacyQuickAction" disabled={!privacy.credentialCount || privacyBusy || privacy.financeUnlocked && (privacy.credentialCount < 2 || privacy.recoveryCodesRemaining < 1)} onClick={() => privacy.financeUnlocked ? lock("finance") : unlock("finance")}>{privacy.financeUnlocked ? "Bloquear Finanzas" : "Desbloquear Finanzas"}</button><button className="privacyQuickAction appLockAction" disabled={!privacy.credentialCount || privacyBusy || privacy.credentialCount < 2 || privacy.recoveryCodesRemaining < 1} onClick={() => void lock("app")}>Bloquear app</button><button className="iconButton" title="Configuración" aria-label="Configuración" onClick={() => changeView("settings")}><Icon name="settings" /></button></div></header>
      <div className="content">
        {error && <div className="errorBanner"><span>{error}</span><button onClick={() => setError("")}>×</button></div>}
        {privacyMessage && <div className="privacyMessage" role="status">{privacyMessage}</div>}
        {view === "summary" && <Summary data={data} tasks={tasks} counts={counts} planned={planned} spentMinor={confirmedSpendMinor} financeLocked={!privacy.financeUnlocked} openTask={openTask} go={changeView} renderReminder={renderReminder} />}
        {view === "tasks" && (tasksSubview === "tasks" ? <TasksView data={data} tasks={tasks} query={query} setQuery={setQuery} expanded={expanded} setExpanded={setExpanded} openTask={openTask} beginCompletion={beginCompletion} setEditor={setEditor} act={act} renderReminder={renderReminder} onOpenProjects={() => { setTasksSubview("projects"); window.scrollTo({ top: 0, behavior: "smooth" }); }} /> : <><div className="subviewBackRow"><button className="subviewBack" onClick={() => setTasksSubview("tasks")}><Icon name="tasks" size={15} />Volver a Tareas</button></div><ProjectsModule data={data} act={act} openTask={openTask} /></>)}
        {view === "calendar" && <CalendarModule data={data} act={act} openTask={openTask} newTask={(date) => setEditor({ scheduledDate: date })} renderReminder={renderReminder} notificationTarget={notificationTarget} />}
        {view === "shopping" && <ShoppingModule data={data} act={act} renderReminder={renderReminder} notificationTarget={notificationTarget} />}
        {view === "finance" && (privacy.financeUnlocked ? <FinanceModule data={data} act={act} openTask={openTask} renderReminder={renderReminder} notificationTarget={notificationTarget} /> : <PrivacyGate level="finance" busy={privacyBusy} message={privacyMessage} credentialCount={privacy.credentialCount} recoveryCodesRemaining={privacy.recoveryCodesRemaining} unlock={() => unlock("finance")} recover={recoverAuthenticator} />)}
        {view === "activity" && <ActivityModule data={data} />}
        {view === "settings" && <><div className="subnav settingsMainTabs" role="tablist" aria-label="Secciones de Configuración">{(["privacy", "users", "finance", "approvals"] as const).map((key) => <button type="button" role="tab" aria-selected={settingsTab === key} className={settingsTab === key ? "active" : ""} key={key} onClick={() => setSettingsTab(key)}>{({ privacy: "Privacidad", users: "Usuarios y accesos", finance: "Finanzas y bancos", approvals: "Aprobaciones y propuestas" } as const)[key]}</button>)}</div>{settingsTab === "privacy" && <PrivacySettingsPanel status={privacy} busy={privacyBusy} message={privacyMessage} recoveryCodes={recoveryCodes} save={savePrivacySettings} lock={lock} addAuthenticator={addAuthenticator} revokeAuthenticator={revokeAuthenticator} generateRecoveryCodes={generateRecoveryCodes} clearRecoveryCodes={() => setRecoveryCodes([])} />}{settingsTab === "users" && <UsersAccessPanel csrfToken={privacy.csrfToken} />}{settingsTab === "finance" && <SettingsModule key={privacy.financeUnlocked ? "finance-open" : "finance-locked"} data={data} act={act} />}{settingsTab === "approvals" && (privacy.financeUnlocked ? <ApprovalsCenter /> : <section className="panel"><h2>Aprobaciones y propuestas</h2><p className="privacyLockedHint">Desbloquea Finanzas para consultar propuestas, revisiones e impactos. El centro no muestra ese historial mientras la protección esté activa.</p><button className="primary" onClick={() => void unlock("finance")}>Desbloquear Finanzas</button></section>)}</>}
      </div>
    </main>
    {message && <div className="toast">✓ {message}</div>}
    {detailId && task(detailId) && <TaskDetail value={task(detailId)!} data={data} act={act} trail={trail} goBack={goBack} openChild={openChild} close={() => { setDetailId(null); setTrail([]); }} edit={() => { setEditor({ task: task(detailId)!, returnTo: detailId }); setDetailId(null); }} addChild={() => { setEditor({ parentId: detailId, returnTo: detailId }); setDetailId(null); }} complete={() => beginCompletion(task(detailId)!, detailId)} duplicate={async () => { await act("duplicateTask", { id: detailId }); }} remove={async () => { const current = task(detailId)!; if (!window.confirm(`¿Eliminar “${current.title}” y todas sus subtareas? Las tareas con movimientos o presupuestos vinculados deben archivarse para conservar esas relaciones.`)) return; await act("deleteTask", { id: current.id }); setDetailId(null); }} addNote={async (text) => { await act("addNote", { taskId: detailId, text }); }} deleteNote={async (id) => { await act("deleteNote", { id }); }} goFinance={() => { setDetailId(null); changeView("finance"); }} renderReminder={renderReminder} />}
    {editor && <TaskEditor value={editor} data={data} close={() => { const back = editor.returnTo; setEditor(null); if (back) setDetailId(back); }} save={async (payload) => { const back = editor.returnTo; if (editor.task) await act("updateTask", { id: editor.task.id, ...payload }); else await act("createTask", payload); setEditor(null); if (back) setDetailId(back); }} />}
    {completionPrompt && <Modal title="Última subtarea pendiente" onClose={() => { const back = completionPrompt.returnTo; setCompletionPrompt(null); if (back) setDetailId(back); }}><div className="form"><div className="infoBox"><b>{completionPrompt.parent.title}</b><span>Esta es la última subtarea pendiente. ¿Cómo quieres continuar con la tarea madre?</span></div><div className="lastSubtaskChoices"><button className="primary" onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo }); setCompletionPrompt(null); }}>Marcar la tarea madre como hecha</button><button onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo, keepParentPending: true, createSubtaskFor: completionPrompt.parent.id }); setCompletionPrompt(null); }}>Crear otra subtarea</button><button onClick={() => { setCompletion({ task: completionPrompt.task, returnTo: completionPrompt.returnTo, keepParentPending: true }); setCompletionPrompt(null); }}>Dejar la tarea madre pendiente</button></div></div></Modal>}
    {completion && <CompleteTask value={completion.task} data={data} close={() => { const back = completion.returnTo; setCompletion(null); if (back) setDetailId(back); }} save={async (date) => { const current = completion; await act("setDone", { id: current.task.id, done: true, completedAt: date, keepParentPending: current.keepParentPending ?? false }); setCompletion(null); if (current.createSubtaskFor) { const parent = task(current.createSubtaskFor); if (parent) { openTask(parent); setEditor({ parentId: parent.id, returnTo: parent.id }); } } else if (current.returnTo) setDetailId(current.returnTo); }} />}
  </div>;
}

function Summary({ data, tasks, counts, planned, spentMinor, financeLocked, openTask, go, renderReminder }: { data: AppData; tasks: Task[]; counts: { total: number; done: number; open: number; late: number }; planned: number; spentMinor: number; financeLocked: boolean; openTask: (task: Task) => void; go: (view: View) => void; renderReminder: NotificationButtonRenderer }) {
  const pct = counts.total ? Math.round(counts.done / counts.total * 100) : 0;
  const today = localToday();
  const todayTasks = tasks.filter((x) => !x.done && x.scheduledDate === today);
  const todayEvents = data.events.filter((x) => eventOccursOn(x, today));
  const upcoming = tasks.filter((x) => !x.done && (x.scheduledDate || x.dueDate)).sort((a, b) => (a.scheduledDate || a.dueDate).localeCompare(b.scheduledDate || b.dueDate)).slice(0, 6);
  const goals = data.finance.goals.filter((x) => x.status === "active").slice(0, 4);
  const commitments = data.finance.summary.committedMinor;
  const context = (task: Task) => { const area = data.areas.find((x) => x.id === task.areaId), project = data.projects.find((x) => x.id === task.projectId); return <span className="summaryContexts">{area && <span className="contextBadge areaContext"><i style={{ background: area.color }} />{area.name}</span>}{project && <span className="contextBadge projectContext"><Icon name="folder" size={11} />{project.name}</span>}</span>; };
  return <>
    <section className="hero v2hero"><div><em>VIDA EN ORDEN</em><h2>Decide qué hacer, cuándo hacerlo y cómo financiarlo.</h2><p>Tareas, calendario, proyectos y dinero conectados en una sola fuente de verdad.</p><div className="heroActions"><button onClick={() => go("tasks")}>Ver tareas</button><button onClick={() => go("calendar")}>Abrir planificación</button><button onClick={() => go("finance")}>Abrir finanzas</button>{renderReminder("summaries", undefined, "module")}</div></div><div className="heroProgress"><strong>{pct}%</strong><small>avance de tareas</small><div className="ring" style={{ "--progress": `${pct * 3.6}deg` } as React.CSSProperties}><span>{counts.done}/{counts.total}</span></div></div></section>
    <AuthorizationShortcut placement="summary" />
    <div className="metrics"><Metric label="Pendientes" value={counts.open} help={`${counts.late} fuera de plazo`} tone={counts.late ? "warningMetric" : ""} /><Metric label="Agenda de hoy" value={todayTasks.length + todayEvents.length} help={`${todayTasks.length} tareas · ${todayEvents.length} eventos`} />{financeLocked ? <Metric label="Finanzas" value="Bloqueado" help="Desbloquea para ver los importes" /> : <><Metric label="Gasto real vinculado" value={money(spentMinor)} help={`Estimado de tareas: ${legacyMoney(planned)}`} /><Metric label="Libre para decidir" value={money(data.finance.summary.uncommittedMinor)} help={`${financeSpaceScopeLabel(data.finance)} · ${money(commitments)} comprometido`} tone={data.finance.summary.uncommittedMinor < 0 ? "dangerMetric" : "successMetric"} /></>}</div>
    <div className="dashboardGrid"><div>
      <section className="panel"><div className="panelHead"><div><h2>Hoy</h2><p className="soft">Acciones y eventos en una sola agenda</p></div><button onClick={() => go("calendar")}>Planificar →</button></div>{todayTasks.length || todayEvents.length ? <>{todayTasks.map((x) => <button className="summaryItem" onClick={() => openTask(x)} key={x.id}><span className="summaryType taskType">Tarea</span><b>{x.title}</b><small>{x.scheduledStartTime || "Todo el día"}{context(x)}</small></button>)}{todayEvents.map((x) => <div className="summaryItem" key={x.id}><span className="summaryType eventType">Evento</span><b>{x.title}</b><small>{x.startTime || "Todo el día"}</small></div>)}</> : <div className="empty compactEmpty">No hay actividades para hoy.</div>}</section>
      <section className="panel"><div className="panelHead"><div><h2>Próximas acciones</h2><p className="soft">Ordenadas por fecha programada o límite</p></div><button onClick={() => go("tasks")}>Ver todas →</button></div>{upcoming.length ? upcoming.map((x) => <button className="summaryTask" onClick={() => openTask(x)} key={x.id}><i className={x.dueDate && x.dueDate < localToday() ? "late" : ""} /><span><b>{x.title}</b><small>{x.scheduledDate ? `Programada ${dateLabel(x.scheduledDate)}` : `Límite ${dateLabel(x.dueDate)}`}{context(x)}</small></span><Pill>{x.priority}</Pill></button>) : <div className="empty compactEmpty">No hay fechas próximas.</div>}</section>
    </div><div>
      <section className="panel financialSnapshot"><div className="panelHead"><div><h2>Panorama financiero</h2><p className="soft">{financeLocked ? "Indicadores protegidos" : `Espacio: ${financeSpaceScopeLabel(data.finance)}`}</p></div><button onClick={() => go("finance")}>Abrir finanzas →</button></div>{financeLocked ? <div className="privacyLockedHint">Los datos financieros están protegidos en esta sesión.</div> : <><span>Saldo líquido</span><strong>{money(data.finance.summary.liquidMinor)}</strong><div className="snapshotBars"><div><i style={{ width: `${data.finance.summary.liquidMinor ? Math.min(100, commitments / Math.max(1, data.finance.summary.liquidMinor) * 100) : 0}%` }} /></div><p><span>Comprometido <b>{money(commitments)}</b></span><span>Sin comprometer <b className={data.finance.summary.uncommittedMinor < 0 ? "negative" : "positive"}>{money(data.finance.summary.uncommittedMinor)}</b></span></p></div><div className="financeBreakdown"><span>Presupuesto <b>{money(data.finance.summary.budgetRemainingMinor)}</b></span><span>Reservas de otros meses <b>{money(data.finance.summary.obligationReservedMinor)}</b></span><span>Metas <b>{money(data.finance.summary.goalReservedMinor)}</b></span><span>Colchón <b>{money(data.finance.summary.safetyBufferMinor)}</b></span></div></>}</section>
      {financeLocked ? <section className="panel"><div className="panelHead"><div><h2>Metas en curso</h2><p className="soft">Desbloquea Finanzas para consultarlas</p></div><button onClick={() => go("finance")}>Desbloquear →</button></div></section> : <section className="panel"><div className="panelHead"><div><h2>Metas en curso</h2><p className="soft">Reservas para decisiones futuras</p></div><button onClick={() => go("finance")}>Gestionar →</button></div>{goals.length ? goals.map((x) => { const pctGoal = x.targetMinor ? x.reservedMinor / x.targetMinor * 100 : 0; return <div className="summaryGoal" key={x.id}><div><b>{x.title}</b><span>{money(x.reservedMinor)} de {money(x.targetMinor)}</span></div><div className="progress"><span style={{ width: `${Math.min(100, pctGoal)}%` }} /></div></div>; }) : <div className="empty compactEmpty">Aún no hay metas de ahorro.</div>}</section>}
    </div></div>
  </>;
}

function TasksView({ data, tasks, query, setQuery, expanded, setExpanded, openTask, beginCompletion, setEditor, act, renderReminder, onOpenProjects }: { data: AppData; tasks: Task[]; query: string; setQuery: (x: string) => void; expanded: Record<string, boolean>; setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>; openTask: (x: Task) => void; beginCompletion: (x: Task) => void; setEditor: React.Dispatch<React.SetStateAction<{ task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string } | null>>; act: ActionFn; renderReminder: NotificationButtonRenderer; onOpenProjects: () => void }) {
  const organized = organizedChildren(tasks, data.taskOrganization, data.financeLocked === true);
  const { config, mode, profile } = organized;
  const children = (id: string | null) => organized.children.get(id) || [];
  const filter = profile.filter.status;
  const showDone = profile.filter.showCompleted;
  const [organizationSettingsOpen, setOrganizationSettingsOpen] = useState(false);
  const [organizationDraft, setOrganizationDraft] = useState<TaskOrganizationConfig | null>(null);
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const persistConfig = (next: typeof config) => act("workspace", { taskOrganization: next });
  const updateProfile = (patch: Partial<OrganizationProfile>) => {
    const next = structuredClone(config);
    const index = next.profiles[mode].findIndex((item) => item.id === profile.id);
    if (index >= 0) next.profiles[mode][index] = { ...next.profiles[mode][index], ...patch };
    void persistConfig(next);
  };
  const updateFilter = (patch: Partial<OrganizationProfile["filter"]>) => updateProfile({ filter: { ...profile.filter, ...patch } });
  const setMode = (nextMode: OrganizationMode) => { if (nextMode === mode) return; void persistConfig({ ...config, activeMode: nextMode }); };
  const textMatches = (t: Task) => !query || [t.title, t.description, t.owner, t.risk, ...t.tags].join(" ").toLowerCase().includes(query.toLowerCase());
  const inheritedContext = (task: Task) => { let areaId = task.areaId, projectId = task.projectId, cursor = task; const seen = new Set([task.id]); while (cursor.parentId && (!areaId || !projectId) && !seen.has(cursor.parentId)) { seen.add(cursor.parentId); const parent = tasks.find((item) => item.id === cursor.parentId); if (!parent) break; areaId ||= parent.areaId; projectId ||= parent.projectId; cursor = parent; } return { areaId, projectId }; };
  const contextMatches = (task: Task) => { const context = inheritedContext(task); return (!profile.filter.areaIds.length || profile.filter.areaIds.includes(context.areaId || "")) && (!profile.filter.projectIds.length || profile.filter.projectIds.includes(context.projectId || "")) && (!profile.filter.favoritesOnly || config.favorites.areaIds.includes(context.areaId || "") || config.favorites.projectIds.includes(context.projectId || "")); };
  const statusMatches = (t: Task) => filter === "all" || filter === "open" && !t.done || filter === "done" && t.done || filter === "late" && !t.done && !!t.dueDate && t.dueDate < localToday();
  const ownMatches = (t: Task) => textMatches(t) && contextMatches(t) && statusMatches(t) && (showDone || !t.done || filter === "done");
  const branchMatches = (t: Task): boolean => ownMatches(t) || children(t.id).some(branchMatches);
  const move = async (t: Task, delta: number) => { const siblings = tasks.filter((x) => x.parentId === t.parentId).sort((a, b) => a.order - b.order), index = siblings.findIndex((x) => x.id === t.id); if (index + delta < 0 || index + delta >= siblings.length) return; [siblings[index], siblings[index + delta]] = [siblings[index + delta], siblings[index]]; await act("reorder", { ids: siblings.map((x) => x.id) }); };
  const roots = children(null).filter(branchMatches);
  const pendingCount = tasks.filter((x) => !x.done).length;
  const completedCount = tasks.filter((x) => x.done).length;
  const overdueCount = tasks.filter((x) => !x.done && x.dueDate && x.dueDate < localToday()).length;
  const reasonById = new Map<string, string>(), metricsById = new Map<string, ReturnType<typeof organizeTaskTree>[number]["metrics"]>(); const indexReasons = (nodes: ReturnType<typeof organizeTaskTree>) => { for (const node of nodes) { reasonById.set(node.task.id, node.reason); metricsById.set(node.task.id, node.metrics); indexReasons(node.children); } }; indexReasons(organized.tree);
  const startOrganizationEdit = () => { setOrganizationDraft(structuredClone(config)); setOrganizationSettingsOpen(true); };
  const editProfileDraft = (patch: Partial<OrganizationProfile>) => { if (!organizationDraft) return; const currentMode = organizationDraft.activeMode; const id = organizationDraft.activeProfileId[currentMode]; const next = structuredClone(organizationDraft); const index = next.profiles[currentMode].findIndex((item) => item.id === id); if (index >= 0) next.profiles[currentMode][index] = { ...next.profiles[currentMode][index], ...patch }; setOrganizationDraft(next); };
  const draftMode = organizationDraft?.activeMode || mode;
  const draftProfile = organizationDraft?.profiles[draftMode].find((item) => item.id === organizationDraft.activeProfileId[draftMode]) || organizationDraft?.profiles[draftMode][0];
  const fieldLabels: Record<OrganizationField, string> = { priority: "Prioridad", due_date: "Fecha límite", scheduled_date: "Fecha programada", start_date: "Fecha de inicio", effort: "Esfuerzo", estimated_cost: "Costo estimado", dependency_state: "Dependencias", status: "Estado", last_activity: "Última actividad", direct_children: "Hijas directas", descendants_total: "Descendientes totales", descendants_pending: "Descendientes pendientes", descendants_executable: "Descendientes ejecutables", descendants_blocked: "Descendientes bloqueados", descendants_deferred: "Descendientes aplazados", descendants_unknown: "Descendientes sin datos", completion_progress: "Avance de descendientes", pending_workload: "Carga pendiente (cantidad de tareas)", manual_order: "Orden manual" };
  const changeDraftLayer = (id: string, patch: Partial<OrganizationLayer>) => { if (!draftProfile) return; editProfileDraft({ layers: draftProfile.layers.map((item) => item.id === id ? { ...item, ...patch } : item) }); };
  const moveDraftLayer = (id: string, delta: number) => { if (!draftProfile) return; const current = draftProfile.layers; const index = current.findIndex((item) => item.id === id); if (index + delta < 0 || index + delta >= current.length) return; const next = [...current]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; editProfileDraft({ layers: next }); };
  const moveDraftLayerTo = (id: string, target: number) => { if (!draftProfile) return; const next = [...draftProfile.layers], source = next.findIndex((item) => item.id === id); if (source < 0 || target < 0 || target >= next.length || source === target) return; const [item] = next.splice(source, 1); next.splice(target, 0, item); editProfileDraft({ layers: next }); };
  const resetDraftProfile = () => { if (!draftProfile || !organizationDraft) return; const standard = defaultTaskOrganizationConfig().profiles[draftMode][0], next = structuredClone(organizationDraft), index = next.profiles[draftMode].findIndex((item) => item.id === draftProfile.id); if (index < 0) return; next.profiles[draftMode][index] = { ...structuredClone(standard), id: draftProfile.id }; setOrganizationDraft(next); };
  const draftPreview = draftProfile ? organizeTaskTree({ tasks, profile: draftProfile, mode: draftMode, today: localToday(), financialAvailable: data.financeLocked !== true }).slice(0, 5) : [];
  const toggleFavoriteFilter = (kind: "area" | "project", id: string) => { const active = kind === "area" ? profile.filter.areaIds.includes(id) : profile.filter.projectIds.includes(id); updateProfile({ filter: { ...profile.filter, areaIds: kind === "area" && !active ? [id] : [], projectIds: kind === "project" && !active ? [id] : [], favoritesOnly: false } }); };
  const moveFavorite = (kind: "areaIds" | "projectIds", id: string, delta: number) => { const list = config.favorites[kind], source = list.indexOf(id), target = source + delta; if (source < 0 || target < 0 || target >= list.length) return; const next = structuredClone(config), values = [...next.favorites[kind]], [value] = values.splice(source, 1); values.splice(target, 0, value); next.favorites[kind] = values; void persistConfig(next); };
  const favoriteAreas = config.favorites.areaIds.map((id, index) => ({ kind: "area" as const, id, name: data.areas.find((item) => item.id === id)?.name || "Área no disponible", index, total: config.favorites.areaIds.length }));
  const favoriteProjects = config.favorites.projectIds.map((id, index) => ({ kind: "project" as const, id, name: data.projects.find((item) => item.id === id)?.name || "Proyecto no disponible", index, total: config.favorites.projectIds.length }));
  const Tree = ({ value, depth = 0 }: { value: Task; depth?: number }) => { const kids = children(value.id).filter(branchMatches), open = !!expanded[value.id] || !!query; if (!ownMatches(value) && !kids.length) return null; return <div className="tree"><TaskLine value={value} depth={depth} kids={kids} dateIssues={taskDateIssuesForTask(value, tasks)} open={open} area={data.areas.find((x) => x.id === value.areaId)} project={data.projects.find((x) => x.id === value.projectId)} toggle={() => setExpanded((x) => ({ ...x, [value.id]: !open }))} openTask={openTask} complete={() => beginCompletion(value)} add={() => setEditor({ parentId: value.id })} edit={() => setEditor({ task: value })} up={() => move(value, -1)} down={() => move(value, 1)} spendMinor={data.finance.taskSpend[value.id] || 0} renderReminder={renderReminder} organizationReason={mode === "next_actions" ? reasonById.get(value.id) || "" : ""} organizationMetrics={mode === "next_actions" ? metricsById.get(value.id) : undefined} />{open && kids.map((x) => <Tree value={x} depth={depth + 1} key={x.id} />)}</div>; };
  const addQuick = async (title: string) => { await act("createTask", { title, priority: "P", effort: "baja" }); };
  return <div className="taskWorkspace">
    <section className="taskOverview">
      <div className="taskOverviewHeading"><div><b>Tu espacio de trabajo</b><small>Una vista clara de tus prioridades y próximos pasos.</small></div><div className="taskOverviewActions">{renderReminder("tasks", undefined, "module")}<button className="taskContextButton" onClick={onOpenProjects}><Icon name="folder" size={15} />Áreas y proyectos</button><span>{tasks.length} {tasks.length === 1 ? "tarea" : "tareas"}</span></div></div>
      <div className="taskStats">
        <div className="taskStat pending"><i><Icon name="check" size={15} /></i><span><small>Pendientes</small><b>{pendingCount}</b></span></div>
        <div className="taskStat late"><i><Icon name="clock" size={15} /></i><span><small>Vencidas</small><b>{overdueCount}</b></span></div>
        <div className="taskStat completed"><i><Icon name="check" size={15} /></i><span><small>Completadas</small><b>{completedCount}</b></span></div>
      </div>
    </section>
    <section className="taskFilterPanel">
      <div className="taskSectionHeading"><div><b>Buscar y organizar</b><small>Filtra por estado o encuentra una tarea rápidamente.</small></div><span>{roots.length} {roots.length === 1 ? "grupo" : "grupos"}</span></div>
      <div className="toolbar taskOrganizationToolbar"><label className="taskSearch"><Icon name="search" size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por tarea, responsable o etiqueta…" /></label><select aria-label="Modo de organización" disabled={!data.taskOrganizationReady} value={mode} onChange={(event) => setMode(event.target.value as OrganizationMode)}><option value="strict">Prioridad estricta</option><option value="next_actions">Próximas acciones</option></select><select aria-label="Perfil de organización" disabled={!data.taskOrganizationReady} value={profile.id} onChange={(event) => void persistConfig({ ...config, activeProfileId: { ...config.activeProfileId, [mode]: event.target.value } })}>{config.profiles[mode].map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button type="button" disabled={!data.taskOrganizationReady} onClick={startOrganizationEdit}>Configurar orden</button><select aria-label="Filtrar tareas por estado" disabled={!data.taskOrganizationReady} value={filter} onChange={(event) => updateFilter({ status: event.target.value as OrganizationProfile["filter"]["status"] })}><option value="open">Pendientes</option><option value="all">Todas</option><option value="done">Completadas</option><option value="late">Vencidas</option></select><select aria-label="Filtrar por área" disabled={!data.taskOrganizationReady} value={profile.filter.areaIds[0] || ""} onChange={(event) => updateFilter({ areaIds: event.target.value ? [event.target.value] : [] })}><option value="">Todas las áreas</option>{data.areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select><select aria-label="Filtrar por proyecto" disabled={!data.taskOrganizationReady} value={profile.filter.projectIds[0] || ""} onChange={(event) => updateFilter({ projectIds: event.target.value ? [event.target.value] : [] })}><option value="">Todos los proyectos</option>{data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><button className={`doneToggle ${profile.filter.favoritesOnly ? "on" : ""}`} disabled={!data.taskOrganizationReady} aria-pressed={profile.filter.favoritesOnly} onClick={() => updateFilter({ favoritesOnly: !profile.filter.favoritesOnly })}>★ Todos los favoritos</button><button className={`doneToggle ${showDone ? "on" : ""}`} disabled={!data.taskOrganizationReady} aria-pressed={showDone} onClick={() => updateFilter({ showCompleted: !showDone })}><span>{showDone ? "✓" : ""}</span>Mostrar completadas</button>{(profile.filter.areaIds.length > 0 || profile.filter.projectIds.length > 0 || profile.filter.favoritesOnly) && <button type="button" disabled={!data.taskOrganizationReady} onClick={() => updateProfile({ filter: { ...profile.filter, areaIds: [], projectIds: [], favoritesOnly: false, status: "all", showCompleted: true } })}>Todas las tareas</button>}</div>
      {(favoriteAreas.length > 0 || favoriteProjects.length > 0) && <div className="taskFavoriteShortcuts" aria-label="Accesos rápidos a áreas y proyectos favoritos">{[...favoriteAreas, ...favoriteProjects].map((favorite) => { const active = favorite.kind === "area" ? profile.filter.areaIds.includes(favorite.id) : profile.filter.projectIds.includes(favorite.id); const key = favorite.kind === "area" ? "areaIds" : "projectIds"; return <span className={`taskFavoriteShortcut ${active ? "active" : ""}`} key={`${favorite.kind}:${favorite.id}`}><button type="button" className="taskFavoriteApply" disabled={!data.taskOrganizationReady} aria-pressed={active} onClick={() => toggleFavoriteFilter(favorite.kind, favorite.id)}>★ {favorite.name}</button><button type="button" aria-label={`Subir favorito ${favorite.name}`} disabled={!data.taskOrganizationReady || favorite.index === 0} onClick={() => moveFavorite(key, favorite.id, -1)}>↑</button><button type="button" aria-label={`Bajar favorito ${favorite.name}`} disabled={!data.taskOrganizationReady || favorite.index === favorite.total - 1} onClick={() => moveFavorite(key, favorite.id, 1)}>↓</button></span>; })}<button type="button" className="taskFavoriteManage" disabled={!data.taskOrganizationReady} onClick={onOpenProjects}>Gestionar favoritos</button></div>}
      {!data.taskOrganizationReady && <div className="infoBox"><b>Configuración personal disponible con la actualización 0032</b><span>La organización actual se puede consultar; los perfiles, filtros y favoritos se guardarán cuando se instale el esquema preparado para esta candidata.</span></div>}
    </section>
    <QuickTask add={addQuick} advanced={() => setEditor({})} />
    <section className="taskListSection"><div className="taskListHeading"><div><b>Lista de tareas</b><small>Abre una tarea para ver sus detalles y subtareas.</small></div><span>{roots.length} principales</span></div>
      <div className="tasklist">{roots.length ? roots.map((x) => <Tree value={x} key={x.id} />) : <div className="empty taskEmpty"><span><Icon name="check" size={19} /></span><b>No encontramos tareas con estos filtros</b><small>Prueba otro estado o ajusta tu búsqueda.</small></div>}</div>
      <p className="notice taskNotice"><Icon name="info" size={15} /><span>Las subtareas comienzan contraídas. Usa el control de despliegue o abre una tarea para recorrer su estructura y bitácora.</span></p>
    </section>
    {organizationSettingsOpen && organizationDraft && draftProfile && <Modal title={`Configurar ${draftMode === "strict" ? "Prioridad estricta" : "Próximas acciones"}`} onClose={() => { setOrganizationSettingsOpen(false); setOrganizationDraft(null); }} wide><div className="form"><label>Perfil guardado<input value={draftProfile.name} maxLength={80} onChange={(event) => editProfileDraft({ name: event.target.value })} /></label><div className="organizationProfileActions"><button type="button" disabled={organizationDraft.profiles[draftMode].length >= 20} onClick={() => { const modeProfiles = organizationDraft.profiles[draftMode]; const copy = structuredClone(draftProfile); copy.id = crypto.randomUUID(); copy.name = `${draftProfile.name} (copia)`.slice(0, 80); const next = structuredClone(organizationDraft); next.profiles[draftMode] = [...modeProfiles, copy]; next.activeProfileId[draftMode] = copy.id; setOrganizationDraft(next); }}>Guardar como perfil nuevo</button><button type="button" onClick={resetDraftProfile}>Restablecer perfil predeterminado</button><button type="button" disabled={organizationDraft.profiles[draftMode].length <= 1} onClick={() => { const next = structuredClone(organizationDraft); next.profiles[draftMode] = next.profiles[draftMode].filter((item) => item.id !== draftProfile.id); next.activeProfileId[draftMode] = next.profiles[draftMode][0].id; setOrganizationDraft(next); }}>Eliminar perfil</button></div><div className="organizationLayerList"><div className="taskSectionHeading"><div><b>{draftMode === "strict" ? "Capas lexicográficas" : "Factores de viabilidad y desempate"}</b><small>En Prioridad estricta, cada capa solo decide empates de la anterior. En Próximas acciones, primero se ordenan grupos explicables de viabilidad y luego se aplican estos factores.</small></div></div>{draftProfile.layers.map((item, index) => <div className="organizationLayerRow" key={item.id} draggable onDragStart={() => setDragLayerId(item.id)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (dragLayerId) moveDraftLayerTo(dragLayerId, index); setDragLayerId(null); }} onDragEnd={() => setDragLayerId(null)}><label className="organizationLayerActive"><input type="checkbox" checked={item.active} onChange={(event) => changeDraftLayer(item.id, { active: event.target.checked })} /><span>{index + 1}</span></label><select aria-label={`Criterio ${index + 1}`} value={item.field} onChange={(event) => changeDraftLayer(item.id, { field: event.target.value as OrganizationField })}>{Object.entries(fieldLabels).map(([field, label]) => <option key={field} value={field}>{label}</option>)}</select><select aria-label={`Dirección ${index + 1}`} value={item.direction} onChange={(event) => changeDraftLayer(item.id, { direction: event.target.value as OrganizationLayer["direction"] })}><option value="asc">Ascendente</option><option value="desc">Descendente</option></select><select aria-label={`Datos desconocidos ${index + 1}`} value={item.unknown} onChange={(event) => changeDraftLayer(item.id, { unknown: event.target.value as OrganizationLayer["unknown"] })}><option value="last">Desconocidos al final</option><option value="first">Desconocidos primero</option><option value="separate">Grupo separado al final</option></select><button type="button" aria-label="Subir criterio" disabled={index === 0} onClick={() => moveDraftLayer(item.id, -1)}>↑</button><button type="button" aria-label="Bajar criterio" disabled={index === draftProfile.layers.length - 1} onClick={() => moveDraftLayer(item.id, 1)}>↓</button><button type="button" aria-label="Eliminar criterio" onClick={() => editProfileDraft({ layers: draftProfile.layers.filter((candidate) => candidate.id !== item.id) })}>×</button></div>)}{draftProfile.layers.length < 20 && <button type="button" onClick={() => { const available = (Object.keys(fieldLabels) as OrganizationField[]).find((field) => !draftProfile.layers.some((item) => item.field === field)); if (!available) return; editProfileDraft({ layers: [...draftProfile.layers, { id: crypto.randomUUID(), field: available, active: true, direction: "asc", unknown: "last" }] }); }}>＋ Agregar criterio</button>}</div><section className="organizationPreview"><h3>Vista previa del orden</h3><p>Primeras tareas principales con la configuración actual; las subtareas se ordenan dentro de su propia rama.</p>{draftPreview.length ? draftPreview.map((item, index) => <article key={item.task.id}><b>{index + 1}. {item.task.title}</b><small>{item.reason}</small></article>) : <small>No hay tareas principales para previsualizar.</small>}</section>{draftMode === "next_actions" && <><label>Horizonte de evaluación (días)<input type="number" min="0" max="365" value={draftProfile.horizonDays} onChange={(event) => editProfileDraft({ horizonDays: Number(event.target.value) })} /></label><div className="infoBox"><b>La viabilidad no calcula una puntuación</b><span>El estado se obtiene de dependencias y fechas conocidas. Falta de inicio/programación, esfuerzo o estimado financiero seleccionado produce “información insuficiente”. Una cobertura de presupuesto no demuestra que haya dinero disponible para ejecutar una tarea.</span></div><div className="organizationViabilityOrder"><b>Precedencia de grupos</b>{draftProfile.viabilityOrder.map((entry, index) => <div key={entry}><span>{index + 1}. {({ executable: "Ejecutables hoy", unknown: "Información insuficiente", deferred: "Aplazadas", blocked: "Bloqueadas", completed: "Completadas" } as const)[entry]}</span><button type="button" disabled={index === 0} onClick={() => { const next = [...draftProfile.viabilityOrder]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; editProfileDraft({ viabilityOrder: next }); }}>↑</button><button type="button" disabled={index === draftProfile.viabilityOrder.length - 1} onClick={() => { const next = [...draftProfile.viabilityOrder]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; editProfileDraft({ viabilityOrder: next }); }}>↓</button></div>)}</div></>}<div className="formActions"><button type="button" onClick={() => { setOrganizationSettingsOpen(false); setOrganizationDraft(null); }}>Cancelar</button><button className="primary" disabled={!data.taskOrganizationReady || !draftProfile.name.trim()} onClick={async () => { await persistConfig(organizationDraft); setOrganizationSettingsOpen(false); setOrganizationDraft(null); }}>Guardar perfil y criterios</button></div></div></Modal>}
  </div>;
}

function QuickTask({ add, advanced }: { add: (title: string) => Promise<void>; advanced: () => void }) {
  const [title, setTitle] = useState("");
  const save = async () => { if (!title.trim()) return; await add(title.trim()); setTitle(""); };
  return <div className="quick taskQuick"><div className="taskQuickCopy"><b>Captura rápida</b><small>Anota la tarea y agrega los detalles cuando quieras.</small></div><input aria-label="Nombre de la nueva tarea" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} placeholder="¿Qué necesitas hacer?" /><button onClick={advanced}>Más opciones</button><button className="primary taskAddButton" disabled={!title.trim()} onClick={save}><Icon name="plus" size={15} />Agregar</button></div>;
}

function TaskLine({ value, depth, kids, dateIssues, open, area, project, toggle, openTask, complete, add, edit, up, down, spendMinor, renderReminder, organizationReason, organizationMetrics }: { value: Task; depth: number; kids: Task[]; dateIssues: Array<{ message: string }>; open: boolean; area?: Area; project?: Project; toggle: () => void; openTask: (t: Task) => void; complete: () => void; add: () => void; edit: () => void; up: () => void; down: () => void; spendMinor: number; renderReminder: NotificationButtonRenderer; organizationReason?: string; organizationMetrics?: ReturnType<typeof organizeTaskTree>[number]["metrics"] }) {
  const late = !value.done && !!value.dueDate && value.dueDate < localToday();
  const dateIssueTitle = dateIssues.length ? `Discrepancias de fechas:\n${dateIssues.map((issue) => `• ${issue.message}`).join("\n")}` : "";
  const viability = organizationReason?.split(":")[0];
  const viabilityLabel = ({ executable: "Ejecutable hoy", unknown: "Información insuficiente", deferred: "Aplazada", blocked: "Bloqueada", completed: "Completada" } as Record<string, string>)[viability || ""];
  return <div className={`task ${depth ? "subtaskLine" : "parentTaskLine"} ${value.done ? "done" : ""}`} style={{ paddingLeft: depth ? 8 : 10 }}>
    {kids.length ? <button className="expander" aria-label={`${open ? "Contraer" : "Expandir"} subtareas de ${value.title}`} onClick={toggle}><Chevron open={open} /></button> : <span className="expander emptyExpander" />}
    <input type="checkbox" aria-label={`Completar ${value.title}`} checked={value.done} onChange={complete} />
    <button className="taskName" title={organizationReason} onClick={() => openTask(value)}><span className="taskTitleRow"><span className="taskTitleText">{value.title}</span></span><small><Pill tone={value.done ? "success" : "blue"}>{value.done ? "Hecha" : value.priority}</Pill>{value.effort === "baja" ? "Fácil" : value.effort === "media" ? "Media" : "Compleja"}{kids.length ? ` · ${kids.filter((x) => x.done).length}/${kids.length} subtareas` : ""}{value.scheduledDate ? ` · ${value.scheduledStartTime ? `${value.scheduledStartTime} · ` : ""}${dateLabel(value.scheduledDate)}` : value.dueDate ? ` · ${late ? "Vencida" : `Límite ${dateLabel(value.dueDate)}`}` : ""}{spendMinor ? ` · Gastado ${money(spendMinor)}` : ""}{viabilityLabel ? ` · ${viabilityLabel}` : ""}{organizationMetrics && organizationMetrics.descendantCount > 0 ? ` · ${organizationMetrics.directChildCount} hijas · ${organizationMetrics.pendingDescendantCount}/${organizationMetrics.descendantCount} pendientes · ${organizationMetrics.executableDescendantCount} ejecutables · ${organizationMetrics.blockedDescendantCount} bloqueadas` : ""}</small>{(area || project) && <span className="taskContexts">{area && <span className="contextBadge areaContext"><i style={{ background: area.color }} />{area.name}</span>}{project && <span className="contextBadge projectContext"><Icon name="folder" size={11} />{project.name}</span>}</span>}</button>{dateIssues.length > 0 && <span className="taskDateWarning" tabIndex={0} role="img" aria-label={`${dateIssues.length} discrepancia${dateIssues.length === 1 ? "" : "s"} de fechas`} title={dateIssueTitle} data-tooltip={dateIssueTitle}><Icon name="alertTriangle" size={15} /></span>}
    <div className="taskButtons">{renderReminder("tasks", { entityType: "task", entityId: value.id })}<button title="Subir" aria-label={`Subir ${value.title}`} onClick={up}><Icon name="arrowUp" size={15} /></button><button title="Bajar" aria-label={`Bajar ${value.title}`} onClick={down}><Icon name="arrowDown" size={15} /></button><button title="Añadir subtarea" aria-label={`Añadir subtarea a ${value.title}`} onClick={add}><Icon name="plus" size={16} /></button><button title="Editar" aria-label={`Editar ${value.title}`} onClick={edit}><Icon name="pencil" size={15} /></button></div>
  </div>;
}

function TaskDetail({ value, data, act, trail, goBack, openChild, close, edit, addChild, complete, duplicate, remove, addNote, deleteNote, goFinance, renderReminder }: { value: Task; data: AppData; act: ActionFn; trail: string[]; goBack: () => void; openChild: (task: Task) => void; close: () => void; edit: () => void; addChild: () => void; complete: () => void; duplicate: () => void; remove: () => void; addNote: (text: string) => Promise<void>; deleteNote: (id: string) => void; goFinance: () => void; renderReminder: NotificationButtonRenderer }) {
  const financeLocked = data.financeLocked === true;
  const kids = organizedChildren(data.tasks.filter((x) => !x.archived), data.taskOrganization, financeLocked).children.get(value.id) || [];
  const notes = data.notes.filter((x) => x.taskId === value.id);
  const legacy = data.movements.filter((x) => x.taskId === value.id).reduce((s, x) => s + x.amount, value.actual || 0);
  const actualMinor = data.finance.taskSpend[value.id] || 0;
  const pendingEstimateMinor = value.estimatedExpenseMinor === null ? null : Math.max(0, value.estimatedExpenseMinor - actualMinor);
  const taskFinancialSummary = deriveTaskFinancialSummary({ task: value, allocations: data.finance.taskBudgetAllocations, taskSpendMinor: actualMinor, taskSpendByMonth: data.finance.taskSpendByMonth, financeAvailable: data.finance.settings.schemaV18Ready === true, authorized: !financeLocked });
  const expenseCategory = data.finance.categories.find((item) => item.id === value.expenseCategoryId);
  const expenseConcept = data.finance.concepts.find((item) => item.id === value.expenseConceptId);
  const financialLinks = data.finance.taskBudgetAllocations.filter((item) => item.taskId === value.id);
  const [adjustBudgetOpen, setAdjustBudgetOpen] = useState(false);
  const area = data.areas.find((x) => x.id === value.areaId), project = data.projects.find((x) => x.id === value.projectId);
  const [note, setNote] = useState("");
  return <><Modal title={value.title} onClose={close} wide><div className="taskDetail">
    {trail.length > 0 && <button className="back" onClick={goBack}>← Tarea madre: {data.tasks.find((item) => item.id === trail[trail.length - 1])?.title || "volver"}</button>}
    <div className="detailMeta"><Pill tone={value.done ? "success" : "blue"}>{value.done ? "Hecha" : value.priority}</Pill><span>{value.effort === "baja" ? "Fácil" : value.effort === "media" ? "Media" : "Compleja"}</span>{area && <span>Área: {area.name}</span>}{project && <span>Proyecto: {project.name}</span>}<span>Actualizada: {dateLabel(value.updatedAt)}</span></div>
    {value.description && <p className="detailDescription">{value.description}</p>}
    <div className="detailActions">{renderReminder("tasks", { entityType: "task", entityId: value.id })}<button onClick={edit}>Editar</button><button onClick={addChild}>Añadir subtarea</button><button className={value.done ? "" : "completeAction"} onClick={complete}>{value.done ? "Reabrir" : "✓ Marcar como hecha"}</button><button onClick={duplicate}>Duplicar</button><button className="danger" onClick={remove}>Eliminar</button></div>
    <div className="scheduleSummary"><span><b>Inicio</b>{dateLabel(value.startDate)}</span><span><b>Fecha para hacerla</b>{dateLabel(value.scheduledDate)}{value.scheduledStartTime && <small>{value.scheduledStartTime}{value.scheduledEndTime ? `–${value.scheduledEndTime}` : ""}</small>}</span><span><b>Fecha límite</b>{dateLabel(value.dueDate)}</span></div>
    <div className="taskFinance"><div><span>Estimado operativo</span><b>{legacyMoney(value.estimate)}</b></div><div><span>Estimado total de gasto</span><b>{value.estimatedExpenseMinor === null ? "—" : money(value.estimatedExpenseMinor)}</b></div>{!financeLocked && <><div><span>Gasto ejecutado</span><b>{money(actualMinor)}</b></div><div><span>Saldo estimado</span><b>{pendingEstimateMinor === null ? "—" : money(pendingEstimateMinor)}</b></div><div><span>Histórico anterior</span><b>{legacyMoney(legacy || null)}</b></div><button onClick={goFinance}>Registrar gasto →</button></>}</div>
    {!financeLocked && (value.estimatedExpenseMinor !== null || value.expenseAdjustmentPending || financialLinks.length > 0 || taskFinancialSummary.executionCoverageByMonth.length > 0 || taskFinancialSummary.review.status === "pending") && <section className="taskFinancialPlan"><div className="panelHead"><div><h3>Planificación financiera</h3><p className="soft">El estimado y la ejecución se relacionan solo con esta tarea; las subtareas mantienen sus propios importes.</p></div></div><div className="detailMeta"><span>Partida: {expenseCategory?.name || "Por definir"}</span><span>Concepto: {expenseConcept?.concept || "Por definir"}</span><span>Mes programado: {taskFinancialSummary.period || "Sin mes"}</span></div><div className="taskFinanceCoverage" aria-label="Cobertura presupuestaria de la tarea"><div><span>Asignado elegible</span><b>{taskFinancialSummary.assignedEligibleMinor === null ? "No disponible" : money(taskFinancialSummary.assignedEligibleMinor)}</b></div><div><span>Cobertura efectiva restante</span><b>{taskFinancialSummary.effectiveCoveredMinor === null ? "No disponible" : money(taskFinancialSummary.effectiveCoveredMinor)}</b></div><div><span>Remanente presupuestario</span><b>{taskFinancialSummary.budgetRemainderMinor === null ? "No disponible" : money(taskFinancialSummary.budgetRemainderMinor)}</b></div><div><span>Estimado aún sin cobertura</span><b>{taskFinancialSummary.uncoveredEstimateMinor === null ? "No disponible" : money(taskFinancialSummary.uncoveredEstimateMinor)}</b></div><div><span>Gasto ejecutado sin cobertura</span><b>{taskFinancialSummary.uncoveredExecutedMinor === null ? "No disponible" : money(taskFinancialSummary.uncoveredExecutedMinor)}</b></div><div><span>Desviación frente al estimado</span><b>{taskFinancialSummary.deviationMinor === null ? "Sin estimado" : `${taskFinancialSummary.deviationMinor > 0 ? "+" : ""}${money(taskFinancialSummary.deviationMinor)}`}</b></div></div>{taskFinancialSummary.executionCoverageByMonth.length > 0 && <div className="taskMonthlyAllocations">{taskFinancialSummary.executionCoverageByMonth.map((item) => <div key={item.month}><span><b>{item.month} · conciliación histórica</b><small>Gasto confirmado y asignaciones explícitamente vinculadas</small></span><strong>{money(item.uncoveredMinor)} sin cobertura<small>{money(item.executedMinor)} ejecutado · {money(item.assignedMinor)} asignado</small></strong></div>)}</div>}{financialLinks.length > 0 && <div className="taskMonthlyAllocations">{financialLinks.map((link) => { const budget=data.finance.budgetAllocations.find((item)=>item.id===link.budgetId); const firstInMonth=financialLinks.find((candidate)=>candidate.month===link.month)?.id===link.id; const spend=data.finance.taskSpendByMonth[`${value.id}|${link.month}`]||0; const assessment=taskFinancialSummary.allocations.find((item)=>item.allocationId===link.id); return <div key={link.id}><span><b>{link.month}</b><small>{budget?.concept || "Asignación"} · {expenseCategory?.name || "Partida"}{assessment?.reason ? ` · ${assessment.reason}` : ""}</small></span><strong>{money(link.amountMinor)} asignado<small>{firstInMonth ? `${money(spend)} ejecutado en el mes` : "Ejecución indicada en la primera asignación del mes"}</small></strong></div>; })}</div>}{taskFinancialSummary.review.status === "pending" && <div className="warningBox"><b>La cobertura presupuestaria requiere revisión</b><span>{taskFinancialSummary.review.reason || "Confirma que las asignaciones corresponden al período y clasificación actuales."} {value.done || value.archived ? "La tarea está cerrada; no se reactiva ni se modifica ningún movimiento al revisar." : "Las asignaciones y movimientos permanecen intactos hasta que confirmes el ajuste."}</span>{financialLinks.length > 0 && <button type="button" onClick={() => setAdjustBudgetOpen(true)}>Revisar asignaciones y remanentes</button>}<button type="button" onClick={goFinance}>Abrir conciliación presupuestaria</button></div>}</section>}
    {!financeLocked && legacy > 0 && <p className="legacyNotice">El importe histórico se conserva para consulta, pero no se suma al gasto financiero nuevo para evitar duplicidades.</p>}
    {value.risk && <div className="risk"><b>Riesgo o bloqueo</b><span>{value.risk}</span></div>}
    <section className="modalChildren"><h3>Subtareas ({kids.length})</h3>{kids.length ? kids.map((x) => <button className="modalChild" key={x.id} onClick={() => openChild(x)}><span>{x.done ? "✓" : "○"}</span><b>{x.title}</b><small>{x.priority} · {x.effort === "baja" ? "Fácil" : x.effort === "media" ? "Media" : "Compleja"}{!financeLocked && data.finance.taskSpend[x.id] ? ` · ${money(data.finance.taskSpend[x.id])}` : ""}</small><i>›</i></button>) : <p className="soft">No tiene subtareas.</p>}</section>
    <section className="log"><h3>Bitácora</h3>{notes.length ? notes.map((x) => <div className="note" key={x.id}><i /><div><b>{dateLabel(x.createdAt)} · {x.author || "Usuario"}</b><p>{x.text}</p></div><button className="iconDanger" onClick={() => deleteNote(x.id)}>×</button></div>) : <p className="soft">Todavía no hay novedades registradas.</p>}<form className="noteForm" onSubmit={async (e) => { e.preventDefault(); if (!note.trim()) return; await addNote(note); setNote(""); }}><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Registrar una novedad, decisión o bloqueo…" /><button className="primary">Añadir nota</button></form></section>
  </div></Modal>{adjustBudgetOpen && <TaskBudgetAdjustmentModal task={value} data={data} act={act} close={() => setAdjustBudgetOpen(false)} />}</>;
}

function TaskBudgetAdjustmentModal({ task, data, act, close }: { task: Task; data: AppData; act: ActionFn; close: () => void }) {
  const links = data.finance.taskBudgetAllocations.filter((item) => item.taskId === task.id);
  const scheduledMonth = task.scheduledDate ? task.scheduledDate.slice(0, 7) : null;
  const isStale = (link: typeof links[number]) => (!!scheduledMonth && link.month !== scheduledMonth) || link.categoryId !== task.expenseCategoryId || link.conceptId !== task.expenseConceptId || (link.spaceId || null) !== (task.financeSpaceId || null);
  const staleCounts = new Map<string, number>();
  for (const link of links) if (isStale(link)) staleCounts.set(link.month, (staleCounts.get(link.month) || 0) + 1);
  const linksPerMonth = new Map<string, number>();
  for (const link of links) linksPerMonth.set(link.month, (linksPerMonth.get(link.month) || 0) + 1);
  const spendForMonth = (month: string) => data.finance.taskSpendByMonth[`${task.id}|${month}`] || 0;
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(links.map((link) => {
    const uniqueMonthLink = linksPerMonth.get(link.month) === 1;
    const staleSingleLink = isStale(link) && staleCounts.get(link.month) === 1 && uniqueMonthLink;
    const closedTaskSingleLink = (task.done || task.archived) && uniqueMonthLink;
    const suggested = staleSingleLink || closedTaskSingleLink ? spendForMonth(link.month) : link.amountMinor;
    return [link.id, String(suggested / 100)];
  })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const proposed = (linkId: string) => Math.round((Number(amounts[linkId]) || 0) * 100);
  const totalProposed = links.reduce((sum, link) => sum + proposed(link.id), 0);
  const totalSpent = data.finance.taskSpend[task.id] || 0;
  const monthlyProposed = new Map<string, number>();
  for (const link of links) monthlyProposed.set(link.month, (monthlyProposed.get(link.month) || 0) + proposed(link.id));
  const taskSpendByMonth = Object.entries(data.finance.taskSpendByMonth).filter(([key]) => key.startsWith(`${task.id}|`)).map(([key, amount]) => [key.slice(task.id.length + 1), amount] as const);
  const monthValid = taskSpendByMonth.every(([month, amount]) => (monthlyProposed.get(month) || 0) >= amount);
  const proposedByBudget = new Map<string, number>();
  for (const link of links) proposedByBudget.set(link.budgetId, (proposedByBudget.get(link.budgetId) || 0) + proposed(link.id));
  const budgetValid = [...proposedByBudget].every(([budgetId, amount]) => {
    const budget = data.finance.budgetAllocations.find((item) => item.id === budgetId);
    const otherTaskPortions = data.finance.taskBudgetAllocations.filter((item) => item.budgetId === budgetId && item.taskId !== task.id).reduce((sum, item) => sum + item.amountMinor, 0);
    return !!budget && otherTaskPortions + amount <= budget.assignedMinor;
  });
  const totalValid = monthValid && budgetValid;
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError("");
    try { await act("finance.task_budget.adjust", { taskId: task.id, adjustments: links.map((link) => ({ allocationId: link.id, amountMinor: proposed(link.id) })) }); close(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudieron ajustar las asignaciones"); setSaving(false); }
  };
  return <Modal title="Revisar presupuesto de la tarea" onClose={close} wide><form className="form" onSubmit={submit}><div className="infoBox"><b>{task.title} · {scheduledMonth || "sin mes programado"}</b><span>Estimado original {task.estimatedExpenseMinor === null ? "—" : money(task.estimatedExpenseMinor)} · ejecutado confirmado {money(totalSpent)}</span><small>El estimado queda como referencia histórica. El ajuste reasigna cobertura dentro del presupuesto ya asignado; no aumenta el total de la partida ni cambia movimientos. Las porciones de otras tareas permanecen iguales.</small></div>{links.map((link) => { const budget = data.finance.budgetAllocations.find((item) => item.id === link.budgetId); const currentTotal = budget?.assignedMinor || 0; const otherTaskPortions = data.finance.taskBudgetAllocations.filter((item) => item.budgetId === link.budgetId && item.taskId !== task.id).reduce((sum, item) => sum + item.amountMinor, 0); const proposedForBudget = proposedByBudget.get(link.budgetId) || 0; const remainingUnlinked = Math.max(0, currentTotal - otherTaskPortions - proposedForBudget); const stale = isStale(link); return <div className="taskAllocationReview" key={link.id}><div><b>{link.month} · {budget?.concept || "Asignación"}</b><small>{money(link.amountMinor)} asignado a esta tarea · {money(spendForMonth(link.month))} ejecutado en ese mes{stale ? " · asignación anterior a la planificación actual" : ""}</small></div><label>Porción nueva RD$<input type="number" min="0" step="0.01" value={amounts[link.id]} onChange={(event) => setAmounts((current) => ({ ...current, [link.id]: event.target.value }))} /></label><div className="infoBox"><b>Presupuesto total sin cambios: {money(currentTotal)}</b><span>Otras tareas: {money(otherTaskPortions)} · remanente sin vincular: {money(remainingUnlinked)}</span></div></div>; })}<div className="infoBox"><b>Resumen propuesto</b><span>Porciones revisadas: {money(totalProposed)} · gasto confirmado: {money(totalSpent)} · estimado original: {task.estimatedExpenseMinor === null ? "—" : money(task.estimatedExpenseMinor)}.</span><small>{monthValid ? "La cobertura propuesta alcanza el gasto confirmado de cada mes." : "Hay meses cuya cobertura propuesta no alcanza el gasto confirmado, o el gasto no tiene una asignación en ese mes."} {budgetValid ? "El total de cada partida y las porciones de otras tareas se conservan." : "La porción excede lo ya asignado en una de las partidas. Amplía primero esa partida."}</small></div>{error && <div className="transferFormError" role="alert">{error}</div>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving || !totalValid}>{saving ? "Aplicando…" : "Confirmar estos ajustes"}</button></div></form></Modal>;
}

function TaskEditor({ value, data, close, save }: { value: { task?: Task; parentId?: string; scheduledDate?: string; returnTo?: string }; data: AppData; close: () => void; save: (payload: Record<string, unknown>) => Promise<void> }) {
  const t = value.task;
  const parentId = t?.parentId ?? value.parentId ?? null;
  const parentTask = parentId ? data.tasks.find((item) => item.id === parentId) : undefined;
  const directChildren = t ? data.tasks.filter((item) => item.parentId === t.id && !item.archived) : [];
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [f, setF] = useState({ title: t?.title || "", priority: t?.priority || "P", effort: t?.effort || "baja", description: t?.description || "", owner: t?.owner || "", areaId: t?.areaId || parentTask?.areaId || "", projectId: t?.projectId || parentTask?.projectId || "", startDate: t?.startDate || "", scheduledDate: t?.scheduledDate || value.scheduledDate || "", scheduledStartTime: t?.scheduledStartTime || "", scheduledEndTime: t?.scheduledEndTime || "", dueDate: t?.dueDate || "", estimate: t?.estimate?.toString() || "", estimatedExpense: t?.estimatedExpenseMinor == null ? "" : String(t.estimatedExpenseMinor / 100), expenseCategoryId: t?.expenseCategoryId || "", expenseConceptId: t?.expenseConceptId || "", financeSpaceId: t ? t.financeSpaceId || "" : parentTask?.financeSpaceId || data.finance.selectedSpaceId || data.finance.defaultSpaceId || "", risk: t?.risk || "", tags: t?.tags.join(", ") || "" });
  const change = (field: keyof typeof f, next: string) => { setFormError(""); setF((current) => ({ ...current, [field]: next })); };
  const latest = (...dates: string[]) => dates.filter(Boolean).sort().at(-1) || undefined;
  const earliest = (...dates: string[]) => dates.filter(Boolean).sort()[0] || undefined;
  const descendantsDates = directChildren.flatMap((child) => [child.startDate, child.scheduledDate, child.dueDate]);
  const startMin = parentTask?.startDate || undefined;
  const startMax = earliest(f.scheduledDate, f.dueDate, ...descendantsDates, parentTask?.scheduledDate || "", parentTask?.dueDate || "");
  const scheduledMin = latest(f.startDate, parentTask?.startDate || "", ...directChildren.flatMap((child) => [child.startDate, child.scheduledDate]));
  const scheduledMax = earliest(f.dueDate, parentTask?.scheduledDate || "", parentTask?.dueDate || "");
  const dueMin = latest(f.startDate, f.scheduledDate, parentTask?.startDate || "", ...descendantsDates);
  const dueMax = parentTask?.dueDate || undefined;
  const expenseCategories = data.finance.categories.filter((item) => item.kind === "expense");
  const relatedExpenseConcepts = data.finance.concepts.filter((concept) => concept.active && data.finance.conceptCategories.some((relation) => relation.active && relation.categoryId === f.expenseCategoryId && relation.conceptId === concept.id));
  const financialReady = data.finance.settings.schemaV18Ready === true;
  const financeOpen = data.financeLocked !== true;
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget).entries()); setSaving(true); setFormError(""); try { await save({ ...fields, parentId, tags: String(fields.tags || "").split(",").map((x) => x.trim()).filter(Boolean), ...(financialReady ? { estimatedExpenseMinor: f.estimatedExpense === "" ? null : Math.round(Number(f.estimatedExpense) * 100), ...(financeOpen ? { expenseCategoryId: f.expenseCategoryId || null, expenseConceptId: f.expenseConceptId || null, ...(data.finance.spaceSchemaReady && (f.estimatedExpense !== "" || !!t?.financeSpaceId) ? { financeSpaceId: f.financeSpaceId || null } : {}) } : {}) } : {}) }); } catch (error) { setFormError(error instanceof Error ? error.message : "No se pudo guardar la tarea"); } finally { setSaving(false); } };
  return <Modal title={t ? "Editar tarea" : value.parentId ? "Nueva subtarea" : "Nueva tarea"} onClose={close} wide><form className="form" onSubmit={submit}>
    <label>Nombre de la tarea*<input name="title" required autoFocus value={f.title} onChange={(e) => change("title", e.target.value)} /></label>
    <div className="formgrid"><label>Prioridad<select name="priority" value={f.priority} onChange={(e) => change("priority", e.target.value)}>{priorities.map((x) => <option key={x}>{x}</option>)}</select></label><label>Complejidad<select name="effort" value={f.effort} onChange={(e) => change("effort", e.target.value)}><option value="baja">Fácil</option><option value="media">Media</option><option value="alta">Compleja</option></select></label></div>
    <div className="formgrid"><label>Área<select name="areaId" value={f.areaId} onChange={(e) => change("areaId", e.target.value)}><option value="">Sin área</option>{data.areas.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label><label>Proyecto<select name="projectId" value={f.projectId} onChange={(e) => change("projectId", e.target.value)}><option value="">Sin proyecto</option>{data.projects.map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label></div>
    <label>Descripción<textarea name="description" value={f.description} onChange={(e) => change("description", e.target.value)} /></label>
    <div className="formgrid"><label>Inicio planificado<input name="startDate" type="date" min={startMin} max={startMax} value={f.startDate} onChange={(e) => change("startDate", e.target.value)} /></label><label>Fecha para hacerla<input name="scheduledDate" type="date" min={scheduledMin} max={scheduledMax} value={f.scheduledDate} onChange={(e) => change("scheduledDate", e.target.value)} /></label><label>Hora de inicio<input name="scheduledStartTime" type="time" value={f.scheduledStartTime} onChange={(e) => change("scheduledStartTime", e.target.value)} /></label><label>Hora final<input name="scheduledEndTime" type="time" min={f.scheduledStartTime || undefined} value={f.scheduledEndTime} onChange={(e) => change("scheduledEndTime", e.target.value)} /></label><label>Fecha límite<input name="dueDate" type="date" min={dueMin} max={dueMax} value={f.dueDate} onChange={(e) => change("dueDate", e.target.value)} /></label><label>Responsable<input name="owner" value={f.owner} onChange={(e) => change("owner", e.target.value)} /></label></div>
    <p className="taskDateGuidance">Las fechas de las subtareas deben quedar dentro del período de su tarea madre. Al ajustar una tarea madre, sus fechas también deben abarcar las fechas planificadas de sus subtareas.</p>
    <div className="formgrid"><label>Estimado operativo RD$<input name="estimate" type="number" min="0" step="0.01" value={f.estimate} onChange={(e) => change("estimate", e.target.value)} /></label><label>Etiquetas<input name="tags" value={f.tags} onChange={(e) => change("tags", e.target.value)} placeholder="hogar, compra, urgente" /></label></div>
    <section className="taskExpensePlanning"><div><h3>{financeOpen ? "Planificación financiera" : "Estimado de gasto"}</h3><p className="soft">{financeOpen ? "El estimado total se compara con los gastos confirmados vinculados a esta tarea." : "Puedes consultar y editar el estimado. La ejecución contable y su clasificación permanecen en Finanzas."}</p></div>{financialReady ? <><label>Estimado total de gasto RD$<input type="number" min="0" step="0.01" value={f.estimatedExpense} onChange={(e) => change("estimatedExpense", e.target.value)} placeholder="Sin estimado" /></label>{financeOpen ? <><div className="formgrid"><label>Partida<select value={f.expenseCategoryId} onChange={(e) => { const next=e.target.value; setF((current)=>({ ...current, expenseCategoryId:next, expenseConceptId:data.finance.conceptCategories.some((relation)=>relation.active&&relation.categoryId===next&&relation.conceptId===current.expenseConceptId)?current.expenseConceptId:"" })); }}><option value="">Por definir</option>{expenseCategories.map((item)=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Concepto<select value={f.expenseConceptId} onChange={(e) => change("expenseConceptId",e.target.value)}><option value="">Por definir</option>{relatedExpenseConcepts.map((item)=><option value={item.id} key={item.id}>{item.concept}</option>)}</select></label></div>{f.expenseCategoryId && !relatedExpenseConcepts.length && <p className="soft">Relaciona un concepto activo con esta partida desde Finanzas → Presupuesto → Gestionar conceptos.</p>}<div className="infoBox"><b>No se incorpora automáticamente al presupuesto</b><span>La previsión aparecerá en el mes de la tarea. Desde Finanzas → Presupuesto puedes incorporar manualmente una parte, elegir el mes y conservar el resto como pendiente.</span><small>Los movimientos confirmados vinculados a esta tarea no se editan al cambiar el estimado. El estimado no puede quedar por debajo del gasto real.</small></div></> : <small>El cambio del estimado conserva sin modificar la clasificación y las asignaciones contables existentes.</small>}</> : <div className="warningBox"><b>Planificación financiera no disponible todavía</b><span>Se habilitará al instalar el esquema v18 autorizado.</span></div>}</section>
    {financeOpen && financialReady && data.finance.spaceSchemaReady && (f.estimatedExpense !== "" || !!t?.financeSpaceId) && <label>Espacio financiero de esta previsión<select required={f.estimatedExpense !== ""} value={f.financeSpaceId} onChange={(e) => change("financeSpaceId", e.target.value)}><option value="">Selecciona un espacio</option>{data.finance.spaces.filter((space) => space.active).map((space) => <option value={space.id} key={space.id}>{space.name}</option>)}</select><small>Clasifica el gasto previsto de la tarea; no cambia la cuenta ni los movimientos.</small></label>}
    <label>Riesgo o bloqueo<textarea name="risk" value={f.risk} onChange={(e) => change("risk", e.target.value)} /></label>
    {formError && <p className="taskDateFormError" role="alert">{formError}</p>}<div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar tarea"}</button></div>
  </form></Modal>;
}

function CompleteTask({ value, data, close, save }: { value: Task; data: AppData; close: () => void; save: (date: string) => Promise<void> }) {
  const earliest = latestChildCompletionDate(value.id, data.tasks);
  const created = value.createdAt?.slice(0, 10) || "";
  const minDate = [created, earliest].filter(Boolean).sort().at(-1) || "";
  const [date, setDate] = useState([localToday(), minDate].sort().at(-1) || localToday());
  return <Modal title="Marcar como hecha" onClose={close}><form className="form" onSubmit={(e) => { e.preventDefault(); save(date); }}><p className="soft">Indica cuándo completaste “{value.title}”. La fecha no puede ser anterior a su creación ni a la finalización de sus subtareas.</p><label>Fecha de finalización<input required type="date" min={minDate} max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} /></label><div className="formActions"><button type="button" onClick={close}>Cancelar</button><button className="primary">Confirmar</button></div></form></Modal>;
}
