import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, readdir, lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostingStatements } from "./hosting-migration-audit.mjs";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const supportedBaseline = 19;
const supportedBaselineDigest = "0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94";
const currentIssueManifest = 21;
const currentIssueMigrations = new Map([
  ["0020_warm_praxagora.sql", "65680dabc6ffeb85d9d56caeb2840249d6ed2aba6dc3beecdf8c9f5741dc2051"],
  ["0021_brave_iron_patriot.sql", "6a9bedfccff05e1bdb2545b652e75ef994efcc5c5b3905f75f6f097f06bd803e"],
]);
const allowedTables = new Set(["finance_transaction_distributions", "mcp_stage_finance_transaction_distributions"]);
const allowedIndexes = new Map([
  ["finance_transaction_distributions_owner_id_unique", "finance_transaction_distributions"],
  ["finance_transaction_distributions_owner_transaction_position_idx", "finance_transaction_distributions"],
  ["finance_transaction_distributions_owner_category_concept_idx", "finance_transaction_distributions"],
  ["mcp_stage_finance_transaction_distributions_partition", "mcp_stage_finance_transaction_distributions"],
  ["mcp_stage_finance_transaction_distributions_owner_transaction_position_idx", "mcp_stage_finance_transaction_distributions"],
]);

function reject(message) {
  throw new Error("existing-site-code-only: " + message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function normalizedSql(value) {
  return value
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/-->\s*statement-breakpoint/g, " ")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/;\s*$/, "")
    .toLocaleLowerCase("en-US");
}

function sensitiveEvidenceKeys(value, pathName = "evidence") {
  if (!value || typeof value !== "object") return [];
  const rejected = [];
  for (const [key, child] of Object.entries(value)) {
    const schemaIdentifier = pathName === "evidence.database.columns" && ["finance_transactions", "mcp_stage_finance_transactions"].includes(key);
    if (!schemaIdentifier && /(?:token|secret|credential|csrf|authorization|email|transaction|amount|financial|backup|cookie)/i.test(key)) {
      rejected.push(pathName + "." + key);
    }
    rejected.push(...sensitiveEvidenceKeys(child, pathName + "." + key));
  }
  return rejected;
}

function requireCondition(condition, message) {
  if (!condition) reject(message);
}

function rejectArtifactSecrets(content, { skipEmail = false } = {}) {
  const patterns = [
    /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/,
    /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bBearer\s+[A-Za-z0-9._~-]{20,}/i,
    /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    /\bappgprj_[a-z0-9]{20,}\b/i,
    /\b[a-z0-9.-]+\.chatgpt\.site\b/i,
    ...(!skipEmail ? [["email", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i]] : []),
  ];
  requireCondition(!patterns.some(pattern => Array.isArray(pattern) ? pattern[1].test(content) : pattern.test(content)), "el artefacto contiene una credencial o dato privado detectable.");
}

function rejectSourceMapSecrets(content) {
  rejectArtifactSecrets(content, { skipEmail: true });
  let sourceMap;
  try { sourceMap = JSON.parse(content); } catch { reject("el artefacto contiene un source map inválido."); }
  const sources = Array.isArray(sourceMap.sources) ? sourceMap.sources : [];
  const contents = Array.isArray(sourceMap.sourcesContent) ? sourceMap.sourcesContent : [];
  for (let index = 0; index < contents.length; index++) {
    if (typeof contents[index] !== "string") continue;
    const dependencyAttribution = /(?:^|\/)node_modules\//.test(String(sources[index] || "").replaceAll("\\", "/"));
    rejectArtifactSecrets(contents[index], { skipEmail: dependencyAttribution });
  }
}

