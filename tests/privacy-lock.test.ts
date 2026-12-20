import test from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./helpers/d1.ts";
import { credential } from "./helpers/webauthn.ts";
import { emptyData, type AppData } from "../lib/app-types.ts";
import { withoutFinancialAccess } from "../lib/privacy/projection.ts";
import { handlePrivacyRequest, privacyAccess } from "../lib/privacy/privacy-http.ts";
import { actionRequiresFinance } from "../lib/privacy/action-policy.ts";

const origin = "https://vida.example.test";
const owner = { userId: "synthetic-owner", email: "owner@example.test" };
const ownerPolicy = { ownerUserId: owner.userId, ownerEmail: owner.email };
const identity = { "oai-authenticated-user-id": owner.userId, "oai-authenticated-user-email": owner.email };
const url = `${origin}/api/privacy`;
function cookies(response: Response) { return response.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; "); }
async function json<T>(response: Response) { return await response.json() as T; }

function fixture(lock = { appLockEnabled: true, financeLockEnabled: true, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false }, seedCredential = true) {
  const db = testDatabase(25);
  db.sqlite.prepare("INSERT INTO privacy_settings(owner_id,app_lock_enabled,finance_lock_enabled,app_idle_minutes,finance_idle_minutes,app_lock_on_background,finance_lock_on_background,updated_at) VALUES(?,?,?,?,?,?,?,?)")
    .run(owner.userId, Number(lock.appLockEnabled), Number(lock.financeLockEnabled), lock.appIdleMinutes, lock.financeIdleMinutes, Number(lock.appLockOnBackground), Number(lock.financeLockOnBackground), 1);
  const key = credential(owner.userId, origin);
  if (seedCredential) db.sqlite.prepare("INSERT INTO privacy_authenticators(id,owner_id,credential_id,public_key,sign_count,nickname,created_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL)")
    .run(crypto.randomUUID(), owner.userId, key.pin.id, key.pin.publicKey, 0, "Passkey principal", 1);
  let now = 1_800_000_000_000;
  const dependencies = { database: db.database, ownerPolicy, origin, now: () => now };
  const get = (cookie = "") => handlePrivacyRequest(new Request(url, { headers: { ...identity, ...(cookie ? { cookie } : {}) } }), dependencies);
  const post = (body: unknown, cookie: string, csrf: string) => handlePrivacyRequest(new Request(url, {
    method: "POST", headers: { ...identity, origin, "content-type": "application/json", cookie, "x-veo-csrf": csrf }, body: JSON.stringify(body),
  }), dependencies);
  async function bootstrap() {
    const response = await get();
    const body = await json<{ csrfToken: string; appUnlocked: boolean; financeUnlocked: boolean }>(response);
    return { response, status: body, csrf: body.csrfToken, cookie: cookies(response) };
  }
  async function challenge(session: { cookie: string; csrf: string }, purpose: "unlock_app" | "unlock_finance" | "settings") {
    const response = await post({ action: "challenge", purpose }, session.cookie, session.csrf);
    const body = await json<{ challenge: string; publicKey: { challenge: string } }>(response);
    assert.equal(response.status, 200, JSON.stringify({ body, cookie: session.cookie, csrf: session.csrf }));
    return body;
  }
  async function unlock(session: { cookie: string; csrf: string }, level: "app" | "finance") {
    const options = await challenge(session, level === "app" ? "unlock_app" : "unlock_finance");
    const response = await post({ action: "unlock", level, challenge: options.challenge, proof: key.assertion(options.challenge) }, session.cookie, session.csrf);
    assert.equal(response.status, 200, await response.clone().text());
    return { response, csrf: session.csrf, cookie: `${session.cookie}; ${cookies(response)}` };
  }
  return { ...db, key, dependencies, get, post, bootstrap, challenge, unlock, clock: (value: number) => { now = value; } };
}
test("el release de código previo a v25 mantiene políticas apagadas y bloquea cambios hasta instalar privacidad", async () => {
  const db = testDatabase(21);
  try {
    db.sqlite.prepare("UPDATE mcp_schema_installation SET manifest_version=21,manifest_digest=? WHERE id=1").run("98dab0a324a2ffbcc027b7b9f04fca8333b5c4a90b8816c6bbb2cbbba7b5277f");
    const dependencies = { database: db.database, ownerPolicy, origin, now: () => 1_800_000_000_000 };
    const response = await handlePrivacyRequest(new Request(url, { headers: identity }), dependencies);
    const status = await json<{ schemaReady: boolean; appUnlocked: boolean; financeUnlocked: boolean; settings: { appLockEnabled: boolean; financeLockEnabled: boolean }; credentialCount: number }>(response);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.deepEqual([status.schemaReady, status.appUnlocked, status.financeUnlocked, status.credentialCount, status.settings.appLockEnabled, status.settings.financeLockEnabled], [false, true, true, 0, false, false]);
    const access = await privacyAccess(new Request(`${origin}/api/state`, { headers: identity }), db.database, { ownerPolicy, origin, now: 1_800_000_000_000 });
    assert.deepEqual([access.appUnlocked, access.financeUnlocked], [true, true]);
    const mutation = await handlePrivacyRequest(new Request(url, { method: "POST", headers: { ...identity, origin, "content-type": "application/json" }, body: JSON.stringify({ action: "challenge", purpose: "unlock_app" }) }), dependencies);
    assert.equal(mutation.status, 503);
    assert.equal((await json<{ error: string }>(mutation)).error, "privacy_schema_required");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND name LIKE 'privacy_%'").get()?.total, 0);
  } finally { db.close(); }
});

async function enrollSecond(f: ReturnType<typeof fixture>, session: { cookie: string; csrf: string }, nickname = "Passkey de recuperación") {
  const optionsResponse = await f.post({ action: "authenticator_registration_options", nickname }, session.cookie, session.csrf);
  assert.equal(optionsResponse.status, 200, await optionsResponse.clone().text());
  const options = await json<{ identityChallenge: string; registrationChallenge: string }>(optionsResponse);
  const second = credential(owner.userId, origin);
  const response = await f.post({ action: "authenticator_add", identityChallenge: options.identityChallenge, registrationChallenge: options.registrationChallenge, identityProof: f.key.assertion(options.identityChallenge), registration: second.registration(options.registrationChallenge), nickname }, session.cookie, session.csrf);
  assert.equal(response.status, 200, await response.clone().text());
}
async function generateRecoveryCodes(f: ReturnType<typeof fixture>, session: { cookie: string; csrf: string }) {
  const options = await f.challenge(session, "settings");
  const response = await f.post({ action: "recovery_codes_generate", challenge: options.challenge, proof: f.key.assertion(options.challenge) }, session.cookie, session.csrf);
  assert.equal(response.status, 200, await response.clone().text());
  return await json<{ recoveryCodes: string[] }>(response);
}

test("privacy requires separate, device-bound app and Finance WebAuthn sessions", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    const status = first.status as { appUnlocked: boolean; financeUnlocked: boolean };
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [false, false]);
    const app = await f.unlock(first, "app");
    let access = await privacyAccess(new Request(`${origin}/api/state`, { headers: { ...identity, cookie: app.cookie } }), f.database, { ownerPolicy, origin, now: 1_800_000_000_001 });
    assert.equal(access.appUnlocked, true);
    assert.equal(access.financeUnlocked, false);
    const finance = await f.unlock(app, "finance");
    access = await privacyAccess(new Request(`${origin}/api/state`, { headers: { ...identity, cookie: finance.cookie } }), f.database, { ownerPolicy, origin, now: 1_800_000_000_002 });
    assert.equal(access.financeUnlocked, true);
    const options = await f.challenge(app, "unlock_finance");
    const replayable = { action: "unlock", level: "finance", challenge: options.challenge, proof: f.key.assertion(options.challenge) };
    const firstUse = await f.post(replayable, app.cookie, app.csrf);
    assert.equal(firstUse.status, 200);
    const replay = await f.post(replayable, app.cookie, app.csrf);
    assert.equal(replay.status, 403);
  } finally { f.close(); }
});

