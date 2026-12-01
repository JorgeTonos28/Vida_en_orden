# Flujo de trabajo Sites-first y sincronización diferida con GitHub

GitHub `main` conserva el código oficial estable. Para el Site original, el repositorio privado interno de Sites es la fuente activa de trabajo entre sincronizaciones. Las versiones de GitHub, la fuente de Sites, el artefacto guardado y el deployment son objetos separados; registra cada uno por su identidad propia.

Para una conciliación con diferencias entre ambas fuentes, aplica también [la guía de reconciliación Sites-first](SITES_FIRST_RECONCILIATION.md). La declaración de que un archivo público está actualizado no certifica por sí sola que el blob privado de Sites sea idéntico; coteja el contenido y registra el resultado en el manifiesto privado.

El estado inicial verificado y los cambios acumulados se registran en `.openai/sites-sync-state.json`. Ese archivo es privado del Site. No lo exportes a GitHub ni al TAR publicado. Tampoco exportes `.openai/hosting.json`, valores privados de configuración, datos reales, respaldos, logs o identificadores específicos de la instalación.

## Modo A: modificaciones cotidianas en Sites

Este es el modo habitual para solicitudes sobre el Site original.

1. Lee `AGENTS.md`, `docs/CURRENT_STATE.md`, `.openai/sites-sync-state.json` y el runbook aplicable.
2. Abre la última fuente remota del Site con el helper oficial de Sites. No ejecutes `git fetch` de GitHub para reconstruir el trabajo. Si la fuente remota avanzó o el historial local diverge, conserva ambos estados y reconcilia antes de editar.
3. Revisa el diff actual, identifica el módulo afectado y clasifica el riesgo. No sobrescribas cambios no sincronizados.
4. Implementa el cambio mínimo, ejecuta pruebas proporcionales y revisa el diff para detectar efectos colaterales.
5. Distingue claramente el cambio local, la vista previa, la fuente interna guardada, la versión guardada de Sites y el deployment productivo. La vista previa no es una publicación.
6. No crees ramas remotas, commits, PR o sincronizaciones de GitHub. Guarda/persiste la fuente únicamente por el mecanismo oficial de Sites. Publica solo cuando corresponda y respeta la confirmación técnica que Sites exija.
7. Antes de una publicación, conserva la versión anterior, verifica proyecto, owner-only, binding `DB`, origen HTTPS, permisos, variables privadas, esquema, release, herramientas y autorización WebAuthn. Verifica el SHA del build contra el commit fuente exacto.
8. Actualiza `.openai/sites-sync-state.json` con el cambio, estado, pruebas, fuente, artefacto y versión. Si la publicación no se hizo, déjalo expresamente como pendiente.

Una solicitud explícita de un cambio ordinario autoriza desarrollarlo y avanzar por el flujo normal de Sites sin pedir una aprobación conversacional redundante. Esto no autoriza cambio…40882 tokens truncated…b/mcp/plans/temporary-authorization.ts";
import { approvalExecutionMessage, R3_APPROVAL_WINDOW_MS } from "../lib/mcp/plans/approval-ui-status.ts";

const owner: { userId: string; email: string; fullName: string | null } = { userId: "synthetic-production-owner", email: "owner@example.test", fullName: "Synthetic owner" };
const origin = "https://approval.example.test";
const releaseId = "c".repeat(40);
const projectId = "synthetic-project";
const policy = { ownerUserId: owner.userId, ownerEmail: owner.email };
const today = dateInTimeZone(new Date(), "America/Santo_Domingo");

function environment(key: ReturnType<typeof credential>, overrides: Record<string, string> = {}) {
  return {
    MCP_PROPOSALS_ENABLED: "true",
    MCP_APPROVAL_ORIGIN: origin,
    MCP_APPROVAL_CREDENTIALS: JSON.stringify([key.pin]),
    MCP_BUSINESS_WRITES_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_RELEASE_ID: releaseId,
    ...overrides,
  };
}

