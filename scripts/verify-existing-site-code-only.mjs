import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, readdir, lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostingStatements } from "./hosting-migration-audit.mjs";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const manifestPath = "lib/mcp/schema/manifest.generated.ts";
const migrationName = /^([0-9]{4})_[a-z0-9_]+\.sql$/;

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

function manifestComparableSql(value) {
  const normalized = normalizedSql(value);
  return normalized.replace(/^(create\s+(?:unique\s+)?(?:table|index|trigger))(?!\s+if\s+not\s+exists)\s+/, "$1 if not exists ");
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

export function validatePrivateSiteAudience(access, databaseTables = []) {
  requireCondition(access?.mode === "custom" && access?.policyMode === "custom", "la política no acredita acceso privado mediante allowlist.");
  const onlyOwner = Array.isArray(access.users) && access.users.length === 1 && access.users[0]?.role === "owner"
    && (access.users[0]?.pending === false || access.users[0]?.pending === undefined || access.users[0]?.pending === null)
    && access.users[0]?.external !== true;
  requireCondition(onlyOwner, "la allowlist debe contener únicamente al propietario como usuario de cuenta; no se aceptan editores ni otros usuarios internos.");
  requireCondition([access.workspaceGroups, access.tenantGroups, access.groups].every(value => value === 0), "la audiencia incluye grupos de espacio de trabajo o tenant.");
  requireCondition(Number.isInteger(access.externalVisitors) && access.externalVisitors >= 0
    && Number.isInteger(access.applicationMembers) && access.applicationMembers >= 0
    && access.externalVisitors === access.applicationMembers,
    "los visitantes externos de solo lectura no coinciden con las membresías personales registradas; la aplicación debe denegar por defecto a visitantes sin membresía.");
  if (access.externalVisitors > 0) requireCondition(databaseTables.includes("app_users"), "la audiencia externa requiere la tabla de membresías personales instalada.");
  return true;
}

/** The public Sites table overview may omit names; the authenticated D1 inspector is authoritative for schema completeness. */
export function validateAuthenticatedSchemaEvidence(database, compatibility, expectedPendingObjects) {
  requireCondition(Array.isArray(database?.tables) && database.tables.includes("mcp_schema_installation"), "el overview de D1 no incluye el marcador MCP.");
  requireCondition(compatibility?.compatible === true
    && Array.isArray(compatibility.conflicts) && compatibility.conflicts.length === 0
    && Array.isArray(compatibility.objectsToAdd),
  "el diagnóstico autenticado no confirma compatibilidad sin conflictos.");
  if (expectedPendingObjects === undefined) {
    requireCondition(compatibility.ready === true && compatibility.objectsToAdd.length === 0,
      "el diagnóstico autenticado no confirma que todos los objetos del manifiesto estén presentes y compatibles.");
    return true;
  }
  const actual = compatibility.objectsToAdd.map(item => ({ kind: item?.kind, name: item?.name }));
  const expected = expectedPendingObjects.map(item => ({ kind: item.kind, name: item.name }));
  actual.sort((left, right) => `${left.kind}:${left.name}`.localeCompare(`${right.kind}:${right.name}`));
  expected.sort((left, right) => `${left.kind}:${left.name}`.localeCompare(`${right.kind}:${right.name}`));
  requireCondition(sameJson(actual, expected) && compatibility.ready === (expected.length === 0),
    "el instalador no informa exactamente la cadena aditiva pendiente validada desde la fuente.");
  return true;
}

function pendingObjectsFromManifest(manifest, installedVersion) {
  return manifest.steps
    .filter(step => migrationVersion(step.file) > installedVersion)
    .map(step => ({ kind: step.kind, name: migrationObjectName(step) }));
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

function verifyManifestDigest(manifest, label) {
  requireCondition(manifest && typeof manifest === "object" && typeof manifest.digest === "string", `${label} no contiene digest verificable.`);
  const { digest, ...payload } = manifest;
  requireCondition(sha256(JSON.stringify(payload)) === digest, `${label} tiene un digest inconsistente.`);
}

function migrationVersion(filename) {
  const match = String(filename).match(migrationName);
  requireCondition(match, `nombre de migración inválido: ${filename}`);
  return Number(match[1]);
}

function parseManifestSource(content, label) {
  const source = content.match(/export const MCP_SCHEMA_MANIFEST = ([\s\S]*?) as const;/)?.[1];
  requireCondition(source, `${label} no contiene un manifiesto MCP parseable.`);
  let manifest;
  try { manifest = JSON.parse(source); } catch { reject(`${label} no contiene JSON MCP válido.`); }
  verifyManifestDigest(manifest, label);
  requireCondition(Number.isInteger(manifest.version) && Array.isArray(manifest.sourceMigrations) && Array.isArray(manifest.steps), `${label} tiene una forma de manifiesto inválida.`);
  return manifest;
}

function gitOutput(root, args, message, maxBuffer = 16 * 1024 * 1024) {
  try { return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer }).trim(); }
  catch { reject(message); }
}