test("la comprobación de privacidad para exportar un respaldo puede ser estrictamente de solo lectura", async () => {
  const f = fixture();
  try {
    const initial = await f.bootstrap();
    const app = await f.unlock(initial, "app");
    const finance = await f.unlock(app, "finance");
    const now = 1_800_000_060_000;
    f.clock(now);
    const beforeDevice = f.sqlite.prepare("SELECT last_seen_at FROM privacy_devices WHERE owner_id=?").get(owner.userId) as { last_seen_at: number };
    const beforeSessions = f.sqlite.prepare("SELECT level,last_activity_at FROM privacy_sessions WHERE owner_id=? ORDER BY level").all(owner.userId) as { level: string; last_activity_at: number }[];
    const request = new Request(`${origin}/api/backup`, { headers: { ...identity, cookie: finance.cookie } });

    const readOnlyAccess = await privacyAccess(request, f.database, { ownerPolicy, origin, now, readOnly: true });
    assert.deepEqual([readOnlyAccess.appUnlocked, readOnlyAccess.financeUnlocked], [true, true]);
    assert.deepEqual(f.sqlite.prepare("SELECT last_seen_at FROM privacy_devices WHERE owner_id=?").get(owner.userId), beforeDevice);
    assert.deepEqual(f.sqlite.prepare("SELECT level,last_activity_at FROM privacy_sessions WHERE owner_id=? ORDER BY level").all(owner.userId), beforeSessions);

    const normalAccess = await privacyAccess(request, f.database, { ownerPolicy, origin, now: now + 60_000 });
    assert.deepEqual([normalAccess.appUnlocked, normalAccess.financeUnlocked], [true, true]);
    assert.equal(Number((f.sqlite.prepare("SELECT last_seen_at FROM privacy_devices WHERE owner_id=?").get(owner.userId) as { last_seen_at: number }).last_seen_at), now + 60_000);
    assert.ok((f.sqlite.prepare("SELECT level,last_activity_at FROM privacy_sessions WHERE owner_id=?").all(owner.userId) as { last_activity_at: number }[]).every(row => Number(row.last_activity_at) === now + 60_000));
  } finally { f.close(); }
});