function validateEvidence(evidence, hosting, sourceSha, archiveSha, now) {
  requireCondition(evidence && typeof evidence === "object" && evidence.schemaVersion === 1, "la evidencia no tiene una versión admitida.");
  const observed = Date.parse(evidence.observedAt || "");
  requireCondition(Number.isFinite(observed), "falta la fecha de observación de la fuente oficial.");
  requireCondition(observed <= now + 60_000 && now - observed <= 15 * 60_000, "la evidencia oficial está vencida o fechada en el futuro.");
  requireCondition(evidence.provenance === "official-sites-tools+owner-authenticated-schema-endpoint", "la procedencia oficial de la evidencia no está verificada.");
  const leakedKeys = sensitiveEvidenceKeys(evidence);
  requireCondition(leakedKeys.length === 0, "la evidencia contiene campos privados o de autenticación que no deben guardarse: " + leakedKeys.join(", "));

  const site = evidence.site || {};
  requireCondition(site.projectId === hosting.project_id, "la identidad de la evidencia no coincide con hosting.json.");
  requireCondition(site.status === "active" && site.currentUserRole === "owner", "el Site no está activo bajo identidad de propietario.");
  requireCondition(Number.isInteger(site.currentVersion) && site.currentVersion > 0, "no se pudo verificar la versión publicada actual.");
  requireCondition(/^[a-f0-9]{40}$/.test(site.currentSourceSha || "") && site.deploymentStatus === "succeeded", "el release anterior no tiene una fuente y deployment exitosos verificables.");
  requireCondition(site.releasePin === site.currentSourceSha, "el pin del release actual no coincide con el Worker publicado.");
  requireCondition(Number.isInteger(site.latestVersion) && site.latestVersion === site.currentVersion, "la versión verificada no es la última versión publicada del Site.");
  const access = site.access || {};
  requireCondition(access.mode === "custom" && access.policyMode === "custom", "la política no acredita acceso owner-only.");
  const onlyOwner = Array.isArray(access.users) && access.users.length === 1 && access.users[0]?.role === "owner"
    && (access.users[0]?.pending === false || access.users[0]?.pending === undefined && site.currentUserRole === "owner")
    && (access.users[0]?.external === false || access.users[0]?.external === undefined && access.externalVisitors === 0);
  requireCondition(onlyOwner, "la lista de acceso no contiene exclusivamente al propietario.");
  requireCondition([access.workspaceGroups, access.tenantGroups, access.groups, access.externalVisitors].every(value => value === 0), "la audiencia incluye grupos o visitantes externos.");

  const database = evidence.database || {};
  requireCondition(database.binding === "DB" && hosting.d1 === "DB", "el binding D1 no coincide con el Site.");
  requireCondition(Array.isArray(database.tables) && database.tables.includes("mcp_schema_installation") && database.tables.includes("finance_transactions") && database.tables.includes("mcp_stage_finance_transactions"), "la inspección de D1 está incompleta.");
  const marker = database.installationMarker || {};
  requireCondition(marker.rowCount === 1 && marker.id === 1 && Number.isInteger(marker.manifestVersion), "el marcador de esquema no es una fila singleton íntegra.");
  requireCondition(/^[a-f0-9]{64}$/.test(marker.manifestDigest || ""), "el digest del manifiesto instalado no es verificable.");

  const compatibility = evidence.compatibility || {};
  requireCondition(compatibility.checkedAgainstVersion === site.currentVersion, "la compatibilidad no corresponde al release actualmente publicado.");
  requireCondition(compatibility.manifestVersion === marker.manifestVersion && compatibility.compatible === true && compatibility.ready === true, "el diagnóstico autenticado no confirma compatibilidad y preparación del esquema instalado.");
  requireCondition(Array.isArray(compatibility.conflicts) && compatibility.conflicts.length === 0, "el diagnóstico informa conflictos de esquema.");
  requireCondition(Array.isArray(compatibility.objectsToAdd) && compatibility.objectsToAdd.length === 0, "el esquema base publicado no está completo.");

  const runtimeConfiguration = evidence.runtimeConfiguration || {};
  requireCondition(runtimeConfiguration.siteProjectIdMatchesSite === true, "la variable privada MCP_SITE_PROJECT_ID no está verificada contra la identidad del Site.");

  const manifest = evidence.candidateManifest || {};
  requireCondition(manifest.version === MCP_SCHEMA_MANIFEST.version && manifest.digest === MCP_SCHEMA_MANIFEST.digest, "el manifiesto candidato no coincide con el manifiesto generado en la fuente.");
  const release = evidence.release || {};
  requireCondition(release.sourceSha === sourceSha && release.workerSha === sourceSha && release.artifactSha256 === archiveSha, "la fuente, el Worker, el artefacto y el release no corresponden exactamente.");

  const installed = marker.manifestVersion;
  requireCondition(installed === supportedBaseline || installed === currentIssueManifest, "la versión instalada es distinta de los baselines revisados; se requiere una matriz de compatibilidad nueva.");
  const expectedInstalledDigest = installed === supportedBaseline ? supportedBaselineDigest : MCP_SCHEMA_MANIFEST.digest;
  requireCondition(marker.manifestDigest === expectedInstalledDigest, "el digest del manifiesto instalado no coincide con la versión declarada en D1.");
  requireCondition(MCP_SCHEMA_MANIFEST.version === currentIssueManifest, "la versión candidata no está cubierta por este control específico.");
  requireCondition(installed <= MCP_SCHEMA_MANIFEST.version, "D1 tiene un manifiesto más nuevo que el candidato.");
  return { installedManifestVersion: installed, candidateManifestVersion: MCP_SCHEMA_MANIFEST.version };
}