function manifestFromCommit(root, commit) {
  requireCondition(/^[a-f0-9]{40}$/.test(commit || ""), "el SHA publicado no es verificable.");
  const content = gitOutput(root, ["show", `${commit}:${manifestPath}`], "no se pudo leer el manifiesto del release publicado desde el historial privado de Sites.", 32 * 1024 * 1024);
  return parseManifestSource(content, "el manifiesto del release publicado");
}

function manifestAtCommit(root, commit, label) {
  const content = gitOutput(root, ["show", `${commit}:${manifestPath}`], `no se pudo leer ${label} desde el historial privado de Sites.`, 32 * 1024 * 1024);
  return parseManifestSource(content, label);
}

function validateManifestLineage(candidate, installed, baseline) {
  verifyManifestDigest(candidate, "el manifiesto candidato");
  requireCondition(candidate.version === MCP_SCHEMA_MANIFEST.version && candidate.digest === MCP_SCHEMA_MANIFEST.digest, "el manifiesto inyectado no es el manifiesto generado de la fuente.");
  const candidateVersions = candidate.sourceMigrations.map(migrationVersion);
  requireCondition(candidateVersions.length > 0 && candidateVersions.at(-1) === candidate.version, "la versión del manifiesto no coincide con su última migración.");
  requireCondition(new Set(candidateVersions).size === candidateVersions.length && candidateVersions.every((version, index) => index === 0 || candidateVersions[index - 1] < version), "el linaje candidato repite o desordena migraciones.");
  const baselineVersions = baseline.sourceMigrations.map(migrationVersion);
  requireCondition(baseline.version === installed && baselineVersions.at(-1) === installed, "el manifiesto publicado no acredita la versión de D1 instalada.");
  requireCondition(sameJson(candidate.sourceMigrations.filter(file => migrationVersion(file) <= installed), baseline.sourceMigrations), "la lista de migraciones previas al esquema instalado cambió desde el release publicado.");
  requireCondition(sameJson(candidate.steps.filter(step => migrationVersion(step.file) <= installed), baseline.steps), "los pasos del esquema instalado cambiaron respecto del release publicado.");
  requireCondition(candidate.version >= installed, "D1 tiene un manifiesto más nuevo que el candidato.");
  const pendingVersions = candidateVersions.filter(version => version > installed);
  const expectedVersions = Array.from({ length: candidate.version - installed }, (_, index) => installed + index + 1);
  requireCondition(sameJson(pendingVersions, expectedVersions), "la cadena pendiente tiene saltos de versión o migraciones faltantes.");
  return candidate.sourceMigrations.filter(file => migrationVersion(file) > installed);
}