test("un intento WebAuthn fallido consume el desafío y no permite probar firmas repetidas", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    const challenge = await f.challenge(first, "unlock_app");
    const invalid = await f.post({ action: "unlock", level: "app", challenge: challenge.challenge, proof: {} }, first.cookie, first.csrf);
    assert.equal(invalid.status, 403);
    const replay = await f.post({ action: "unlock", level: "app", challenge: challenge.challenge, proof: f.key.assertion(challenge.challenge) }, first.cookie, first.csrf);
    assert.equal(replay.status, 403);
    assert.equal((await json<{ error: string }>(replay)).error, "challenge_expired");
  } finally { f.close(); }
});

test("las solicitudes de desafío tienen un límite por dispositivo", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    for (let index = 0; index < 20; index++) assert.equal((await f.post({ action: "challenge", purpose: "unlock_app" }, first.cookie, first.csrf)).status, 200);
    const limited = await f.post({ action: "challenge", purpose: "unlock_app" }, first.cookie, first.csrf);
    assert.equal(limited.status, 429);
    assert.equal((await json<{ error: string }>(limited)).error, "challenge_rate_limited");
  } finally { f.close(); }
});

test("el límite de desafíos también se mantiene bajo solicitudes concurrentes", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    const responses = await Promise.all(Array.from({ length: 40 }, () => f.post({ action: "challenge", purpose: "unlock_app" }, first.cookie, first.csrf)));
    assert.equal(responses.filter(response => response.status === 200).length, 20);
    assert.equal(responses.filter(response => response.status === 429).length, 20);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM privacy_challenges WHERE owner_id=?").get(owner.userId)?.total, 20);
  } finally { f.close(); }
});

test("un marcador v25 no habilita privacidad si faltan tablas del esquema", async () => {
  const f = fixture();
  try {
    f.sqlite.exec("DROP TABLE privacy_recovery_generations");
    const response = await f.get();
    assert.equal(response.status, 503);
    assert.equal((await json<{ error: string }>(response)).error, "privacy_schema_incompatible");
  } finally { f.close(); }
});