function fixture(overrides: Record<string, string> = {}) {
  const db = testDatabase();
  const key = credential(owner.userId, origin);
  const env = environment(key, overrides);
  const contextFor = (runtimeEnv: Record<string, string>, requestOrigin = origin) => ({
    projectId,
    origin: requestOrigin,
    releaseId: Object.prototype.hasOwnProperty.call(runtimeEnv, "MCP_BUSINESS_WRITES_ENABLED") ||
      Object.prototype.hasOwnProperty.call(runtimeEnv, "MCP_PRODUCTION_EXECUTION_ENABLED") ||
      Object.prototype.hasOwnProperty.call(runtimeEnv, "MCP_PRODUCTION_EXECUTION_RELEASE_ID")
      ? releaseId : null,
  });
  const executionFor = (runtimeEnv: Record<string, string>, context = contextFor(runtimeEnv)) => {
    const approval = approvalConfiguration(runtimeEnv);
    return resolveEffectiveExecutionConfiguration({
      environment: runtimeEnv,
      contextReleaseId: context.releaseId,
      buildReleaseId: releaseId,
      qaReleaseId: null,
      credentialCount: approval.credentials.length,
    });
  };
  const createEngine = (actor: typeof owner, runtimeEnv: Record<string, string> = env) => {
    const context = contextFor(runtimeEnv);
    const execution = executionFor(runtimeEnv, context);
    return runtimeProposalEngine(db.database, actor, runtimeEnv, context, execution);
  };
  const mcpCall = async (name: string, args: Record<string, unknown>, actor: typeof owner = owner, runtimeEnv: Record<string, string> = env) => {
    const requestBody = {
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name, arguments: args, _meta: {
        [MCP_PROTOCOL_VERSION_META]: MCP_PROTOCOL_VERSION,
        [MCP_CLIENT_INFO_META]: { name: "synthetic-integration-test", version: "1.0.0" },
        [MCP_CLIENT_CAPABILITIES_META]: {},
      } },
    };
    const response = await handleMcpRequest(new Request(origin + "/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MCP_HEADER_PROTOCOL_VERSION]: MCP_PROTOCOL_VERSION,
        [MCP_HEADER_METHOD]: "tools/call",
        [MCP_HEADER_NAME]: name,
        "oai-authenticated-user-id": actor.userId,
        "oai-authenticated-user-email": actor.email,
      },
      body: JSON.stringify(requestBody),
    }), {
      database: db.database,
      ownerPolicy: policy,
      approvalOrigin: runtimeEnv.MCP_APPROVAL_ORIGIN,
      createProposalEngine: (identity) => createEngine(identity as typeof owner, runtimeEnv),
    });
    const body = await response.json() as { result?: { structuredContent?: unknown }; error?: unknown };
    if (body.result?.structuredContent && typeof body.result.structuredContent === "object") return body.result.structuredContent as Record<string, unknown>;
    return { httpStatus: response.status, error: body.error };
  };
  const authorizationRequest = (method: "GET" | "POST", body?: unknown, actor = owner, runtimeEnv: Record<string, string> = env, now?: () => number) =>
    handleMcpAuthorizationRoute(new Request(origin + "/api/mcp/authorization", {
      method,
      headers: {
        ...(body ? { "content-type": "application/json", origin } : {}),
        "oai-authenticated-user-id": actor.userId,
        "oai-authenticated-user-email": actor.email,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), {
      database: db.database,
      ownerPolicy: policy,
      environment: runtimeEnv,
      projectId,
      origin,
      buildReleaseId: releaseId,
      qaReleaseId: releaseId,
      now,
    });
  const initializeSyntheticMetadata = async () => {
    const before = db.sqlite.prepare("SELECT metadata_version FROM mcp_installation WHERE id=1").get() as { metadata_version: number };
    assert.equal(before.metadata_version, 0);

    // Reads must leave a fresh D1 untouched. The owner-only, CSRF-protected
    // enrollment POST is the explicit bootstrap action used on a new Site.
    const read = await authorizationRequest("GET");
    assert.equal(read.status, 200);
    assert.equal((db.sqlite.prepare("SELECT metadata_version FROM mcp_installation WHERE id=1").get() as { metadata_version: number }).metadata_version, 0);

    const enrollmentUrl = origin + "/api/mcp/enrollment";
    const enrollmentDependencies = { database: db.database, ownerPolicy: policy, origin };
    const page = await handleEnrollmentRequest(new Request(enrollmentUrl, {
      headers: { "oai-authenticated-user-id": owner.userId, "oai-authenticated-user-email": owner.email },
    }), enrollmentDependencies);
    assert.equal(page.status, 200);
    const bootstrap = await page.json() as { csrfToken: string };
    const cookie = page.headers.get("set-cookie")?.split(";")[0] || "";
    const options = await handleEnrollmentRequest(new Request(enrollmentUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json", origin,
        cookie, "x-veo-csrf": bootstrap.csrfToken,
        "oai-authenticated-user-id": owner.userId,
        "oai-authenticated-user-email": owner.email,
      },
      body: JSON.stringify({ action: "options" }),
    }), enrollmentDependencies);
    const optionsBody = await options.text();
    assert.equal(options.status, 200, `synthetic enrollment bootstrap response: ${optionsBody}`);
    assert.ok((JSON.parse(optionsBody) as { publicKey?: { challenge?: string } }).publicKey?.challenge);
    assert.equal((db.sqlite.prepare("SELECT metadata_version FROM mcp_installation WHERE id=1").get() as { metadata_version: number }).metadata_version, 1);
  };
  const startAuthorizationSession = async (runtimeEnv = env, now?: () => number) => {
    const response = await authorizationRequest("GET", undefined, owner, runtimeEnv, now);
    const state = await response.json() as { csrfToken: string; armed: boolean };
    const cookie = response.headers.get("set-cookie")?.split(";")[0] || "";
    const post = (body: unknown, actor = owner) => handleMcpAuthorizationRoute(new Request(origin + "/api/mcp/authorization", {
      method: "POST",
      headers: {
        "content-type": "application/json", origin,
        cookie, "x-veo-csrf": state.csrfToken,
        "oai-authenticated-user-id": actor.userId,
        "oai-authenticated-user-email": actor.email,
      },
      body: JSON.stringify(body),
    }), {
      database: db.database, ownerPolicy: policy, environment: runtimeEnv, projectId, origin,
      buildReleaseId: releaseId, qaReleaseId: releaseId, now,
    });
    return { response, state, post };
  };
  const grantTemporary = async (runtimeEnv = env, now?: () => number) => {
    await initializeSyntheticMetadata();
    const session = await startAuthorizationSession(runtimeEnv, now);
    assert.equal(session.state.armed, true);
    const challengeResponse = await session.post({ action: "challenge" });
    const challengeText = await challengeResponse.text();
    assert.equal(challengeResponse.status, 200, `authorization challenge response: ${challengeText}`);
    const challengeBody = JSON.parse(challengeText) as { publicKey: { challenge: string } };
    const grantResponse = await session.post({ action: "grant", challenge: challengeBody.publicKey.challenge, proof: key.assertion(challengeBody.publicKey.challenge) });
    assert.equal(grantResponse.status, 200);
    return { ...(await grantResponse.json() as { authorization: { authorizationId: string; expiresAt: number } }), session };
  };
  const proposalApproval = async (proposalId: string, revision: number, digest: string) => {
    const engine = createEngine(owner);
    const route = (method: "GET" | "POST", body?: unknown, cookie = "", csrf = "") => handleApprovalRequest(new Request(origin + "/api/mcp/proposals/" + proposalId, {
      method,
      headers: {
        ...(body ? { "content-type": "application/json", origin, cookie, "x-veo-csrf": csrf } : {}),
        "oai-authenticated-user-id": owner.userId,
        "oai-authenticated-user-email": owner.email,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), proposalId, {
      ownerPolicy: policy,
      origin,
      credentials: approvalConfiguration(env).credentials,
      executionConfiguration: executionFor(env),
      createEngine: () => engine,
    });
    const page = await route("GET");
    const bootstrap = await page.json() as { csrfToken: string; operationAuthorization:{ready:boolean;requiredAuthorization:string} };
    const cookie = page.headers.get("set-cookie")?.split(";")[0] || "";
    const challengeResponse = await route("POST", { action: "challenge", digest, revision }, cookie, bootstrap.csrfToken);
    assert.equal(challengeResponse.status, 200);
    const challenge = await challengeResponse.json() as { publicKey: { challenge: string } };
    const approveResponse = await route("POST", {
      action: "approve", challenge: challenge.publicKey.challenge, digest, revision,
      proof: key.assertion(challenge.publicKey.challenge),
    }, cookie, bootstrap.csrfToken);
    assert.equal(approveResponse.status, 200);
    return { beforeApproval:bootstrap.operationAuthorization, afterApproval:await approveResponse.json() as {operationAuthorization:{ready:boolean;requiredAuthorization:string}} };
  };
  return { db, key, env, mcpCall, authorizationRequest, startAuthorizationSession, grantTemporary, createEngine, proposalApproval, close: db.close };
}

function asPlan(value: Record<string, unknown>) {
  return value as unknown as { proposalId: string; revision: number; digest: string; payload: { risk: string } };
}

test("la superficie HTTP de autorización arma la autorización WebAuthn de cinco días y MCP ejecuta R1 con idempotencia y auditoría", async () => {
  const f = fixture();
  try {
    const grant = await f.grantTemporary();
    assert.equal(grant.authorization.expiresAt - (f.db.sqlite.prepare("SELECT authorized_at FROM mcp_owner_authorizations WHERE authorization_id=?").get(grant.authorization.authorizationId) as { authorized_at: number }).authorized_at, TEMPORARY_AUTHORIZATION_MS);
    const plan = asPlan(await f.mcpCall("prepare_change_plan", { actions: [{ actionId: "r1-task", kind: "task.create", input: { title: "Synthetic R1 task" } }] }));
    assert.equal(plan.payload.risk, "R1");
    const args = { proposal_id: plan.proposalId, revision: plan.revision, digest: plan.digest, idempotency_key: "synthetic-r1-idempotency" };
    const first = await f.mcpCall("commit_approved_change_plan", args);
    assert.equal(first.state, "COMMITTED");
    const second = await f.mcpCall("commit_approved_change_plan", args);
    assert.equal(second.executionId, first.executionId);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE title='Synthetic R1 task'").get()?.n, 1);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_executions").get()?.n, 1);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='temporary_authorization_used'").get()?.n, 1);
  } finally { f.close(); }
});

