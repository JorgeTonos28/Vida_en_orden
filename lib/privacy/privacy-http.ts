import { isSuspendedDatabase } from "../maintenance/write-suspension.ts";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { authenticateMcpRequest, McpAuthenticationError, type McpOwnerPolicy } from "../mcp/auth.ts";
import { decodeBase64url } from "../mcp/plans/approval.ts";
import { readBoundedJson } from "../mcp/plans/limits.ts";
import { PlanError } from "../mcp/plans/types.ts";
import { MCP_SCHEMA_MANIFEST, MCP_SCHEMA_PREFIX_DIGESTS } from "../mcp/schema/manifest.generated.ts";

const csrfCookie = "__Host-veo-privacy-csrf";
const deviceCookie = "__Host-veo-privacy-device";
const appCookie = "__Host-veo-privacy-app";
const financeCookie = "__Host-veo-privacy-finance";
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const prePrivacySchema = { version: 21, digest: "98dab0a324a2ffbcc027b7b9f04fca8333b5c4a90b8816c6bbb2cbbba7b5277f" };
const challengeAction = z.object({ action: z.literal("challenge"), purpose: z.enum(["unlock_app", "unlock_finance", "settings"]) }).strict();
const unlockAction = z.object({ action: z.literal("unlock"), level: z.enum(["app", "finance"]), challenge: tokenSchema, proof: z.record(z.string(), z.unknown()) }).strict();
const lockAction = z.object({ action: z.literal("lock"), level: z.enum(["app", "finance"]) }).strict();
const settingPatch = z.object({
  appLockEnabled: z.boolean().optional(), financeLockEnabled: z.boolean().optional(),
  appIdleMinutes: z.number().int().min(1).max(60).optional(), financeIdleMinutes: z.number().int().min(1).max(60).optional(),
  appLockOnBackground: z.boolean().optional(), financeLockOnBackground: z.boolean().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "empty_settings");
const saveSettingsAction = z.object({ action: z.literal("save_settings"), challenge: tokenSchema, proof: z.record(z.string(), z.unknown()), settings: settingPatch }).strict();
const registrationOptionsAction = z.object({ action: z.literal("authenticator_registration_options"), nickname: z.string().trim().min(1).max(48) }).strict();
const registerAuthenticatorAction = z.object({ action: z.literal("authenticator_add"), identityChallenge: tokenSchema.optional(), registrationChallenge: tokenSchema, identityProof: z.record(z.string(), z.unknown()).optional(), registration: z.record(z.string(), z.unknown()), nickname: z.string().trim().min(1).max(48) }).strict().refine(value => Boolean(value.identityChallenge) === Boolean(value.identityProof), "identity_proof_mismatch");
const revokeAuthenticatorAction = z.object({ action: z.literal("authenticator_revoke"), challenge: tokenSchema, proof: z.record(z.string(), z.unknown()), credentialId: z.string().regex(/^[A-Za-z0-9_-]+$/).max(2048) }).strict();
const generateRecoveryCodesAction = z.object({ action: z.literal("recovery_codes_generate"), challenge: tokenSchema, proof: z.record(z.string(), z.unknown()) }).strict();
const recoveryRegistrationOptionsAction = z.object({ action: z.literal("recovery_registration_options"), recoveryCode: tokenSchema }).strict();
const recoveryAuthenticatorAction = z.object({ action: z.literal("authenticator_add_recovery"), registrationChallenge: tokenSchema, recoveryCode: tokenSchema, registration: z.record(z.string(), z.unknown()), nickname: z.string().trim().min(1).max(48) }).strict();
const actionSchema = z.discriminatedUnion("action", [challengeAction, unlockAction, lockAction, saveSettingsAction, registrationOptionsAction, registerAuthenticatorAction, revokeAuthenticatorAction, generateRecoveryCodesAction, recoveryRegistrationOptionsAction, recoveryAuthenticatorAction]);

type PrivacyLevel = "app" | "finance";
type Purpose = "unlock_app" | "unlock_finance" | "settings" | "authenticator_add";
type Credential = { ownerId: string; id: string; publicKey: string; signCount: number; managed: boolean };
type PrivacySettings = {
  appLockEnabled: boolean; financeLockEnabled: boolean; appIdleMinutes: number; financeIdleMinutes: number;
  appLockOnBackground: boolean; financeLockOnBackground: boolean;
};
export type PrivacyIdentity = { userId: string; email: string; fullName: string | null };
export type Dependencies = { database: D1Database; ownerPolicy: McpOwnerPolicy; origin: string; now?: () => number; resolveIdentity?: (request: Request) => Promise<PrivacyIdentity>; recoveryUnlockOnly?: boolean };
type Device = { deviceHash: string; rawToken: string | null; appLocked: boolean; financeLocked: boolean };

const defaultSettings: PrivacySettings = { appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false };
const noStore = { "cache-control": "private, no-store, max-age=0", pragma: "no-cache", vary: "Cookie", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" };
const randomToken = () => { const value = crypto.getRandomValues(new Uint8Array(32)); let binary = ""; for (const byte of value) binary += String.fromCharCode(byte); return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); };
async function hashToken(value: string) { const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""); }
function cookieValue(request: Request, name: string) {
  const matches = (request.headers.get("cookie") || "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}
function cookie(name: string, value: string, maxAge: number, httpOnly = true) { return `${name}=${value}; Path=/; Secure; SameSite=Strict; Max-Age=${maxAge}${httpOnly ? "; HttpOnly" : ""}`; }
function json(value: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers(noStore); headers.set("content-type", "application/json; charset=utf-8");
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(JSON.stringify(value), { status, headers });
}
function errorResponse(error: unknown) {
  if (error instanceof McpAuthenticationError) return json({ error: error.code, message: error.message }, error.status);
  if (error instanceof PlanError) return json({ error: error.code, message: error.message }, error.status);
  return json({ error: "privacy_unavailable", message: "No fue posible comprobar el estado de privacidad." }, 503);
}
function settingsFromRow(row: Record<string, unknown> | null): PrivacySettings {
  if (!row) return { ...defaultSettings };
  const appLockEnabled = Number(row.app_lock_enabled);
  const financeLockEnabled = Number(row.finance_lock_enabled);
  const appIdleMinutes = Number(row.app_idle_minutes);
  const financeIdleMinutes = Number(row.finance_idle_minutes);
  const appLockOnBackground = Number(row.app_lock_on_background);
  const financeLockOnBackground = Number(row.finance_lock_on_background);
  if (![appLockEnabled, financeLockEnabled, appLockOnBackground, financeLockOnBackground].every(value => value === 0 || value === 1)
    || !Number.isInteger(appIdleMinutes) || appIdleMinutes < 1 || appIdleMinutes > 60
    || !Number.isInteger(financeIdleMinutes) || financeIdleMinutes < 1 || financeIdleMinutes > 60) {
    throw new PlanError("privacy_settings_corrupt", "La configuración de privacidad no pasó sus controles de integridad.", 503);
  }
  return {
    appLockEnabled: appLockEnabled === 1, financeLockEnabled: financeLockEnabled === 1,
    appIdleMinutes, financeIdleMinutes,
    appLockOnBackground: appLockOnBackground === 1, financeLockOnBackground: financeLockOnBackground === 1,
  };
}
async function readSettings(database: D1Database, ownerId: string): Promise<PrivacySettings> {
  const row = await database.prepare("SELECT * FROM privacy_settings WHERE owner_id=?").bind(ownerId).first<Record<string, unknown>>();
  return settingsFromRow(row);
}
async function privacySchemaReady(database: D1Database): Promise<boolean> {
  let marker: { manifest_version: number; manifest_digest: string } | null;
  try {
    marker = await database.prepare("SELECT manifest_version,manifest_digest FROM mcp_schema_installation WHERE id=1").first<{ manifest_version: number; manifest_digest: string }>();
  } catch {
    throw new PlanError("privacy_schema_unavailable", "No fue posible verificar el esquema de privacidad.", 503);
  }
  if (!marker || !Number.isInteger(Number(marker.manifest_version)) || typeof marker.manifest_digest !== "string") {
    throw new PlanError("privacy_schema_unavailable", "No fue posible verificar el esquema de privacidad.", 503);
  }
  if (Number(marker.manifest_version) === prePrivacySchema.version && marker.manifest_digest === prePrivacySchema.digest) return false;
  const version = Number(marker.manifest_version);
  const expectedDigest = (MCP_SCHEMA_PREFIX_DIGESTS as unknown as Record<number, string>)[version];
  if (version < 25 || version > MCP_SCHEMA_MANIFEST.version || !expectedDigest || marker.manifest_digest !== expectedDigest) {
    throw new PlanError("privacy_schema_incompatible", "El esquema está en una transición no admitida; la privacidad permanece cerrada.", 503);
  }
  const requiredColumns: Record<string, string> = {
    privacy_authenticators: "id,owner_id,credential_id,public_key,sign_count,nickname,created_at,last_used_at,revoked_at",
    privacy_challenges: "challenge,owner_id,device_hash,purpose,origin,created_at,expires_at,used",
    privacy_devices: "device_hash,owner_id,app_locked,finance_locked,created_at,last_seen_at",
    privacy_sessions: "session_hash,challenge,owner_id,device_hash,level,parent_session_hash,created_at,expires_at,last_activity_at,revoked_at",
    privacy_settings: "owner_id,app_lock_enabled,finance_lock_enabled,app_idle_minutes,finance_idle_minutes,app_lock_on_background,finance_lock_on_background,updated_at",
    privacy_recovery_codes: "id,owner_id,code_hash,created_at,used_at",
    privacy_recovery_generations: "id,owner_id,challenge,generated_at",
  };
  try {
    await Promise.all(Object.entries(requiredColumns).map(([table, columns]) =>
      database.prepare(`SELECT ${columns} FROM ${table} LIMIT 0`).all(),
    ));
  } catch {
    throw new PlanError("privacy_schema_incompatible", "Faltan tablas o columnas requeridas para aplicar privacidad.", 503);
  }
  return true;
}
function requireSecureOrigin(request: Request, expectedOrigin: string, requireOriginHeader: boolean) {
  let expected: URL;
  try { expected = new URL(expectedOrigin); } catch { throw new PlanError("privacy_unavailable", "La política de origen no está configurada.", 503); }
  if (expected.protocol !== "https:" || expected.origin !== expectedOrigin || new URL(request.url).origin !== expectedOrigin) throw new PlanError("origin_mismatch", "Origen de privacidad no autorizado.", 403);
  if (requireOriginHeader && request.headers.get("origin") !== expectedOrigin) throw new PlanError("origin_mismatch", "Origen de privacidad no autorizado.", 403);
}
export function requirePrivacyCsrf(request: Request) {
  const c = cookieValue(request, csrfCookie);
  if (!tokenSchema.safeParse(c).success || request.headers.get("x-veo-csrf") !== c || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new PlanError("csrf_failed", "La sesión de privacidad debe iniciarse en este Site.", 403);
}
async function credentialsFor(database: D1Database, ownerId: string): Promise<Credential[]> {
  const dynamic = await database.prepare("SELECT credential_id,public_key,sign_count FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL ORDER BY created_at").bind(ownerId).all<{ credential_id: string; public_key: string; sign_count: number }>();
  const credentials = dynamic.results.map(value => ({ ownerId, id: String(value.credential_id), publicKey: String(value.public_key), signCount: Number(value.sign_count) || 0, managed: true }));
  if (new Set(credentials.map(value => value.id)).size !== credentials.length) throw new PlanError("credential_unavailable", "Hay autenticadores duplicados en la configuración segura.", 503);
  return credentials;
}
async function recoveryCodesRemaining(database: D1Database, ownerId: string): Promise<number> {
  const row = await database.prepare("SELECT COUNT(*) AS total FROM privacy_recovery_codes WHERE owner_id=? AND used_at IS NULL").bind(ownerId).first<{ total: number }>();
  return Number(row?.total || 0);
}
async function priorDeviceLocks(database: D1Database, ownerId: string) {
  const row = await database.prepare("SELECT MAX(app_locked) AS app_locked,MAX(finance_locked) AS finance_locked FROM privacy_devices WHERE owner_id=?").bind(ownerId).first<{ app_locked: number | null; finance_locked: number | null }>();
  return { appLocked: Number(row?.app_locked || 0) === 1, financeLocked: Number(row?.finance_locked || 0) === 1 };
}
function recoveryIsReady(credentialCount: number, recoveryCodeCount: number) {
  return credentialCount >= 2 && recoveryCodeCount > 0;
}
async function deviceFor(request: Request, database: D1Database, ownerId: string, settings: PrivacySettings, now: number, allowCreate: boolean, touchLastSeen = true): Promise<{ device: Device | null; setCookie?: string }> {
  const raw = cookieValue(request, deviceCookie);
  if (tokenSchema.safeParse(raw).success) {
    const deviceHash = await hashToken(raw);
    const row = await database.prepare("SELECT app_locked,finance_locked FROM privacy_devices WHERE device_hash=? AND owner_id=?").bind(deviceHash, ownerId).first<{ app_locked: number; finance_locked: number }>();
    if (row) {
      if (touchLastSeen) await database.prepare("UPDATE privacy_devices SET last_seen_at=? WHERE device_hash=? AND owner_id=?").bind(now, deviceHash, ownerId).run();
      return { device: { deviceHash, rawToken: raw, appLocked: Number(row.app_locked) === 1, financeLocked: Number(row.finance_locked) === 1 } };
    }
  }
  if (!allowCreate) return { device: null };
  const priorLocks = await priorDeviceLocks(database, ownerId);
  const appLocked = settings.appLockEnabled || priorLocks.appLocked;
  const financeLocked = settings.financeLockEnabled || priorLocks.financeLocked;
  const rawToken = randomToken(); const deviceHash = await hashToken(rawToken);
  await database.prepare("INSERT INTO privacy_devices(device_hash,owner_id,app_locked,finance_locked,created_at,last_seen_at) VALUES(?,?,?,?,?,?)")
    .bind(deviceHash, ownerId, Number(appLocked), Number(financeLocked), now, now).run();
  return { device: { deviceHash, rawToken, appLocked, financeLocked }, setCookie: cookie(deviceCookie, rawToken, 31_536_000) };
}
type ValidSession = { token: string; hash: string };
async function findSession(request: Request, database: D1Database, ownerId: string, deviceHash: string, level: PrivacyLevel, idleMinutes: number, now: number, parentHash?: string | null, touchActivity = true): Promise<ValidSession | null> {
  const raw = cookieValue(request, level === "app" ? appCookie : financeCookie);
  if (!tokenSchema.safeParse(raw).success) return null;
  const hash = await hashToken(raw);
  const row = await database.prepare("SELECT parent_session_hash,created_at,expires_at,last_activity_at,revoked_at FROM privacy_sessions WHERE session_hash=? AND owner_id=? AND device_hash=? AND level=?")
    .bind(hash, ownerId, deviceHash, level).first<{ parent_session_hash: string | null; created_at: number; expires_at: number; last_activity_at: number; revoked_at: number | null }>();
  if (!row || row.revoked_at !== null || Number(row.expires_at) <= now || Number(row.created_at) + 28_800_000 <= now || Number(row.last_activity_at) <= now - idleMinutes * 60_000) return null;
  if (level === "finance" && (row.parent_session_hash || null) !== (parentHash || null)) return null;
  if (touchActivity && now - Number(row.last_activity_at) >= 30_000) await database.prepare("UPDATE privacy_sessions SET last_activity_at=? WHERE session_hash=? AND revoked_at IS NULL").bind(now, hash).run();
  return { token: raw, hash };
}
type Access = { settings: PrivacySettings; appUnlocked: boolean; financeUnlocked: boolean; device: Device | null; appSession: ValidSession | null; financeSession: ValidSession | null; setCookie?: string };
export async function privacyAccess(request: Request, database: D1Database, options: { ownerPolicy: McpOwnerPolicy; origin: string; now?: number; scopeId?: string; readOnly?: boolean }): Promise<Access> {
  requireSecureOrigin(request, options.origin, false);
  const ownerId = options.scopeId || authenticateMcpRequest(request, options.ownerPolicy).userId;
  if (!await privacySchemaReady(database)) return { settings: { ...defaultSettings }, appUnlocked: true, financeUnlocked: true, device: null, appSession: null, financeSession: null };
  const now = options.now ?? Date.now();
  const readOnly = options.readOnly || isSuspendedDatabase(database);
  const settings = await readSettings(database, ownerId);
  const { device, setCookie } = await deviceFor(request, database, ownerId, settings, now, false, !readOnly);
  if (!device) {
    const priorLocks = await priorDeviceLocks(database, ownerId);
    const appUnlocked = !(settings.appLockEnabled || priorLocks.appLocked);
    const financeUnlocked = appUnlocked && !(settings.financeLockEnabled || priorLocks.financeLocked);
    return { settings, appUnlocked, financeUnlocked, device: null, appSession: null, financeSession: null };
  }
  const appRequired = settings.appLockEnabled || device.appLocked;
  const appSession = appRequired ? await findSession(request, database, ownerId, device.deviceHash, "app", settings.appIdleMinutes, now, undefined, !readOnly) : null;
  const appUnlocked = !appRequired || !!appSession;
  const financeRequired = settings.financeLockEnabled || device.financeLocked;
  const financeSession = financeRequired && appUnlocked ? await findSession(request, database, ownerId, device.deviceHash, "finance", settings.financeIdleMinutes, now, settings.appLockEnabled || device.appLocked ? appSession?.hash : null, !readOnly) : null;
  const financeUnlocked = appUnlocked && (!financeRequired || !!financeSession);
  return { settings, appUnlocked, financeUnlocked, device, appSession, financeSession, setCookie };
}
async function touchSession(request: Request, database: D1Database, ownerId: string, settings: PrivacySettings, device: Device, level: PrivacyLevel, now: number): Promise<ValidSession | null> {
  const requires = level === "app" ? settings.appLockEnabled || device.appLocked : settings.financeLockEnabled || device.financeLocked;
  if (!requires) return null;
  const parent = level === "finance" && (settings.appLockEnabled || device.appLocked)
    ? await findSession(request, database, ownerId, device.deviceHash, "app", settings.appIdleMinutes, now)
    : null;
  if (level === "finance" && (settings.appLockEnabled || device.appLocked) && !parent) throw new PlanError("app_locked", "Desbloquea la aplicación antes de Finanzas.", 423);
  const session = await findSession(request, database, ownerId, device.deviceHash, level, level === "app" ? settings.appIdleMinutes : settings.financeIdleMinutes, now, parent?.hash || null);
  if (!session) throw new PlanError(level === "app" ? "app_locked" : "finance_locked", level === "app" ? "La aplicación está bloqueada." : "Finanzas está bloqueada.", 423);
  return session;
}
async function verifyAssertionUnchecked(database: D1Database, credentials: Credential[], proof: unknown, challenge: string, origin: string, now: number) {
  if (!proof || typeof proof !== "object" || JSON.stringify(proof).length > 16 * 1024) throw new PlanError("invalid_assertion", "La verificación no fue válida.", 403);
  const response = JSON.parse(JSON.stringify(proof)) as AuthenticationResponseJSON;
  const credential = credentials.find(item => item.id === response.id);
  if (!credential) throw new PlanError("invalid_assertion", "El autenticador no está autorizado para este propietario.", 403);
  let verified;
  try {
    const url = new URL(origin);
    verified = await verifyAuthenticationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: url.hostname, credential: { id: credential.id, publicKey: decodeBase64url(credential.publicKey), counter: credential.signCount }, requireUserVerification: true });
  } catch { throw new PlanError("invalid_assertion", "No se verificó el autenticador del propietario.", 403); }
  if (!verified.verified || !verified.authenticationInfo.userVerified) throw new PlanError("invalid_assertion", "Se requiere verificación del usuario.", 403);
  if (credential.managed) {
    const changed = await database.prepare("UPDATE privacy_authenticators SET last_used_at=?,sign_count=? WHERE owner_id=? AND credential_id=? AND revoked_at IS NULL AND sign_count=?")
      .bind(now, Number(verified.authenticationInfo.newCounter), credential.ownerId, credential.id, credential.signCount).run();
    if (Number(changed.meta?.changes || 0) !== 1) throw new PlanError("authenticator_replayed", "La verificación del autenticador ya fue utilizada.", 409);
  }
  return credential.id;
}
async function verifyAssertion(database: D1Database, credentials: Credential[], proof: unknown, challenge: string, origin: string, now: number) {
  try { return await verifyAssertionUnchecked(database, credentials, proof, challenge, origin, now); }
  catch (error) {
    try { await database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND used=0").bind(challenge).run(); } catch { /* The primary verification error stays generic. */ }
    throw error;
  }
}
async function loadChallenge(database: D1Database, challenge: string, ownerId: string, deviceHash: string, purpose: Purpose, origin: string, now: number) {
  const row = await database.prepare("SELECT challenge FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose=? AND origin=? AND expires_at>? AND used=0")
    .bind(challenge, ownerId, deviceHash, purpose, origin, now).first<{ challenge: string }>();
  if (!row) throw new PlanError("challenge_expired", "La solicitud de verificación venció o ya se usó.", 403);
  return row.challenge;
}
function encodeBase64url(value: Uint8Array) {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function storeChallenges(database: D1Database, ownerId: string, deviceHash: string, origin: string, now: number, challenges: Array<{ challenge: string; purpose: Purpose }>) {
  const recent = await database.prepare("SELECT COUNT(*) AS total FROM privacy_challenges WHERE owner_id=? AND device_hash=? AND created_at>? ").bind(ownerId, deviceHash, now - 300_000).first<{ total: number }>();
  if (Number(recent?.total || 0) + challenges.length > 20) throw new PlanError("challenge_rate_limited", "Se alcanzó el límite temporal de solicitudes de verificación. Intenta de nuevo en unos minutos.", 429);
  const results = await database.batch([
    database.prepare("DELETE FROM privacy_challenges WHERE owner_id=? AND (expires_at<=? OR used=1)").bind(ownerId, now),
    database.prepare("DELETE FROM privacy_challenges WHERE owner_id=? AND device_hash=? AND challenge IN (SELECT challenge FROM privacy_challenges WHERE owner_id=? AND device_hash=? ORDER BY created_at DESC LIMIT -1 OFFSET 20)").bind(ownerId, deviceHash, ownerId, deviceHash),
    ...challenges.map(item => database.prepare("INSERT INTO privacy_challenges(challenge,owner_id,device_hash,purpose,origin,created_at,expires_at,used) SELECT ?,?,?,?,?,?,?,0 WHERE (SELECT COUNT(*) FROM privacy_challenges WHERE owner_id=? AND device_hash=? AND created_at>?)<?").bind(item.challenge, ownerId, deviceHash, item.purpose, origin, now, now + 120_000, ownerId, deviceHash, now - 300_000, 20)),
  ]);
  if (results.slice(2).some(result => Number(result?.meta?.changes || 0) !== 1)) throw new PlanError("challenge_rate_limited", "Se alcanzó el límite temporal de solicitudes de verificación. Intenta de nuevo en unos minutos.", 429);
}
function settingsValues(settings: PrivacySettings, ownerId: string, now: number) {
  return [ownerId, Number(settings.appLockEnabled), Number(settings.financeLockEnabled), settings.appIdleMinutes, settings.financeIdleMinutes, Number(settings.appLockOnBackground), Number(settings.financeLockOnBackground), now] as const;
}

export async function handlePrivacyRequest(request: Request, dependencies: Dependencies) {
  try {
    const method = request.method;
    if (method !== "GET" && method !== "POST") return json({ error: "method_not_allowed" }, 405);
    requireSecureOrigin(request, dependencies.origin, method === "POST");
    const actor = dependencies.resolveIdentity ? await dependencies.resolveIdentity(request) : authenticateMcpRequest(request, dependencies.ownerPolicy);
    const now = dependencies.now?.() ?? Date.now();
    if (method === "GET") {
      if (!await privacySchemaReady(dependencies.database)) {
        const currentCsrf = cookieValue(request, csrfCookie);
        const csrfToken = tokenSchema.safeParse(currentCsrf).success ? currentCsrf : randomToken();
        return json({ settings: { ...defaultSettings }, appUnlocked: true, financeUnlocked: true, appLocked: false, financeLocked: false, credentialCount: 0, privacyReady: false, schemaReady: false, recoveryCodesRemaining: 0, authenticators: [], csrfToken }, 200, [cookie(csrfCookie, csrfToken, 600)]);
      }
      const [settings, authenticatorRows, recovery] = await Promise.all([
        readSettings(dependencies.database, actor.userId),
        dependencies.database.prepare("SELECT credential_id,nickname,created_at,last_used_at FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL ORDER BY created_at").bind(actor.userId).all<{ credential_id: string; nickname: string; created_at: number; last_used_at: number | null }>(),
        dependencies.database.prepare("SELECT COUNT(*) AS total FROM privacy_recovery_codes WHERE owner_id=? AND used_at IS NULL").bind(actor.userId).first<{ total: number }>(),
      ]);
      if (new Set(authenticatorRows.results.map(value => String(value.credential_id))).size !== authenticatorRows.results.length)
        throw new PlanError("credential_unavailable", "Hay autenticadores duplicados en la configuración segura.", 503);
      const currentCsrf = cookieValue(request, csrfCookie);
      const csrfToken = tokenSchema.safeParse(currentCsrf).success ? currentCsrf : randomToken();
      const suspended = isSuspendedDatabase(dependencies.database);
      const touch = !suspended && !dependencies.recoveryUnlockOnly;
      const { device, setCookie } = await deviceFor(request, dependencies.database, actor.userId, settings, now, !suspended, touch);
      if (!device && suspended) {
        const locks = await priorDeviceLocks(dependencies.database, actor.userId);
        const appUnlocked = !(settings.appLockEnabled || locks.appLocked);
        const financeUnlocked = appUnlocked && !(settings.financeLockEnabled || locks.financeLocked);
        return json({ settings, appUnlocked, financeUnlocked, appLocked: !appUnlocked, financeLocked: !financeUnlocked,
          credentialCount: authenticatorRows.results.length, privacyReady: authenticatorRows.results.length > 0,
          schemaReady: true, recoveryCodesRemaining: Number(recovery?.total || 0), authenticators: [],
          csrfToken, writesSuspended: true }, 200, [cookie(csrfCookie, csrfToken, 600)]);
      }
      if (!device) throw new PlanError("privacy_unavailable", "No se pudo preparar el dispositivo.", 503);
      const requestWithDevice = new Request(request.url, { method: "GET", headers: new Headers(request.headers) });
      if (!cookieValue(requestWithDevice, deviceCookie)) requestWithDevice.headers.set("cookie", `${request.headers.get("cookie") || ""}; ${deviceCookie}=${device.rawToken}`);
      const appSession = settings.appLockEnabled || device.appLocked ? await findSession(requestWithDevice, dependencies.database, actor.userId, device.deviceHash, "app", settings.appIdleMinutes, now, undefined, touch) : null;
      const appUnlocked = !(settings.appLockEnabled || device.appLocked) || !!appSession;
      const financeRequired = settings.financeLockEnabled || device.financeLocked;
      const financeSession = financeRequired && appUnlocked ? await findSession(requestWithDevice, dependencies.database, actor.userId, device.deviceHash, "finance", settings.financeIdleMinutes, now, settings.appLockEnabled || device.appLocked ? appSession?.hash : null, touch) : null;
      const financeUnlocked = appUnlocked && (!financeRequired || !!financeSession);
      return json({ settings, appUnlocked, financeUnlocked, appLocked: !appUnlocked, financeLocked: !financeUnlocked, credentialCount: authenticatorRows.results.length, privacyReady: authenticatorRows.results.length > 0, schemaReady: true, recoveryCodesRemaining: Number(recovery?.total || 0), authenticators: authenticatorRows.results.map(value => ({ credentialId: String(value.credential_id), nickname: String(value.nickname), createdAt: Number(value.created_at), lastUsedAt: value.last_used_at === null ? null : Number(value.last_used_at) })), csrfToken }, 200, [cookie(csrfCookie, csrfToken, 600), ...(setCookie ? [setCookie] : [])]);
    }
    if (!await privacySchemaReady(dependencies.database)) throw new PlanError("privacy_schema_required", "La configuración de privacidad estará disponible después de instalar el esquema aprobado.", 503);
    requirePrivacyCsrf(request);
    const parsed = actionSchema.safeParse(await readBoundedJson(request));
    if (!parsed.success) throw new PlanError("invalid_input", "Acción de privacidad inválida.", 400);
    if (dependencies.recoveryUnlockOnly && !(parsed.data.action === "unlock" || parsed.data.action === "lock"
      || (parsed.data.action === "challenge" && ["unlock_app", "unlock_finance"].includes(parsed.data.purpose)))) {
      throw new PlanError("writes_suspended", "Durante la recuperación solo se permite desbloquear o bloquear con WebAuthn.", 503);
    }
    const settings = await readSettings(dependencies.database, actor.userId);
    const { device } = await deviceFor(request, dependencies.database, actor.userId, settings, now, false);
    if (!device) throw new PlanError("device_required", "Actualiza el estado de privacidad antes de continuar.", 409);
    if (parsed.data.action === "challenge") {
      const purpose = parsed.data.purpose;
      if (purpose === "unlock_finance") {
        const appRequired = settings.appLockEnabled || device.appLocked;
        if (appRequired && !await findSession(request, dependencies.database, actor.userId, device.deviceHash, "app", settings.appIdleMinutes, now)) throw new PlanError("app_locked", "Desbloquea la aplicación antes de Finanzas.", 423);
      }
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      if (!credentials.length) throw new PlanError("credential_required", "No hay un autenticador WebAuthn confiable configurado.", 503);
      const publicKey = await generateAuthenticationOptions({ rpID: new URL(dependencies.origin).hostname, allowCredentials: credentials.map(value => ({ id: value.id })), userVerification: "required", timeout: 60_000 });
      await storeChallenges(dependencies.database, actor.userId, device.deviceHash, dependencies.origin, now, [{ challenge: publicKey.challenge, purpose }]);
      return json({ publicKey, challenge: publicKey.challenge, purpose }, 200);
    }
    if (parsed.data.action === "lock") {
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      const recoveryCodes = await recoveryCodesRemaining(dependencies.database, actor.userId);
      if (!recoveryIsReady(credentials.length, recoveryCodes)) throw new PlanError("recovery_required", "Antes de bloquear, registra dos passkeys y genera códigos de recuperación de un solo uso.", 409);
      if (parsed.data.level === "app") {
        await dependencies.database.batch([
          dependencies.database.prepare("UPDATE privacy_devices SET app_locked=1,finance_locked=1,last_seen_at=? WHERE device_hash=? AND owner_id=?").bind(now, device.deviceHash, actor.userId),
          dependencies.database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE device_hash=? AND owner_id=? AND revoked_at IS NULL").bind(now, device.deviceHash, actor.userId),
        ]);
        return json({ locked: "app", appLocked: true, financeLocked: true }, 200, [cookie(appCookie, "", 0), cookie(financeCookie, "", 0)]);
      }
      await dependencies.database.batch([
        dependencies.database.prepare("UPDATE privacy_devices SET finance_locked=1,last_seen_at=? WHERE device_hash=? AND owner_id=?").bind(now, device.deviceHash, actor.userId),
        dependencies.database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE device_hash=? AND owner_id=? AND level='finance' AND revoked_at IS NULL").bind(now, device.deviceHash, actor.userId),
      ]);
      return json({ locked: "finance", appLocked: false, financeLocked: true }, 200, [cookie(financeCookie, "", 0)]);
    }
    if (parsed.data.action === "unlock") {
      const level = parsed.data.level;
      const purpose: Purpose = level === "app" ? "unlock_app" : "unlock_finance";
      const challenge = await loadChallenge(dependencies.database, parsed.data.challenge, actor.userId, device.deviceHash, purpose, dependencies.origin, now);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      const credentialId = await verifyAssertion(dependencies.database, credentials, parsed.data.proof, challenge, dependencies.origin, now);
      const appRequired = settings.appLockEnabled || device.appLocked;
      const parent = level === "finance" && appRequired ? await findSession(request, dependencies.database, actor.userId, device.deviceHash, "app", settings.appIdleMinutes, now) : null;
      if (level === "finance" && appRequired && !parent) throw new PlanError("app_locked", "Desbloquea la aplicación antes de Finanzas.", 423);
      const rawSession = randomToken(); const sessionHash = await hashToken(rawSession); const parentHash = parent?.hash || null;
      const results = await dependencies.database.batch([
        dependencies.database.prepare("INSERT INTO privacy_sessions(session_hash,challenge,owner_id,device_hash,level,parent_session_hash,created_at,expires_at,last_activity_at,revoked_at) SELECT ?,?,?,?,?,?,?,?, ?,NULL WHERE EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose=? AND origin=? AND expires_at>? AND used=0)")
          .bind(sessionHash, challenge, actor.userId, device.deviceHash, level, parentHash, now, now + 28_800_000, now, challenge, actor.userId, device.deviceHash, purpose, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose=? AND origin=? AND expires_at>? AND used=0").bind(challenge, actor.userId, device.deviceHash, purpose, dependencies.origin, now),
        level === "app"
          ? dependencies.database.prepare("UPDATE privacy_devices SET app_locked=0,finance_locked=CASE WHEN ?=0 THEN 0 ELSE finance_locked END,last_seen_at=? WHERE device_hash=? AND owner_id=? AND EXISTS(SELECT 1 FROM privacy_sessions WHERE session_hash=? AND challenge=?)").bind(Number(settings.financeLockEnabled), now, device.deviceHash, actor.userId, sessionHash, challenge)
          : dependencies.database.prepare("UPDATE privacy_devices SET finance_locked=0,last_seen_at=? WHERE device_hash=? AND owner_id=? AND EXISTS(SELECT 1 FROM privacy_sessions WHERE session_hash=? AND challenge=?)").bind(now, device.deviceHash, actor.userId, sessionHash, challenge),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1 || Number(results[2]?.meta?.changes || 0) !== 1) throw new PlanError("challenge_replayed", "La verificación ya fue utilizada.", 409);
      return json({ unlocked: level, credentialId, appUnlocked: level === "app" || !(settings.appLockEnabled || device.appLocked), financeUnlocked: level === "finance" ? true : !settings.financeLockEnabled && !device.financeLocked }, 200, [cookie(level === "app" ? appCookie : financeCookie, rawSession, 28_800)]);
    }
    if (parsed.data.action === "recovery_codes_generate") {
      const challenge = await loadChallenge(dependencies.database, parsed.data.challenge, actor.userId, device.deviceHash, "settings", dependencies.origin, now);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      if (!credentials.length) throw new PlanError("credential_required", "Se requiere una passkey vigente para generar códigos de recuperación.", 409);
      await verifyAssertion(dependencies.database, credentials, parsed.data.proof, challenge, dependencies.origin, now);
      const generationId = crypto.randomUUID();
      const recoveryCodes = Array.from({ length: 10 }, () => randomToken());
      const results = await dependencies.database.batch([
        dependencies.database.prepare("INSERT INTO privacy_recovery_generations(id,owner_id,challenge,generated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0)").bind(generationId, actor.userId, challenge, now, challenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0").bind(challenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("DELETE FROM privacy_recovery_codes WHERE owner_id=? AND EXISTS(SELECT 1 FROM privacy_recovery_generations WHERE id=? AND owner_id=?)").bind(actor.userId, generationId, actor.userId),
        ...await Promise.all(recoveryCodes.map(async code => dependencies.database.prepare("INSERT INTO privacy_recovery_codes(id,owner_id,code_hash,created_at,used_at) SELECT ?,?,?,?,NULL WHERE EXISTS(SELECT 1 FROM privacy_recovery_generations WHERE id=? AND owner_id=?)").bind(crypto.randomUUID(), actor.userId, await hashToken(code), now, generationId, actor.userId))),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) throw new PlanError("challenge_replayed", "La solicitud de recuperación ya fue utilizada.", 409);
      return json({ generated: true, recoveryCodes, remaining: recoveryCodes.length });
    }
    if (parsed.data.action === "recovery_registration_options") {
      const codeHash = await hashToken(parsed.data.recoveryCode);
      const recovery = await dependencies.database.prepare("SELECT id FROM privacy_recovery_codes WHERE owner_id=? AND code_hash=? AND used_at IS NULL").bind(actor.userId, codeHash).first<{ id: string }>();
      if (!recovery) throw new PlanError("recovery_code_invalid", "El código no existe, ya se usó o fue reemplazado.", 403);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      const registration = await generateRegistrationOptions({
        rpName: "Vida en Orden", rpID: new URL(dependencies.origin).hostname,
        userName: `usuario-${actor.userId.slice(0, 8)}`, userDisplayName: "Usuario de Vida en Orden",
        userID: new TextEncoder().encode(actor.userId), attestationType: "none", timeout: 60_000,
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        excludeCredentials: credentials.map(value => ({ id: value.id })),
      });
      await storeChallenges(dependencies.database, actor.userId, device.deviceHash, dependencies.origin, now, [{ challenge: registration.challenge, purpose: "authenticator_add" }]);
      return json({ registration, registrationChallenge: registration.challenge });
    }
    if (parsed.data.action === "authenticator_add_recovery") {
      const registrationChallenge = await loadChallenge(dependencies.database, parsed.data.registrationChallenge, actor.userId, device.deviceHash, "authenticator_add", dependencies.origin, now);
      const codeHash = await hashToken(parsed.data.recoveryCode);
      let registration;
      try {
        registration = await verifyRegistrationResponse({
          response: JSON.parse(JSON.stringify(parsed.data.registration)) as RegistrationResponseJSON,
          expectedChallenge: registrationChallenge, expectedOrigin: dependencies.origin,
          expectedRPID: new URL(dependencies.origin).hostname, requireUserVerification: true,
        });
      } catch { throw new PlanError("invalid_registration", "No se verificó el nuevo autenticador.", 403); }
      if (!registration.verified || !registration.registrationInfo.userVerified) throw new PlanError("invalid_registration", "El registro requiere verificación del propietario.", 403);
      const info = registration.registrationInfo;
      const credentialId = info.credential.id;
      const results = await dependencies.database.batch([
        dependencies.database.prepare("UPDATE privacy_recovery_codes SET used_at=? WHERE owner_id=? AND code_hash=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0)").bind(now, actor.userId, codeHash, registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at,last_used_at,revoked_at) SELECT ?,?,?,?,?,?,?,NULL,NULL WHERE changes()=1 AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0)").bind(crypto.randomUUID(), actor.userId, credentialId, encodeBase64url(info.credential.publicKey), Number(info.credential.counter), parsed.data.nickname, now, registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0 AND changes()=1").bind(registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_devices SET app_locked=1,finance_locked=1,last_seen_at=? WHERE owner_id=? AND changes()=1").bind(now, actor.userId),
        dependencies.database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE owner_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM privacy_authenticators WHERE owner_id=? AND credential_id=? AND created_at=? AND revoked_at IS NULL)").bind(now, actor.userId, actor.userId, credentialId, now),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1 || Number(results[2]?.meta?.changes || 0) !== 1 || Number(results[3]?.meta?.changes || 0) !== 1) throw new PlanError("recovery_code_used", "El código ya fue utilizado, reemplazado o venció.", 409);
      return json({ added: true, recovered: true, credentialId, appLocked: true, financeLocked: true }, 200, [cookie(appCookie, "", 0), cookie(financeCookie, "", 0)]);
    }
    if (parsed.data.action === "authenticator_registration_options") {
      const access = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin, scopeId: actor.userId });
      if (!access.appUnlocked || !access.financeUnlocked) throw new PlanError(!access.appUnlocked ? "app_locked" : "finance_locked", "Desbloquea la aplicación y Finanzas antes de administrar autenticadores.", 423);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      const rpID = new URL(dependencies.origin).hostname;
      const identity = credentials.length ? await generateAuthenticationOptions({ rpID, allowCredentials: credentials.map(value => ({ id: value.id })), userVerification: "required", timeout: 60_000 }) : null;
      const registration = await generateRegistrationOptions({
        rpName: "Vida en Orden", rpID, userName: `usuario-${actor.userId.slice(0, 8)}`,
        userDisplayName: "Usuario de Vida en Orden", userID: new TextEncoder().encode(actor.userId),
        attestationType: "none", timeout: 60_000,
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        excludeCredentials: credentials.map(value => ({ id: value.id })),
      });
      await storeChallenges(dependencies.database, actor.userId, device.deviceHash, dependencies.origin, now, [
        ...(identity ? [{ challenge: identity.challenge, purpose: "settings" as const }] : []),
        { challenge: registration.challenge, purpose: "authenticator_add" },
      ]);
      return json({ identity, registration, identityChallenge: identity?.challenge || null, registrationChallenge: registration.challenge, bootstrap: credentials.length === 0 }, 200);
    }
    if (parsed.data.action === "authenticator_add") {
      const registrationChallenge = await loadChallenge(dependencies.database, parsed.data.registrationChallenge, actor.userId, device.deviceHash, "authenticator_add", dependencies.origin, now);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      let identityChallenge: string | null = null;
      let identityCredentialId: string | null = null;
      if (parsed.data.identityChallenge && parsed.data.identityProof) {
        if (!credentials.length) throw new PlanError("credential_changed", "El estado de autenticadores cambió. Inicia de nuevo el enrolamiento.", 409);
        identityChallenge = await loadChallenge(dependencies.database, parsed.data.identityChallenge, actor.userId, device.deviceHash, "settings", dependencies.origin, now);
        identityCredentialId = await verifyAssertion(dependencies.database, credentials, parsed.data.identityProof, identityChallenge, dependencies.origin, now);
      } else if (credentials.length) {
        throw new PlanError("identity_proof_required", "Confirma el nuevo autenticador con una passkey ya registrada.", 403);
      }
      let registration;
      try {
        registration = await verifyRegistrationResponse({
          response: JSON.parse(JSON.stringify(parsed.data.registration)) as RegistrationResponseJSON,
          expectedChallenge: registrationChallenge, expectedOrigin: dependencies.origin,
          expectedRPID: new URL(dependencies.origin).hostname, requireUserVerification: true,
        });
      } catch { throw new PlanError("invalid_registration", "No se verificó el nuevo autenticador.", 403); }
      if (!registration.verified || !registration.registrationInfo.userVerified) throw new PlanError("invalid_registration", "El registro requiere verificación del propietario.", 403);
      const info = registration.registrationInfo;
      const id = info.credential.id;
      const publicKey = encodeBase64url(info.credential.publicKey);
      const insert = identityChallenge
        ? dependencies.database.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at,last_used_at,revoked_at) SELECT ?,?,?,?,?,?,?,NULL,NULL WHERE EXISTS(SELECT 1 FROM privacy_authenticators WHERE owner_id=? AND credential_id=? AND revoked_at IS NULL) AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0) AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0)")
          .bind(crypto.randomUUID(), actor.userId, id, publicKey, Number(info.credential.counter), parsed.data.nickname, now, actor.userId, identityCredentialId, identityChallenge, actor.userId, device.deviceHash, dependencies.origin, now, registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now)
        : dependencies.database.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at,last_used_at,revoked_at) SELECT ?,?,?,?,?,?,?,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL) AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0)")
          .bind(crypto.randomUUID(), actor.userId, id, publicKey, Number(info.credential.counter), parsed.data.nickname, now, actor.userId, registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now);
      const statements = [insert,
        dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='authenticator_add' AND origin=? AND expires_at>? AND used=0").bind(registrationChallenge, actor.userId, device.deviceHash, dependencies.origin, now),
        ...(identityChallenge ? [dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0").bind(identityChallenge, actor.userId, device.deviceHash, dependencies.origin, now)] : []),
      ];
      const results = await dependencies.database.batch(statements);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1 || identityChallenge && Number(results[2]?.meta?.changes || 0) !== 1) throw new PlanError("challenge_replayed", "El enrolamiento ya fue utilizado, cambió el estado del propietario o venció.", 409);
      return json({ added: true, authenticator: { credentialId: id, nickname: parsed.data.nickname, createdAt: now } });
    }
    if (parsed.data.action === "authenticator_revoke") {
      const challenge = await loadChallenge(dependencies.database, parsed.data.challenge, actor.userId, device.deviceHash, "settings", dependencies.origin, now);
      const credentials = await credentialsFor(dependencies.database, actor.userId);
      await verifyAssertion(dependencies.database, credentials, parsed.data.proof, challenge, dependencies.origin, now);
      const credentialIdToRevoke = parsed.data.credentialId;
      const target = credentials.find(value => value.id === credentialIdToRevoke && value.managed);
      if (!target) throw new PlanError("authenticator_not_found", "Ese autenticador no está administrado por esta aplicación.", 404);
      const requiredRemaining = settings.appLockEnabled || settings.financeLockEnabled ? 2 : 1;
      if (credentials.length - 1 < requiredRemaining) throw new PlanError("recovery_required", `Conserva al menos ${requiredRemaining} autenticador${requiredRemaining === 1 ? "" : "es"} confiable${requiredRemaining === 1 ? "" : "s"} antes de revocar otro.`, 409);
      const results = await dependencies.database.batch([
        dependencies.database.prepare("UPDATE privacy_authenticators SET revoked_at=? WHERE owner_id=? AND credential_id=? AND revoked_at IS NULL AND (SELECT COUNT(*) FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL)>? AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0)").bind(now, actor.userId, target.id, actor.userId, requiredRemaining, challenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0").bind(challenge, actor.userId, device.deviceHash, dependencies.origin, now),
        dependencies.database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE owner_id=? AND revoked_at IS NULL AND changes()=1 AND EXISTS(SELECT 1 FROM privacy_authenticators WHERE owner_id=? AND credential_id=? AND revoked_at=?)").bind(now, actor.userId, actor.userId, target.id, now),
        dependencies.database.prepare("UPDATE privacy_devices SET app_locked=?,finance_locked=?,last_seen_at=? WHERE owner_id=? AND changes()=1 AND EXISTS(SELECT 1 FROM privacy_authenticators WHERE owner_id=? AND credential_id=? AND revoked_at=?)").bind(Number(settings.appLockEnabled), Number(settings.financeLockEnabled), now, actor.userId, actor.userId, target.id, now),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) throw new PlanError("challenge_replayed", "La revocación ya fue utilizada.", 409);
      return json({ revoked: true, credentialId: target.id, appLocked: settings.appLockEnabled, financeLocked: settings.financeLockEnabled }, 200, [cookie(appCookie, "", 0), cookie(financeCookie, "", 0)]);
    }
    if (parsed.data.action !== "save_settings") throw new PlanError("invalid_input", "Acción de privacidad inválida.", 400);
    const challenge = await loadChallenge(dependencies.database, parsed.data.challenge, actor.userId, device.deviceHash, "settings", dependencies.origin, now);
    const credentials = await credentialsFor(dependencies.database, actor.userId);
    const credentialId = await verifyAssertion(dependencies.database, credentials, parsed.data.proof, challenge, dependencies.origin, now);
    const next = { ...settings, ...parsed.data.settings };
    if ((next.appLockEnabled || next.financeLockEnabled) && !recoveryIsReady(credentials.length, await recoveryCodesRemaining(dependencies.database, actor.userId))) throw new PlanError("recovery_required", "Antes de activar los bloqueos, registra dos passkeys y genera códigos de recuperación de un solo uso.", 409);
    const settingsResults = await dependencies.database.batch([
      dependencies.database.prepare("UPDATE privacy_challenges SET used=1 WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=0").bind(challenge, actor.userId, device.deviceHash, dependencies.origin, now),
      dependencies.database.prepare("INSERT INTO privacy_settings(owner_id,app_lock_enabled,finance_lock_enabled,app_idle_minutes,finance_idle_minutes,app_lock_on_background,finance_lock_on_background,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=1) AND ((?=0 AND ?=0) OR ((SELECT COUNT(*) FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL)>=2 AND EXISTS(SELECT 1 FROM privacy_recovery_codes WHERE owner_id=? AND used_at IS NULL))) ON CONFLICT(owner_id) DO UPDATE SET app_lock_enabled=excluded.app_lock_enabled,finance_lock_enabled=excluded.finance_lock_enabled,app_idle_minutes=excluded.app_idle_minutes,finance_idle_minutes=excluded.finance_idle_minutes,app_lock_on_background=excluded.app_lock_on_background,finance_lock_on_background=excluded.finance_lock_on_background,updated_at=excluded.updated_at WHERE changes()=1 AND EXISTS(SELECT 1 FROM privacy_challenges WHERE challenge=? AND owner_id=? AND device_hash=? AND purpose='settings' AND origin=? AND expires_at>? AND used=1) AND ((?=0 AND ?=0) OR ((SELECT COUNT(*) FROM privacy_authenticators WHERE owner_id=? AND revoked_at IS NULL)>=2 AND EXISTS(SELECT 1 FROM privacy_recovery_codes WHERE owner_id=? AND used_at IS NULL)))")
        .bind(...settingsValues(next, actor.userId, now), challenge, actor.userId, device.deviceHash, dependencies.origin, now, Number(next.appLockEnabled), Number(next.financeLockEnabled), actor.userId, actor.userId, challenge, actor.userId, device.deviceHash, dependencies.origin, now, Number(next.appLockEnabled), Number(next.financeLockEnabled), actor.userId, actor.userId),
      dependencies.database.prepare("UPDATE privacy_devices SET app_locked=?,finance_locked=?,last_seen_at=? WHERE owner_id=? AND changes()=1 AND EXISTS(SELECT 1 FROM privacy_settings WHERE owner_id=? AND updated_at=?)").bind(Number(next.appLockEnabled), Number(next.financeLockEnabled), now, actor.userId, actor.userId, now),
      dependencies.database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE owner_id=? AND revoked_at IS NULL AND changes()=1 AND EXISTS(SELECT 1 FROM privacy_settings WHERE owner_id=? AND updated_at=?)").bind(now, actor.userId, actor.userId, now),
    ]);
    if (Number(settingsResults[0]?.meta?.changes || 0) !== 1 || Number(settingsResults[1]?.meta?.changes || 0) !== 1) throw new PlanError("challenge_replayed", "La verificación ya fue utilizada.", 409);
    return json({ saved: true, settings: next, credentialId, appLocked: next.appLockEnabled, financeLocked: next.financeLockEnabled }, 200, [cookie(appCookie, "", 0), cookie(financeCookie, "", 0)]);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function requirePrivacyForRequest(request: Request, dependencies: Dependencies, needFinance: boolean): Promise<{ ownerId: string; access: Access }> {
  requireSecureOrigin(request, dependencies.origin, false);
  const actor = authenticateMcpRequest(request, dependencies.ownerPolicy);
  const access = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin });
  if (!access.appUnlocked) throw new PlanError("app_locked", "Desbloquea la aplicación para continuar.", 423);
  if (needFinance && !access.financeUnlocked) throw new PlanError("finance_locked", "Desbloquea Finanzas para continuar.", 423);
  if (access.device) {
    await touchSession(request, dependencies.database, actor.userId, access.settings, access.device, "app", Date.now());
    if (needFinance) await touchSession(request, dependencies.database, actor.userId, access.settings, access.device, "finance", Date.now());
  }
  return { ownerId: actor.userId, access };
}

export function privacyErrorResponse(error: unknown) { return errorResponse(error); }
export { json as privacyJson, csrfCookie as privacyCsrfCookie, deviceCookie as privacyDeviceCookie, appCookie as privacyAppCookie, financeCookie as privacyFinanceCookie };