test("una versión de esquema futura desconocida permanece cerrada", async () => {
  const f = fixture();
  try {
    f.sqlite.prepare("UPDATE mcp_schema_installation SET manifest_version=28,manifest_digest=? WHERE id=1").run("a".repeat(64));
    const response = await f.get();
    assert.equal(response.status, 503);
    assert.equal((await json<{ error: string }>(response)).error, "privacy_schema_incompatible");
  } finally { f.close(); }
});

test("una política de inactividad corrupta falla cerrada", async () => {
  const f = fixture();
  try {
    f.sqlite.exec("PRAGMA ignore_check_constraints=ON; UPDATE privacy_settings SET app_idle_minutes=0");
    const response = await f.get();
    assert.equal(response.status, 503);
    assert.equal((await json<{ error: string }>(response)).error, "privacy_settings_corrupt");
  } finally { f.close(); }
});

test("privacy session expires by idle timeout and another device starts locked", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    const app = await f.unlock(first, "app");
    const second = await f.bootstrap();
    const secondStatus = second.status as { appUnlocked: boolean };
    assert.equal(secondStatus.appUnlocked, false);
    f.clock(1_800_000_000_000 + 6 * 60_000);
    const expired = await f.get(app.cookie);
    const expiredStatus = await json<{ appUnlocked: boolean }>(expired);
    assert.equal(expiredStatus.appUnlocked, false);
    assert.match(app.cookie, /__Host-veo-privacy-app=/);
  } finally { f.close(); }
});

test("manual lock revokes app and Finance sessions on the current device", async () => {
  const f = fixture();
  try {
    const first = await f.bootstrap();
    const blocked = await f.post({ action: "lock", level: "app" }, first.cookie, first.csrf);
    assert.equal(blocked.status, 409);
    const app = await f.unlock(first, "app");
    const finance = await f.unlock(app, "finance");
    await enrollSecond(f, finance);
    await generateRecoveryCodes(f, finance);
    const locked = await f.post({ action: "lock", level: "app" }, finance.cookie, first.csrf);
    assert.equal(locked.status, 200);
    const after = await f.get(finance.cookie);
    const status = await json<{ appUnlocked: boolean; financeUnlocked: boolean }>(after);
    assert.deepEqual([status.appUnlocked, status.financeUnlocked], [false, false]);
  } finally { f.close(); }
});

test("a missing device cookie cannot bypass a manual lock by creating an unrecognized session", async () => {
  const f = fixture({ appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false });
  try {
    const first = await f.bootstrap();
    await enrollSecond(f, first);
    await generateRecoveryCodes(f, first);
    const locked = await f.post({ action: "lock", level: "finance" }, first.cookie, first.csrf);
    assert.equal(locked.status, 200);

    const direct = await privacyAccess(new Request(`${origin}/api/state`, { headers: identity }), f.database, { ownerPolicy, origin, now: 1_800_000_000_001 });
    assert.deepEqual([direct.appUnlocked, direct.financeUnlocked], [true, false]);
    const newDevice = await f.bootstrap();
    assert.deepEqual([newDevice.status.appUnlocked, newDevice.status.financeUnlocked], [true, false]);
  } finally { f.close(); }
});