test("una autorización temporal revocada o vencida es rechazada por commit MCP", async () => {
  for (const mode of ["revoked", "expired"] as const) {
    const now = mode === "expired" ? Date.now() - TEMPORARY_AUTHORIZATION_MS - 1_000 : undefined;
    const f = fixture();
    try {
      const grant = await f.grantTemporary(f.env, now === undefined ? undefined : () => now);
      const plan = asPlan(await f.mcpCall("prepare_change_plan", { actions: [{ actionId: mode, kind: "task.create", input: { title: "Must not persist " + mode } }] }));
      if (mode === "revoked") {
        const response = await grant.session.post({ action: "revoke", authorizationId: grant.authorization.authorizationId });
        assert.equal(response.status, 200);
      }
      const result = await f.mcpCall("commit_approved_change_plan", {
        proposal_id: plan.proposalId, revision: plan.revision, digest: plan.digest, idempotency_key: "deny-" + mode,
      });
      assert.equal(result.error, "writes_disabled", `${mode}: ${JSON.stringify(result)}`);
      assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE title=?").get("Must not persist " + mode)?.n, 0);
      if (mode === "revoked") assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='temporary_authorization_revoked'").get()?.n, 1);
    } finally { f.close(); }
  }
});

test("identidad del propietario, SHA y cada compuerta productiva se vuelven a validar en las rutas reales", async () => {
  const f = fixture();
  try {
    await f.grantTemporary();
    const plan = asPlan(await f.mcpCall("prepare_change_plan", { actions: [{ actionId: "gate-task", kind: "task.create", input: { title: "Gate test task" } }] }));
    const args = { proposal_id: plan.proposalId, revision: plan.revision, digest: plan.digest, idempotency_key: "gate-deny" };
    const changed = [
      { ...f.env, MCP_BUSINESS_WRITES_ENABLED: "false" },
      { ...f.env, MCP_PRODUCTION_EXECUTION_ENABLED: "false" },
      { ...f.env, MCP_PRODUCTION_EXECUTION_RELEASE_ID: "d".repeat(40) },
    ];
    for (const runtimeEnv of changed) {
      const result = await f.mcpCall("commit_approved_change_plan", args, owner, runtimeEnv);
      assert.equal(result.error, "writes_disabled");
      const session = await f.startAuthorizationSession(runtimeEnv);
      assert.equal(session.state.armed, false);
      const challengeResponse = await session.post({ action: "challenge" });
      assert.equal(challengeResponse.status, 403);
      assert.equal((await challengeResponse.json() as { error: string }).error, "writes_disabled");
    }
    const partial = { ...f.env, MCP_PRODUCTION_EXECUTION_ENABLED: "false", MCP_PRODUCTION_EXECUTION_RELEASE_ID: "" };
    const partialSession = await f.startAuthorizationSession(partial);
    assert.equal(partialSession.state.armed, false);
    const wrongOwner = await f.authorizationRequest("GET", undefined, { userId: "other-owner", email: "other@example.test", fullName: null } as typeof owner);
    assert.ok(wrongOwner.status === 401 || wrongOwner.status === 403);
    const otherOwner = { userId: "not-the-owner", email: "other@example.test", fullName: null } as typeof owner;
    const ownerMismatch = await f.mcpCall("commit_approved_change_plan", args, otherOwner);
    assert.ok(ownerMismatch.httpStatus === 401 || ownerMismatch.httpStatus === 403);
    const unauthenticated = await handleMcpAuthorizationRoute(new Request(origin + "/api/mcp/authorization"), {
      database: f.db.database, ownerPolicy: policy, environment: f.env, projectId, origin, buildReleaseId: releaseId,
    });
    assert.ok(unauthenticated.status === 401 || unauthenticated.status === 403);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE title='Gate test task'").get()?.n, 0);
  } finally { f.close(); }
});