function migrationObjectName(step) {
  return step.kind === "create" ? step.name : step.table + "." + step.column;
}

function classifyIssueMigration(statement) {
  const sql = normalizedSql(statement.sql);
  const table = sql.match(/^create table (?:if not exists )?([a-z_][a-z0-9_]*)\s*\(/);
  if (table) {
    requireCondition(allowedTables.has(table[1]), "una migración pendiente crea una tabla fuera del esquema aprobado.");
    return { kind: "create", name: table[1], table: table[1] };
  }
  const index = sql.match(/^create (?:unique )?index (?:if not exists )?([a-z_][a-z0-9_]*) on ([a-z_][a-z0-9_]*)\b/);
  if (index) {
    requireCondition(allowedIndexes.get(index[1]) === index[2], "una migración pendiente crea un índice fuera del esquema aprobado.");
    return { kind: "create", name: index[1], table: index[2] };
  }
  const trigger = sql.match(/^create trigger (mcp_revision_finance_transaction_distributions_(insert|update|delete)) after (insert|update|delete) on finance_transaction_distributions begin update mcp_installation set business_revision=business_revision\+1 where id=1; end$/);
  if (trigger) {
    requireCondition(trigger[2] === trigger[3], "un trigger pendiente tiene un evento inesperado.");
    return { kind: "create", name: trigger[1], table: "finance_transaction_distributions" };
  }
  const column = sql.match(/^alter table (finance_transactions|mcp_stage_finance_transactions) add (?:column )?distribution_revision text default '' not null$/);
  if (column) return { kind: "add_column", name: column[1] + ".distribution_revision", table: column[1], column: "distribution_revision" };
  reject("una migración pendiente contiene una instrucción no aditiva o no reconocida.");
}

async function verifyPendingMigrations(root, installedVersion, evidence) {
  const manifestSources = MCP_SCHEMA_MANIFEST.sourceMigrations;
  requireCondition(Array.isArray(manifestSources), "el manifiesto candidato no declara su linaje de migraciones.");
  const pendingNames = manifestSources.filter(file => Number(file.slice(0, 4)) > installedVersion);
  const expectedNames = installedVersion === supportedBaseline ? [...currentIssueMigrations.keys()] : [];
  requireCondition(sameJson(pendingNames, expectedNames), "la cadena pendiente no coincide con las migraciones revisadas para este baseline.");
  const tables = new Set(evidence.database.tables);
  const columns = evidence.database.columns || {};
  const seenNames = new Set();
  let statementCount = 0;

  for (const filename of pendingNames) {
    const expectedHash = currentIssueMigrations.get(filename);
    requireCondition(expectedHash, "la migración pendiente no está aprobada por este control.");
    const fullPath = path.join(root, "drizzle", filename);
    const source = await readFile(fullPath, "utf8");
    requireCondition(sha256(source) === expectedHash, "el contenido de una migración pendiente difiere del SQL revisado.");
    const parsed = hostingStatements(source);
    requireCondition(parsed.length > 0, "una migración pendiente está vacía.");
    const actualSteps = parsed.map(classifyIssueMigration);
    const manifestSteps = MCP_SCHEMA_MANIFEST.steps.filter(step => step.file === filename).map(step => ({ kind: step.kind, name: migrationObjectName(step) }));
    requireCondition(sameJson(actualSteps.map(step => ({ kind: step.kind, name: step.name })), manifestSteps), "el manifiesto no coincide con cada instrucción pendiente.");
    statementCount += parsed.length;
    for (const step of actualSteps) {
      requireCondition(!seenNames.has(step.name), "una migración pendiente repite un objeto o columna.");
      seenNames.add(step.name);
      if (step.kind === "create") {
        requireCondition(!tables.has(step.table), "un objeto del esquema pendiente ya existe en D1; debe volver a inspeccionarse con el instalador.");
      } else {
        requireCondition(Array.isArray(columns[step.table]) && !columns[step.table].includes(step.column), "una columna pendiente ya existe o no pudo verificarse en D1.");
      }
    }
  }
  requireCondition(installedVersion !== supportedBaseline || statementCount === 12, "la cadena v19→v21 no contiene sus 12 adiciones exactas.");
  return { pendingMigrations: pendingNames, additiveStatements: statementCount };
}

export function assertFixedAuthenticatedInstallerContract({ route, http, installer }) {
  requireCondition(route.includes("handleMcpSchemaInstallerRequest") && route.includes("export { handle as GET, handle as POST }"), "la ruta oficial de instalación autenticada no está presente.");
  requireCondition(http.includes("authenticateMcpRequest(request, policy)"), "el instalador no autentica al propietario.");
  requireCondition(http.includes('request.headers.get("origin") !== origin') && http.includes('request.headers.get("x-veo-schema-csrf") !== token'), "el instalador no valida origen y CSRF.");
  requireCondition(http.includes("readBoundedJson(request, 2_048)"), "el cuerpo del instalador no tiene límite de tamaño.");
  const body = http.match(/const installBody = z\.object\(\{([\s\S]*?)\}\)\.strict\(\);/);
  requireCondition(body && !/\bsql\b|tableName|objectName/i.test(body[1]), "la solicitud del instalador acepta SQL o nombres dinámicos de objetos.");
  requireCondition(http.includes("installMcpSchema(dependencies.database, actor, Date.now(), payload.data.schemaDigest)"), "la ruta no invoca el instalador versionado con control de drift.");
  requireCondition(installer.includes("MCP_SCHEMA_MANIFEST.steps") && installer.includes("database.batch(statements)"), "el instalador ya no aplica exclusivamente el manifiesto fijo.");
  requireCondition(!/request\.json\(\)[\s\S]{0,500}\bsql\b/.test(http), "la ruta parece ejecutar SQL recibido desde la petición.");
  return true;
}

async function walkDist(root) {
  const result = [];
  async function visit(directory, archiveName) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const name = archiveName + "/" + entry.name;
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) reject("el artefacto contiene enlaces simbólicos.");
      if (entry.isDirectory()) {
        result.push(name + "/");
        await visit(full, name);
      } else if (entry.isFile()) result.push(name);
      else reject("el artefacto contiene un tipo de archivo especial.");
    }
  }
  const dist = path.join(root, "dist");
  result.push("dist/");
  await visit(dist, "dist");
  return result.sort();
}