test("passkey enrollment is WebAuthn-bound and one-time recovery codes can restore an authenticator", async () => {
  const f = fixture({ appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false });
  try {
    const first = await f.bootstrap();
    const optionsResponse = await f.post({ action: "authenticator_registration_options", nickname: "Passkey secundaria" }, first.cookie, first.csrf);
    assert.equal(optionsResponse.status, 200);
    const options = await json<{ identityChallenge: string; registrationChallenge: string } & { registration: Record<string, unknown> }>(optionsResponse);
    const secondKey = credential(owner.userId, origin);
    const added = await f.post({
      action: "authenticator_add", identityChallenge: options.identityChallenge, registrationChallenge: options.registrationChallenge,
      identityProof: f.key.assertion(options.identityChallenge), registration: secondKey.registration(options.registrationChallenge), nickname: "Passkey secundaria",
    }, first.cookie, first.csrf);
    assert.equal(added.status, 200, await added.clone().text());
    const afterAdd = await f.get(first.cookie);
    const afterAddStatus = await json<{ credentialCount: number; authenticators: Array<{ nickname: string }> }>(afterAdd);
    assert.equal(afterAddStatus.credentialCount, 2);
    assert.ok(afterAddStatus.authenticators.some(item => item.nickname === "Passkey secundaria"));

    const recoveryChallenge = await f.challenge(first, "settings");
    const generated = await f.post({ action: "recovery_codes_generate", challenge: recoveryChallenge.challenge, proof: f.key.assertion(recoveryChallenge.challenge) }, first.cookie, first.csrf);
    assert.equal(generated.status, 200, await generated.clone().text());
    const codes = await json<{ recoveryCodes: string[] }>(generated);
    assert.equal(codes.recoveryCodes.length, 10);

    f.sqlite.prepare("UPDATE privacy_authenticators SET revoked_at=? WHERE owner_id=?").run(1_800_000_000_000, owner.userId);
    const recoveryOptionsResponse = await f.post({ action: "recovery_registration_options", recoveryCode: codes.recoveryCodes[0] }, first.cookie, first.csrf);
    assert.equal(recoveryOptionsResponse.status, 200);
    const recoveryOptions = await json<{ registrationChallenge: string } & { registration: Record<string, unknown> }>(recoveryOptionsResponse);
    const recoveryKey = credential(owner.userId, origin);
    const recovered = await f.post({
      action: "authenticator_add_recovery", registrationChallenge: recoveryOptions.registrationChallenge,
      recoveryCode: codes.recoveryCodes[0], registration: recoveryKey.registration(recoveryOptions.registrationChallenge), nickname: "Passkey recuperada",
    }, first.cookie, first.csrf);
    assert.equal(recovered.status, 200, await recovered.clone().text());
    const afterRecovery = await f.get(first.cookie);
    const recoveredStatus = await json<{ appUnlocked: boolean; financeUnlocked: boolean; recoveryCodesRemaining: number; credentialCount: number }>(afterRecovery);
    assert.deepEqual([recoveredStatus.appUnlocked, recoveredStatus.financeUnlocked], [false, false]);
    assert.equal(recoveredStatus.recoveryCodesRemaining, 9);
    assert.equal(recoveredStatus.credentialCount, 1);

    const reusedCode = await f.post({ action: "recovery_registration_options", recoveryCode: codes.recoveryCodes[0] }, first.cookie, first.csrf);
    assert.equal(reusedCode.status, 403);
  } finally { f.close(); }
});

test("lock policies cannot be activated without a second recovery authenticator", async () => {
  const f = fixture({ appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false });
  try {
    const first = await f.bootstrap();
    let options = await f.challenge(first, "settings");
    let save = await f.post({ action: "save_settings", challenge: options.challenge, proof: f.key.assertion(options.challenge), settings: { financeLockEnabled: true } }, first.cookie, first.csrf);
    assert.equal(save.status, 409);
    const unchanged = f.sqlite.prepare("SELECT finance_lock_enabled FROM privacy_settings WHERE owner_id=?").get(owner.userId) as { finance_lock_enabled: number };
    assert.equal(unchanged.finance_lock_enabled, 0);

    const enroll = await f.post({ action: "authenticator_registration_options", nickname: "Recuperación" }, first.cookie, first.csrf);
    const enrollOptions = await json<{ identityChallenge: string; registrationChallenge: string }>(enroll);
    const second = credential(owner.userId, origin);
    const enrolled = await f.post({ action: "authenticator_add", identityChallenge: enrollOptions.identityChallenge, registrationChallenge: enrollOptions.registrationChallenge, identityProof: f.key.assertion(enrollOptions.identityChallenge), registration: second.registration(enrollOptions.registrationChallenge), nickname: "Recuperación" }, first.cookie, first.csrf);
    assert.equal(enrolled.status, 200, await enrolled.clone().text());

    await generateRecoveryCodes(f, first);

    options = await f.challenge(first, "settings");
    save = await f.post({ action: "save_settings", challenge: options.challenge, proof: f.key.assertion(options.challenge), settings: { financeLockEnabled: true } }, first.cookie, first.csrf);
    assert.equal(save.status, 200, await save.clone().text());
    const after = await f.get(first.cookie);
    const status = await json<{ appUnlocked: boolean; financeUnlocked: boolean; settings: { financeLockEnabled: boolean } }>(after);
    assert.deepEqual([status.settings.financeLockEnabled, status.appUnlocked, status.financeUnlocked], [true, true, false]);
  } finally { f.close(); }
});