test("R2 financiero sintético ejecuta desde MCP con datos completos dentro del mismo permiso temporal", async () => {
  const f = fixture();
  try {
    const date = today;
    f.db.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("synthetic-account", owner.userId, "Cuenta sintética", "cash", "DOP", 20_000_000, date, 0, date, date, "");
    const grant = await f.grantTemporary();
    assert.ok(grant.authorization.expiresAt > Date.now());
    const plan = asPlan(await f.mcpCall("prepare_change_plan", { actions: [{ actionId: "r2-expense", kind: "finance.transaction.create", input: {
      type: "expense", accountId: "synthetic-account", amountMinor: 85_000, occurredOn: date, description: "Gasto sintético completo",
    } }] }));
    assert.equal(plan.payload.risk, "R2");
    const result = await f.mcpCall("commit_approved_change_plan", {
      proposal_id: plan.proposalId, revision: plan.revision, digest: plan.digest, idempotency_key: "synthetic-r2-finance",
    });
    assert.equal(result.state, "COMMITTED");
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n, 1);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='temporary_authorization_used'").get()?.n, 1);
  } finally { f.close(); }
});

test("R3 sin aprobación específica se rechaza; la firma WebAuthn exacta permite la ejecución auditada", async () => {
  const f = fixture();
  try {
    const date = today;
    f.db.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("synthetic-r3-account", owner.userId, "Cuenta R3 sintética", "cash", "DOP", 20_000_000, date, 0, date, date, "");
    const plan = asPlan(await f.mcpCall("prepare_change_plan", { actions: [{ actionId: "r3-expense", kind: "finance.transaction.create", input: {
      type: "expense", accountId: "synthetic-r3-account", amountMinor: 6_000_000, occurredOn: date, description: "Gasto sintético R3",
    } }] }));
    assert.equal(plan.payload.risk, "R3");
    const commitArgs = { proposal_id: plan.proposalId, revision: plan.revision, digest: plan.digest, idempotency_key: "synthetic-r3-expense" };
    const rejected = await f.mcpCall("commit_approved_change_plan", commitArgs);
    assert.equal(rejected.error, "approval_required");
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n, 0);
    const approval = await f.proposalApproval(plan.proposalId, plan.revision, plan.digest);
    assert.equal(approval.beforeApproval.ready,false);
    assert.equal(approval.beforeApproval.requiredAuthorization,"proposal-webauthn");
    assert.equal(approval.afterApproval.operationAuthorization.ready,true);
    const committed = await f.mcpCall("commit_approved_change_plan", commitArgs);
    assert.equal(committed.state, "COMMITTED");
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions").get()?.n, 1);
    assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='production_execution_authorized'").get()?.n, 1);
    assert.equal(R3_APPROVAL_WINDOW_MS, 60_000);
  } finally { f.close(); }
});

test("la UI refleja los gates reales y siempre explica la ventana fija R3 de 60 segundos", () => {
  assert.match(approvalExecutionMessage("R3", true, false), /60 segundos/);
  assert.match(approvalExecutionMessage("R3", false, false), /compuertas productivas están cerradas/);
  assert.match(approvalExecutionMessage("R3", true, false, true), /no se ejecutará automáticamente/);
  assert.match(approvalExecutionMessage("R1", false, false), /deshabilitada/);
  assert.match(approvalExecutionMessage("R1", true, true), /autorización temporal vigente/);
  assert.match(approvalExecutionMessage("R1", true, true, true), /pasa las comprobaciones actuales/);
});