async function verifyArchive(root, archivePath, sourceSha, hosting) {
  const archive = path.resolve(archivePath);
  const archiveStat = await lstat(archive);
  requireCondition(archiveStat.isFile() && !archiveStat.isSymbolicLink(), "el TAR no es un archivo regular verificable.");
  const archiveBytes = await readFile(archive);
  const archiveSha = sha256(archiveBytes);
  const names = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  requireCondition(names.length > 0 && new Set(names).size === names.length, "el archivo está vacío o contiene rutas duplicadas.");
  for (const name of names) {
    requireCondition(!name.startsWith("/") && !name.split("/").includes("..") && !name.includes("\\"), "el archivo contiene una ruta no segura.");
    requireCondition(name.startsWith("dist/"), "el artefacto contiene archivos fuera del directorio de despliegue.");
    requireCondition(!/(^|\/)(drizzle|migrations?)(\/|$)|\.sql$|\.sqlite3?$|\.db$|\.bak$|backup|sites-sync-state|\.env(?:\.|$)|\.dev\.vars|(?:^|\/)[^/]*(?:secret|credential|private-config)[^/]*$/i.test(name), "el artefacto contiene SQL, migraciones, respaldos o configuración privada.");
    if (name.includes(".openai/")) requireCondition(name === "dist/.openai/" || name === "dist/.openai/hosting.json", "el artefacto contiene configuración privada adicional a la ficha de despliegue obligatoria de Sites.");
  }
  const verbose = execFileSync("tar", ["-tvzf", archive], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  requireCondition(verbose.length === names.length && verbose.every((line, index) => names[index].endsWith("/") ? line[0] === "d" : line[0] === "-"), "el archivo contiene enlaces u objetos especiales o rutas con tipos incompatibles.");
  requireCondition(names.includes("dist/server/index.js") && names.includes("dist/.openai/hosting.json"), "faltan el Worker o la ficha requerida por Sites.");
  requireCondition(sameJson(names.slice().sort(), await walkDist(root)), "los archivos del TAR no corresponden exactamente a dist/.");

  const unpackedRoot = await mkdtemp(path.join(tmpdir(), "veo-existing-site-archive-"));
  try {
    execFileSync("tar", ["--no-same-owner", "--no-same-permissions", "-xzf", archive, "-C", unpackedRoot], { stdio: "ignore" });
    const manifestBytes = await readFile(path.join(unpackedRoot, "dist/.openai/hosting.json"));
    const archiveManifest = JSON.parse(manifestBytes.toString("utf8"));
    const allowedManifestKeys = ["capabilities", "d1", "project_id", "r2"];
    requireCondition(sameJson(Object.keys(archiveManifest).sort(), allowedManifestKeys), "la ficha de despliegue contiene campos privados no permitidos.");
    requireCondition(archiveManifest.project_id === hosting.project_id && archiveManifest.d1 === "DB" && archiveManifest.r2 === null, "la ficha empaquetada no identifica el mismo Site y binding.");
    const sourceManifest = JSON.parse(await readFile(path.join(root, ".openai", "hosting.json"), "utf8"));
    requireCondition(sameJson(archiveManifest, sourceManifest), "la ficha del artefacto no coincide con hosting.json de la fuente.");
    const wranglerPath = path.join(unpackedRoot, "dist/server/wrangler.json");
    try {
      const wrangler = JSON.parse(await readFile(wranglerPath, "utf8"));
      requireCondition(!Object.keys(wrangler.vars || {}).length && !Object.keys(wrangler.secrets || {}).length && !Object.keys(wrangler.secrets_store_secrets || {}).length, "wrangler.json empaqueta variables o secretos.");
      requireCondition(Array.isArray(wrangler.d1_databases) && wrangler.d1_databases.some(binding => binding.binding === "DB"), "el Worker empaquetado no conserva el binding DB.");
    } catch (error) {
      if (error?.code === "ENOENT") reject("falta el manifiesto de Worker del build.");
      throw error;
    }
    const workerPaths = names.filter(name => name.startsWith("dist/server/") && /\.(?:js|mjs)$/.test(name));
    let workerStamp = false;
    for (const name of workerPaths) {
      const content = await readFile(path.join(unpackedRoot, name));
      if (content.includes(Buffer.from(sourceSha))) workerStamp = true;
    }
    requireCondition(workerStamp, "el Worker compilado no contiene el SHA completo del código.");
    for (const name of names.filter(name => !name.endsWith("/"))) {
      const archived = await readFile(path.join(unpackedRoot, name));
      const local = await readFile(path.join(root, name));
      // The official Sites packager serializes the required manifest as formatted JSON.
      // Its parsed identity/binding/fields were compared exactly above; all other files stay byte-for-byte.
      if (name === "dist/.openai/hosting.json") continue;
      requireCondition(archived.equals(local), "un archivo del TAR difiere del build validado.");
      if (name.endsWith(".map")) rejectSourceMapSecrets(archived.toString("utf8"));
      else rejectArtifactSecrets(archived.toString("latin1"));
    }
    return archiveSha;
  } finally {
    await rm(unpackedRoot, { recursive: true, force: true });
  }
}

export async function verifyExistingSiteCodeOnly({
  root = projectRoot,
  evidence,
  evidencePath,
  archivePath,
  sourceSha,
  manifest = MCP_SCHEMA_MANIFEST,
  verifyGeneratedManifest = true,
  now = Date.now(),
} = {}) {
  requireCondition(typeof archivePath === "string" && path.isAbsolute(archivePath), "proporciona el TAR final mediante una ruta absoluta.");
  requireCondition(/^[a-f0-9]{40}$/.test(sourceSha || ""), "proporciona el SHA completo de la fuente.");
  const hosting = JSON.parse(await readFile(path.join(root, ".openai", "hosting.json"), "utf8"));
  const build = JSON.parse(await readFile(path.join(root, ".openai", "site-build.json"), "utf8"));
  requireCondition(typeof hosting.project_id === "string" && hosting.project_id.length > 0 && hosting.d1 === "DB", "hosting.json no contiene identidad/binding Site válidos.");
  requireCondition(build.d1Migrations === "existing-site-code-only", "la fuente no está configurada para existing-site-code-only.");
  requireCondition(sameJson(Object.keys(hosting).sort(), ["capabilities", "d1", "project_id", "r2"]), "hosting.json tiene configuración privada fuera de la ficha mínima del Site.");
  const currentHead = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  requireCondition(currentHead === sourceSha, "el SHA solicitado no es el HEAD de la fuente.");
  requireCondition(execFileSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" }).trim() === "", "la fuente tiene cambios sin guardar o artefactos de build rastreados.");
  const archiveRelative = path.relative(root, path.resolve(archivePath));
  requireCondition(archiveRelative === ".." || archiveRelative.startsWith(".." + path.sep), "el TAR debe quedar fuera del checkout de la fuente.");
  requireCondition(manifest.version === MCP_SCHEMA_MANIFEST.version && manifest.digest === MCP_SCHEMA_MANIFEST.digest, "el manifiesto inyectado no es el manifiesto generado de la fuente.");
  if (verifyGeneratedManifest) {
    try {
      execFileSync(process.execPath, ["--experimental-strip-types", "scripts/generate-mcp-schema-manifest.mjs", "--check"], { cwd: root, stdio: "pipe" });
    } catch {
      reject("el manifiesto generado no coincide con las migraciones de la fuente.");
    }
  }
  const route = await readFile(path.join(root, "app/api/admin/mcp-schema/route.ts"), "utf8");
  const http = await readFile(path.join(root, "lib/mcp/schema/installer-http.ts"), "utf8");
  const installer = await readFile(path.join(root, "lib/mcp/schema/installer.ts"), "utf8");
  assertFixedAuthenticatedInstallerContract({ route, http, installer });
  const vite = await readFile(path.join(root, "vite.config.ts"), "utf8");
  const releaseModule = await readFile(path.join(root, "lib/mcp/plans/build-release.ts"), "utf8");
  requireCondition(vite.includes("MCP_BUILD_RELEASE_ID must match the source commit") && vite.includes("__MCP_BUILD_RELEASE_ID__: JSON.stringify(mcpBuildReleaseId)"), "la compilación no vincula el release con el SHA del commit.");
  requireCondition(releaseModule.includes("parseMcpBuildReleaseId(injectedReleaseId)"), "el Worker no valida su identificador de release.");
  let siteEvidence = evidence;
  if (!siteEvidence) {
    requireCondition(typeof evidencePath === "string" && path.isAbsolute(evidencePath), "la evidencia debe ser un JSON temporal con ruta absoluta.");
    const absoluteEvidence = path.resolve(evidencePath);
    const relativeEvidence = path.relative(root, absoluteEvidence);
    requireCondition(relativeEvidence === ".." || relativeEvidence.startsWith(".." + path.sep), "la evidencia no puede guardarse dentro del repositorio.");
    const evidenceStat = await lstat(absoluteEvidence);
    requireCondition(evidenceStat.isFile() && !evidenceStat.isSymbolicLink(), "el JSON de evidencia no es un archivo regular verificable.");
    siteEvidence = JSON.parse(await readFile(absoluteEvidence, "utf8"));
  }
  const artifactSha = await verifyArchive(root, archivePath, sourceSha, hosting);
  const state = validateEvidence(siteEvidence, hosting, sourceSha, artifactSha, now);
  const migrationState = await verifyPendingMigrations(root, state.installedManifestVersion, siteEvidence);
  return {
    status: "approved_for_existing_site_code_only_prepublication",
    sourceSha,
    artifactSha256: artifactSha,
    installedManifestVersion: state.installedManifestVersion,
    candidateManifestVersion: state.candidateManifestVersion,
    pendingMigrations: migrationState.pendingMigrations,
    additiveStatements: migrationState.additiveStatements,
    strictFreshInstallGateUnchanged: true,
    databaseChangesApplied: false,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const required = ["--evidence", "--archive", "--source-sha"];
    const values = new Map();
    for (let index = 0; index < args.length; index += 2) {
      if (!required.includes(args[index]) || !args[index + 1] || values.has(args[index])) reject("argumentos incompletos o desconocidos.");
      values.set(args[index], args[index + 1]);
    }
    if (required.some(key => !values.has(key)) || values.size !== required.length) reject("uso: npm run verify:hosting:existing-site-code-only -- --evidence <json> --archive <tar.gz> --source-sha <sha40>");
    const result = await verifyExistingSiteCodeOnly({ evidencePath: values.get("--evidence"), archivePath: values.get("--archive"), sourceSha: values.get("--source-sha") });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    process.stderr.write((error?.message || "La verificación existente no pudo confirmarse.") + "\n");
    process.exitCode = 1;
  }
}