test("the first privacy passkey bootstraps only from the owner-only Site session and cannot be replayed", async () => {
  const f = fixture({ appLockEnabled: false, financeLockEnabled: false, appIdleMinutes: 5, financeIdleMinutes: 5, appLockOnBackground: false, financeLockOnBackground: false }, false);
  try {
    const first = await f.bootstrap();
    const optionsResponse = await f.post({ action: "authenticator_registration_options", nickname: "Llave principal" }, first.cookie, first.csrf);
    assert.equal(optionsResponse.status, 200, await optionsResponse.clone().text());
    const options = await json<{ identity: null; registrationChallenge: string; bootstrap: boolean; registration: Record<string, unknown> }>(optionsResponse);
    assert.equal(options.bootstrap, true);
    assert.equal(options.identity, null);
    const firstKey = credential(owner.userId, origin);
    const payload = { action: "authenticator_add", registrationChallenge: options.registrationChallenge, registration: firstKey.registration(options.registrationChallenge), nickname: "Llave principal" };
    const added = await f.post(payload, first.cookie, first.csrf);
    assert.equal(added.status, 200, await added.clone().text());
    const replay = await f.post(payload, first.cookie, first.csrf);
    assert.equal(replay.status, 403);
    const status = await json<{ credentialCount: number }>(await f.get(first.cookie));
    assert.equal(status.credentialCount, 1);
  } finally { f.close(); }
});