function validateEvidence(evidence, hosting, sourceSha, archiveSha, root, manifest, now) {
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
  const releasePinMatches = site.releasePin === site.currentSourceSha;
  if (!releasePinMatches) {
    requireCondition(/^[a-f0-9]{40}$/.test(site.releasePin || "")
      && site.pinnedReleaseSourceSha === site.releasePin
      && Number.isInteger(site.pinnedReleaseVersion) && site.pinnedReleaseVersion < site.currentVersion
      && site.pinnedReleaseDeploymentStatus === "succeeded",
    "el pin anterior no identifica una versión guardada y desplegada verificable.");
  }
  requireCondition(Number.isInteger(site.latestVersion) && site.latestVersion >= site.currentVersion, "no se pudo verificar la última versión guardada del Site.");
  requireCondition(Array.isArray(site.unpublishedVersions), "la evidencia no enumera las versiones guardadas posteriores al deployment activo.");
  const unpublished = site.unpublishedVersions;
  requireCondition(unpublished.length === site.latestVersion - site.currentVersion && unpublished.every((item, index) => {
    const validVersion = item.version === site.currentVersion + index + 1 && /^[a-f0-9]{40}$/.test(item.sourceSha || "");
    const neverAttempted = item.deploymentId === null && item.deploymentStatus === "not_attempted";
    const terminalFailure = typeof item.deploymentId === "string" && item.deploymentId.trim().length > 0 && item.deploymentStatus === "failed";
    return validVersion && (neverAttempted || terminalFailure);
  }), "hay versiones posteriores sin reconciliar o con deployments no terminales.");
  requireCondition(unpublished.every(item => gitOutput(root, ["merge-base", "--is-ancestor", item.sourceSha, sourceSha], "una versión guardada posterior no pertenece al linaje de la fuente candidata.") === ""), "una versión guardada posterior no es ancestro de la candidata.");
  requireCondition(gitOutput(root, ["merge-base", "--is-ancestor", site.currentSourceSha, sourceSha], "la fuente candidata no conserva el release publicado como ancestro.") === "", "la candidata no desciende del último release publicado.");
  const access = site.access || {};
  validatePrivateSiteAudience(access, evidence.database?.tables || []);

  const database = evidence.database || {};
  requireCondition(database.binding === "DB" && hosting.d1 === "DB", "el binding D1 no coincide con el Site.");
  const compatibility = evidence.compatibility || {};
  const marker = database.installationMarker || {};
  requireCondition(marker.rowCount === 1 && marker.id === 1 && Number.isInteger(marker.manifestVersion), "el marcador de esquema no es una fila singleton íntegra.");
  requireCondition(/^[a-f0-9]{64}$/.test(marker.manifestDigest || ""), "el digest del manifiesto instalado no es verificable.");
  requireCondition(compatibility.checkedAgainstVersion === site.currentVersion, "la compatibilidad no corresponde al release actualmente publicado.");

  const runtimeConfiguration = evidence.runtimeConfiguration || {};
  if (!releasePinMatches) {
    requireCondition(runtimeConfiguration.releaseMatches === false && runtimeConfiguration.businessWritesEnabled === false,
      "un pin anterior solo es aceptable durante una transición cuando MCP confirma que las escrituras siguen cerradas.");
  }
  const identityProof = runtimeConfiguration.identityProof || {};
  const officialWriteReadback = identityProof.method === "official-sites-environment-write-readback"
    && identityProof.variable === "MCP_SITE_PROJECT_ID"
    && identityProof.target === "canonical-site-project-id"
    && identityProof.writeSucceeded === true
    && Number.isInteger(identityProof.writeRevision)
    && identityProof.readbackSucceeded === true
    && identityProof.readbackRevision === identityProof.writeRevision
    && identityProof.currentRevision === identityProof.writeRevision
    && identityProof.present === true
    && identityProof.markedSensitive === true
    && identityProof.redacted === true;
  const officialComparator = identityProof.method === "official-same-site-comparator"
    && identityProof.scope === "same-site"
    && identityProof.source === "MCP_SITE_PROJECT_ID"
    && identityProof.target === "canonical-site-project-id"
    && identityProof.result === "match";
  requireCondition(runtimeConfiguration.siteProjectIdMatchesSite === true && (officialWriteReadback || officialComparator), "MCP_SITE_PROJECT_ID no está verificada mediante evidencia oficial de comparación o escritura y lectura persistida en la misma revisión.");

  const evidenceManifest = evidence.candidateManifest || {};
  requireCondition(evidenceManifest.version === manifest.version && evidenceManifest.digest === manifest.digest, "el manifiesto candidato no coincide con el manifiesto generado en la fuente.");
  const release = evidence.release || {};
  requireCondition(release.sourceSha === sourceSha && release.workerSha === sourceSha && release.artifactSha256 === archiveSha, "la fuente, el Worker, el artefacto y el release no corresponden exactamente.");

  const installed = marker.manifestVersion;
  const activeManifest = manifestFromCommit(root, site.currentSourceSha);
  const sourceManifest = manifestAtCommit(root, sourceSha, "el manifiesto de la candidata");
  requireCondition(sourceManifest.version === manifest.version && sourceManifest.digest === manifest.digest, "el manifiesto candidato no coincide con el commit exacto de la fuente.");
  let baseline = activeManifest;
  let stagedSchemaPublication = false;
  if (releasePinMatches) {
    requireCondition(compatibility.manifestVersion === installed, "el diagnóstico autenticado no inspeccionó la versión instalada del esquema.");
    validateAuthenticatedSchemaEvidence(database, compatibility);
  } else {
    stagedSchemaPublication = true;
    baseline = manifestFromCommit(root, site.releasePin);
    requireCondition(baseline.version === installed, "el pin anterior no corresponde a la versión instalada de D1.");
    requireCondition(activeManifest.version === manifest.version && activeManifest.digest === manifest.digest,
      "una publicación en transición debe conservar exactamente el manifiesto del release de esquema ya desplegado.");
    requireCondition(compatibility.manifestVersion === manifest.version,
      "el inspector no corresponde al manifiesto de esquema del release desplegado.");
    const expectedPendingObjects = pendingObjectsFromManifest(manifest, installed);
    requireCondition(expectedPendingObjects.length > 0, "no se admite un pin anterior sin una migración aditiva pendiente.");
    validateAuthenticatedSchemaEvidence(database, compatibility, expectedPendingObjects);
  }
  requireCondition(marker.manifestDigest === baseline.digest, "el digest del manifiesto instalado no coincide con el release publicado y su versión.");
  requireCondition(gitOutput(root, ["merge-base", "--is-ancestor", site.releasePin, site.currentSourceSha], "el pin anterior no es ancestro del release desplegado.") === "", "el release desplegado no desciende del pin anterior de transición.");
  const pendingMigrations = validateManifestLineage(manifest, installed, baseline);
  return { installedManifestVersion: installed, candidateManifestVersion: manifest.version, pendingMigrations, stagedSchemaPublication };
}

