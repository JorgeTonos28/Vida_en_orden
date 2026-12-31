import { createHash } from "node:crypto";
import { createReadStream, constants as fsConstants, closeSync, copyFileSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { createSyntheticDirectory, openSyntheticStore, schemaFingerprint, syntheticDatabaseName, verifyIntegrity, verifyMigrations, verifySyntheticMetadata, writeSyntheticMarker, type SyntheticStore } from "./store.ts";

const snapshotName = "snapshot.sqlite";
const manifestName = "manifest.json";
type Manifest = { format: 1; mode: "synthetic"; createdAt: string; installationId: string; bytes: number; sha256: string; schema: string; migrations: number };

function realDirectory(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path || !lstatSync(path).isDirectory() || relative(path, realpathSync(path)) !== "") {
    throw new Error("A real absolute directory is required");
  }
}

function regularFile(path: string) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("A regular backup file is required");
}

async function fileHash(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function inspectSnapshot(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    verifyIntegrity(db);
    verifySyntheticMetadata(db);
    return { schema: schemaFingerprint(db), migrations: verifyMigrations(db) };
  } finally { db.close(); }
}

/** The SQLite online backup API includes committed WAL pages in a consistent snapshot. */
export async function createSyntheticBackup(store: SyntheticStore, destination: string): Promise<Manifest> {
  if (!isAbsolute(destination) || resolve(destination) !== destination) throw new Error("An absolute backup destination is required");
  realDirectory(dirname(destination));
  mkdirSync(destination, { mode: 0o700 });
  realDirectory(destination);
  const snapshot = join(destination, snapshotName);
  const fd = openSync(snapshot, "wx", 0o600);
  closeSync(fd);
  await backup(store.sqlite, snapshot);
  const inspection = inspectSnapshot(snapshot);
  const manifest: Manifest = {
    format: 1, mode: "synthetic", createdAt: new Date().toISOString(), installationId: store.installationId,
    bytes: statSync(snapshot).size, sha256: await fileHash(snapshot), ...inspection,
  };
  writeFileSync(join(destination, manifestName), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return manifest;
}

export async function verifySyntheticBackup(directory: string): Promise<Manifest> {
  realDirectory(directory);
  const snapshot = join(directory, snapshotName), manifestPath = join(directory, manifestName);
  regularFile(snapshot);
  regularFile(manifestPath);
  const value = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<Manifest>;
  if (value.format !== 1 || value.mode !== "synthetic" || typeof value.installationId !== "string" ||
      !/^veo_[a-f0-9]{32}$/.test(value.installationId) || typeof value.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.sha256) || value.bytes !== statSync(snapshot).size || await fileHash(snapshot) !== value.sha256) {
    throw new Error("Invalid backup manifest or snapshot checksum");
  }
  const inspection = inspectSnapshot(snapshot);
  if (value.schema !== inspection.schema || value.migrations !== inspection.migrations) throw new Error("Backup schema does not match the manifest");
  return value as Manifest;
}

/** Restore only to a new directory. Existing installations are never overwritten. */
export async function restoreSyntheticBackup(directory: string, destination: string) {
  const manifest = await verifySyntheticBackup(directory);
  createSyntheticDirectory(destination);
  const target = join(destination, syntheticDatabaseName);
  copyFileSync(join(directory, snapshotName), target, fsConstants.COPYFILE_EXCL);
  if (await fileHash(target) !== manifest.sha256) throw new Error("Restored snapshot checksum mismatch");
  const inspection = inspectSnapshot(target);
  if (inspection.schema !== manifest.schema) throw new Error("Restored schema mismatch");
  writeSyntheticMarker(destination, manifest.installationId);
  return openSyntheticStore(destination);
}