test("financial projection preserves ordinary data and removes only structured accounting data", () => {
  const data = structuredClone(emptyData) as AppData & Record<string, unknown>;
  data.budgetLimit = 987654;
  data.areas = [{ id: "a", name: "Etiqueta con saldo RD$900", color: "#ffffff", order: 0 }];
  data.tasks = [
    { id: "t", title: "RD$4,063 / Banreservas", parentId: "parent", description: "Detalle privado de la compra", priority: "P", effort: "baja", owner: "banco y pago", areaId: "a", projectId: "p", startDate: "2026-12-12", scheduledDate: "2026-12-13", scheduledStartTime: "15:00", scheduledEndTime: "16:00", dueDate: "2026-12-14", createdAt: "", updatedAt: "", completedAt: null, done: false, archived: false, estimate: 1234, estimatedExpenseMinor: 777, expenseCategoryId: "cat", expenseConceptId: "concept", expenseAdjustmentPending: true, actual: 888, tags: ["cuenta 123"], dependencies: [], risk: "saldo 8,000", order: 0 },
    { id: "parent", title: "Tarea madre deuda", parentId: null, description: "", priority: "P", effort: "media", owner: "", areaId: null, projectId: null, startDate: "", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: "", createdAt: "", updatedAt: "", completedAt: null, done: false, archived: false, estimate: null, estimatedExpenseMinor: null, expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false, actual: null, tags: [], dependencies: [], risk: "", order: 0 },
    { id: "safe", title: "RD$7,000 / deuda", parentId: null, description: "Texto libre no clasificado", priority: "P", effort: "media", owner: "", areaId: "a", projectId: null, startDate: "2026-12-11", scheduledDate: "", scheduledStartTime: "", scheduledEndTime: "", dueDate: "", createdAt: "", updatedAt: "", completedAt: null, done: false, archived: false, estimate: null, estimatedExpenseMinor: null, expenseCategoryId: null, expenseConceptId: null, expenseAdjustmentPending: false, actual: null, tags: ["detalle personal"], dependencies: [], risk: "texto libre", order: 1 },
  ];
  data.notes = [{ id: "n", taskId: "safe", text: "Texto libre con RD$ 600", author: "Synthetic owner", createdAt: "2026-01-01" }, { id: "safe-note", taskId: "safe", text: "Nota no clasificada", author: "Synthetic owner", createdAt: "2026-01-01" }];
  data.projects = [{ id: "p", areaId: null, name: "Proyecto financiero sintético", description: "Cuenta 123456", status: "active", startDate: "", targetDate: "", budgetMinor: 150000, spentMinor: 20 }, { id: "safe-project", areaId: null, name: "Proyecto de salud RD$400", description: "Texto libre", status: "active", startDate: "2026-12-10", targetDate: "2026-12-20", budgetMinor: null, spentMinor: 0 }];
  data.events = [{ id: "e", title: "Evento financiero asociado", description: "No mostrar esto", location: "", startDate: "2026-12-13", endDate: "2026-12-13", startTime: "15:00", endTime: "16:00", allDay: true, timezone: "America/Santo_Domingo", status: "active", recurrence: "none", recurrenceUntil: "", areaId: null, projectId: "p", linkedTaskId: "t", notes: "Detalle privado" }, { id: "safe-event", title: "Cita RD$900", description: "Texto libre confidencial", location: "Casa y cuenta", startDate: "2026-12-15", endDate: "2026-12-15", startTime: "10:00", endTime: "11:00", allDay: false, timezone: "America/Santo_Domingo", status: "scheduled", recurrence: "none", recurrenceUntil: "", areaId: null, projectId: null, linkedTaskId: null, notes: "Banco" }];
  data.movements = [{ id: "m", taskId: "t", amount: 111, description: "RD$111", date: "2026-01-01" }];
  data.finance = { ...emptyData.finance, transactions: [{ id: "txn", amountMinor: 999, distributions: [{ taskId: "t", projectId: "p" }] } as never] };
  data.futureSensitiveExtension = "future secret: RD$99,999 / account";
  data.shopping = { ...emptyData.shopping, available: true,
    priceObservations: [{ priceMinor: 555 }], receipts: [{ id: "receipt", sessionId: "session", totalMinor: 500 }], receiptLines: [{ name: "Milk", lineTotalMinor: 500 }],
    sessions: [{ id: "session", listId: "purchased-list", totalMinor: 555 }], sessionItems: [{ unitPriceMinor: 555 }], financeLinks: [{ movementId: "m" }],
    products: [{ id: "milk", name: "Milk", latestPriceMinor: 555, notes: "RD$4,063 balance" }], brands: [{ id: "brand", name: "Marca", notes: "Tarjeta 1234" }],
    categories: [{ id: "category", name: "Lácteos", normalized: "lacteos", active: 1 }],
    lists: [{ id: "safe-list", name: "Lista de salud RD$9,000", status: "open", isTemplate: 0, plannedFor: "2026-12-11" }, { id: "purchased-list", name: "Nacional 4,063", status: "open", isTemplate: 0, plannedFor: "2026-12-10" }],
    listItems: [{ id: "line-safe", listId: "safe-list", productId: "milk", requestedName: "Milk", plannedQuantity: 2, unit: "l", status: "pending", note: "Banreservas 999" }, { id: "line-custom", listId: "safe-list", productId: null, requestedName: "RD$600 secreto", plannedQuantity: 1, unit: "unidades", status: "pending", note: "texto libre" }] };
  const original = structuredClone(data);
  const projected = withoutFinancialAccess(data);
  assert.deepEqual(projected.tasks.map(task => [task.id, task.title, task.description]), data.tasks.map(task => [task.id, task.title, task.description]));
  assert.equal(projected.tasks[0].estimate, 1234);
  assert.equal(projected.tasks[0].estimatedExpenseMinor, 777, "el estimado de gasto sigue siendo visible y editable");
  assert.deepEqual([projected.tasks[0].actual, projected.tasks[0].expenseCategoryId, projected.tasks[0].expenseConceptId, projected.tasks[0].expenseAdjustmentPending], [null, null, null, false]);
  assert.deepEqual(projected.areas, data.areas);
  assert.deepEqual(projected.events, data.events, "eventos y relaciones ordinarias se conservan");
  assert.deepEqual(projected.notes, data.notes, "las notas no se clasifican ni suprimen");
  assert.deepEqual(projected.projects.map(project => project.name), data.projects.map(project => project.name));
  assert.deepEqual(projected.projects.map(project => [project.budgetMinor, project.spentMinor]), [[null, 0], [null, 0]]);
  assert.equal(projected.budgetLimit, null);
  assert.equal(projected.movements.length, 0);
  assert.equal(projected.finance.transactions.length, 0);
  assert.equal(projected.shopping.lists.length, 2);
  assert.equal(projected.shopping.listItems.length, 2);
  assert.equal(projected.shopping.priceObservations[0].priceMinor, 555);
  assert.equal(projected.shopping.receipts[0].totalMinor, 500);
  assert.deepEqual(projected.shopping.financeLinks, []);
  const encoded = JSON.stringify(projected);
  for (const accepted of ["RD$4,063", "Cuenta 123456", "Texto libre con RD$ 600", "Nacional 4,063", "Banreservas 999"]) assert.ok(encoded.includes(accepted), `ordinary user data should remain: ${accepted}`);
  for (const removed of ["150000", "movementId", '"txn"', "futureSensitiveExtension", "future secret"]) assert.equal(encoded.includes(removed), false, `found protected/non-contract data ${removed}`);
  assert.equal(JSON.stringify(data), JSON.stringify(original), "la proyección nunca modifica los datos de origen");
  assert.equal(projected.financeLocked, true);
});