function migrationObjectName(step) {
  return step.kind === "create" ? step.name : step.table + "." + step.column;
}

function classifyAdditiveMigration(statement) {
  requireCondition(statement.schemaOnly === true, "una migración pendiente incluye DML o una operación no estructural.");
  const sql = normalizedSql(statement.sql);
  const table = sql.match(/^create table (?:if not exists )?([a-z_][a-z0-9_]*)\s*\(/);
  if (table) return { kind: "create", objectType: "table", name: table[1], table: table[1] };
  const index = sql.match(/^create (?:unique )?index (?:if not exists )?([a-z_][a-z0-9_]*) on ([a-z_][a-z0-9_]*)\b/);
  if (index) return { kind: "create", objectType: "index", name: index[1], table: index[2] };
  const trigger = sql.match(/^create trigger (?:if not exists )?([a-z_][a-z0-9_]*) after (insert|update|delete) on ([a-z_][a-z0-9_]*) begin update mcp_installation set business_revision=business_revision\+1 where id=1; end$/);
  if (trigger) {
    requireCondition(trigger[1] === `mcp_revision_${trigger[3]}_${trigger[2]}`, "el trigger pendiente no coincide con la única operación metadata-only admitida.");
    return { kind: "create", objectType: "trigger", name: trigger[1], table: trigger[3] };
  }
  const column = sql.match(/^alter table ([a-z_][a-z0-9_]*) add (?:column )?([a-z_][a-z0-9_]*) (integer|real|numeric|text|blob)([\s\S]*)$/);
  if (column) {
    let suffix = column[4].trim(); let hasDefault = false; let notNull = false;
    while (suffix) {
      const defaultMatch = suffix.match(/^default\s+('(?:''|[^'])*'|"(?:""|[^"])*"|-?[0-9]+(?:\.[0-9]+)?|true|false|null)(?:\s+|$)/);
      if (defaultMatch && !hasDefault) {
        hasDefault = true;
        if (notNull && /^null$/i.test(defaultMatch[1])) reject("una columna NOT NULL no puede tener DEFAULT NULL.");
        suffix = suffix.slice(defaultMatch[0].length).trim();
        continue;
      }
      const notNullMatch = suffix.match(/^not null(?:\s+|$)/);
      if (notNullMatch && !notNull) { notNull = true; suffix = suffix.slice(notNullMatch[0].length).trim(); continue; }
      reject("una columna pendiente usa una constraint no compatible con una adición segura.");
    }
    requireCondition(!notNull || hasDefault, "una columna NOT NULL sin valor predeterminado no es compatible con filas existentes.");
    return { kind: "add_column", name: column[1] + "." + column[2], table: column[1], column: column[2] };
  }
  reject("una migración pendiente contiene una instrucción no aditiva o no reconocida.");
}

async function verifyPendingMigrations(root, installedVersion, evidence, manifest, pendingNames) {
  const manifestSources = manifest.sourceMigrations;
  requireCondition(Array.isArray(manifestSources), "el manifiesto candidato no declara su linaje de migraciones.");
  const tables = new Set(evidence.database.tables);
  const tablesCreated = new Set();
  const columns = Object.fromEntries(Object.entries(evidence.database.columns || {}).map(([table, names]) => [table, Array.isArray(names) ? [...names] : names]));
  const seenNames = new Set();
  let statementCount = 0;
  const databaseObjects = Array.isArray(evidence.database.objects) ? evidence.database.objects : null;
  const createdObjects = new Set();

  for (const filename of pendingNames) {
    const fullPath = path.join(root, "drizzle", filename);
    const source = await readFile(fullPath, "utf8");
    const parsed = hostingStatements(source);
    requireCondition(parsed.length > 0, "una migración pendiente está vacía.");
    const actualSteps = parsed.map(classifyAdditiveMigration);
    const sourceSteps = manifest.steps.filter(step => step.file === filename);
    requireCondition(sourceSteps.length === parsed.length && parsed.every((statement, index) => manifestComparableSql(statement.sql) === manifestComparableSql(sourceSteps[index]?.sql || "")), "el SQL pendiente no coincide exactamente con las sentencias del manifiesto generado.");
    const manifestSteps = sourceSteps.map(step => ({ kind: step.kind, objectType: step.objectType || null, name: migrationObjectName(step), table: step.kind === "add_column" ? step.table : null, column: step.kind === "add_column" ? step.column : null }));
    const actualManifestSteps = actualSteps.map(step => ({ kind: step.kind, objectType: step.objectType || null, name: step.name, table: step.kind === "add_column" ? step.table : null, column: step.kind === "add_column" ? step.column : null }));
    requireCondition(sameJson(actualManifestSteps, manifestSteps), "el manifiesto no corresponde exactamente a las instrucciones estructurales pendientes.");
    statementCount += parsed.length;
    for (const step of actualSteps) {
      requireCondition(!seenNames.has(step.name), "una migración pendiente repite un objeto o columna.");
      seenNames.add(step.name);
      if (step.kind === "create") {
        if (step.objectType === "table") {
          requireCondition(!tables.has(step.table), "una tabla pendiente ya existe en D1; debe volver a inspeccionarse con el instalador.");
          tables.add(step.table);
          tablesCreated.add(step.table);
        } else {
          requireCondition(tables.has(step.table), "un índice o trigger pendiente hace referencia a una tabla que no existe en D1 ni en la cadena aditiva.");
          if (!tablesCreated.has(step.table)) {
            requireCondition(databaseObjects !== null, "la evidencia debe enumerar índices y triggers existentes cuando una adición los crea sobre una tabla instalada.");
            requireCondition(!databaseObjects.some(object => object.name === step.name) && !createdObjects.has(step.name), "un índice o trigger pendiente ya existe en D1 o en esta cadena.");
          }
          createdObjects.add(step.name);
        }
      } else {
        requireCondition(tables.has(step.table), "una columna pendiente hace referencia a una tabla que no existe en D1 ni en la cadena aditiva.");
        const tableCreatedInPending = manifest.steps.some(candidate => candidate.kind === "create" && candidate.objectType === "table" && candidate.name === step.table && migrationVersion(candidate.file) > installedVersion && migrationVersion(candidate.file) <= migrationVersion(filename));
        if (!tableCreatedInPending) requireCondition(Array.isArray(columns[step.table]) && !columns[step.table].includes(step.column), `una columna pendiente ya existe o no pudo verificarse en D1 (${step.table}.${step.column}).`);
        const priorAddedColumn = manifest.steps.some(candidate => candidate.kind === "add_column" && candidate.table === step.table && candidate.column === step.column && migrationVersion(candidate.file) > installedVersion && migrationVersion(candidate.file) < migrationVersion(filename));
        requireCondition(!priorAddedColumn, "una columna pendiente se agrega más de una vez en la cadena.");
        if (!Array.isArray(columns[step.table])) columns[step.table] = [];
        columns[step.table].push(step.column);
      }
    }
  }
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
  const state = validateEvidence(siteEvidence, hosting, sourceSha, artifactSha, root, manifest, now);
  const migrationState = await verifyPendingMigrations(root, state.installedManifestVersion, siteEvidence, manifest, state.pendingMigrations);
  return {
    status: state.stagedSchemaPublication ? "approved_for_existing_site_staged_schema_prepublication" : "approved_for_existing_site_code_only_prepublication",
    sourceSha,
    artifactSha256: artifactSha,
    installedManifestVersion: state.installedManifestVersion,
    candidateManifestVersion: state.candidateManifestVersion,
    pendingMigrations: migrationState.pendingMigrations,
    additiveStatements: migrationState.additiveStatements,
    stagedSchemaPublication: state.stagedSchemaPublication,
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