test("action policy protects accounting operations while allowing ordinary edits and commercial shopping", () => {
  assert.equal(actionRequiresFinance({ action: "finance.transaction.create" }), true);
  assert.equal(actionRequiresFinance({ action: "shopping.receipt.link_transaction", receiptId: "receipt", transactionId: "txn" }), true);
  assert.equal(actionRequiresFinance({ action: "shopping.session.start" }), false);
  assert.equal(actionRequiresFinance({ action: "shopping.price.observe", priceMinor: 400 }), false);
  assert.equal(actionRequiresFinance({ action: "shopping.receipt.reconcile", totalMinor: 400 }), false);
  assert.equal(actionRequiresFinance({ action: "backup.restore" }), true);
  assert.equal(actionRequiresFinance({ action: "workspace", budgetLimit: 50 }), true);
  assert.equal(actionRequiresFinance({ action: "workspace", sort: "priority" }), false);
  assert.equal(actionRequiresFinance({ action: "updateTask", id: "task", estimatedExpenseMinor: 2000 }), false);
  assert.equal(actionRequiresFinance({ action: "createTask", estimate: 100 }), false);
  assert.equal(actionRequiresFinance({ action: "updateTask", estimate: 100 }), false);
  assert.equal(actionRequiresFinance({ action: "updateTask", actual: 100 }), true);
  assert.equal(actionRequiresFinance({ action: "updateTask", expenseCategoryId: "food" }), true);
  assert.equal(actionRequiresFinance({ action: "duplicateTask", id: "task" }), false);
  assert.equal(actionRequiresFinance({ action: "setDone", id: "task", done: true }), false);
  assert.equal(actionRequiresFinance({ action: "project.update", id: "project", name: "Update" }), false);
  assert.equal(actionRequiresFinance({ action: "project.update", id: "project", budgetMinor: null }), true);
  assert.equal(actionRequiresFinance({ action: "area.update", id: "area", name: "Área" }), false);
  assert.equal(actionRequiresFinance({ action: "event.update", id: "event", title: "Evento", startDate: "2026-12-20" }), false);
  assert.equal(actionRequiresFinance({ action: "event.cancel", id: "event" }), false);
  assert.equal(actionRequiresFinance({ action: "shopping.list.item.update", item: { unitPriceMinor: 100 } }), false);
  assert.equal(actionRequiresFinance({ action: "unknown.future.action" }), true);
});
