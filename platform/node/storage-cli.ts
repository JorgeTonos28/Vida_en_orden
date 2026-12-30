import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSyntheticBackup, restoreSyntheticBackup, verifySyntheticBackup } from "../sqlite/backup.ts";
import { applySyntheticMigrations, initializeSyntheticStore, openSyntheticStore, verifyIntegrity, verifyMigrations, verifySyntheticMetadata } from "../sqlite/store.ts";
import { syntheticDirectory } from "./config.ts";

function backupDirectory(env: Record<string, string | undefined>) {
  const value = env.VEO_BACKUP_DIR;
  if (!value || !isAbsolute(value) || resolve(value) !== value) throw new Error("An absolute backup directory is required");
  return value;
}

export function syntheticStorageCommand(command: "init" | "verify" | "restore", env: Record<string, string | undefined>): Promise<{ migrations: number }>;
export function syntheticStorageCommand(command: "migrate", env: Record<string, string | undefined>): Promise<{ applied: number; total: number }>;
export function syntheticStorageCommand(command: "backup" | "verify-backup", env: Record<string, string | undefined>): Promise<{ migrations: number; bytes: number }>;
export function syntheticStorageCommand(command: string, env: Record<string, string | undefined>): Promise<object>;
/** No implicit migration, restore, or overwrite. All commands require synthetic mode. */
export async function syntheticStorageCommand(command: string, env: Record<string, string | undefined>) {
  const directory = syntheticDirectory(env);
  if (command === "init") {
    const store = initializeSyntheticStore(directory);
    try { return { migrations: verifyMigrations(store.sqlite) }; } finally { store.close(); }
  }
  if (command === "restore") {
    const store = await restoreSyntheticBackup(backupDirectory(env), directory);
    try { verifyIntegrity(store.sqlite); return { migrations: verifyMigrations(store.sqlite) }; } finally { store.close(); }
  }
  if (command === "verify-backup") {
    const manifest = await verifySyntheticBackup(backupDirectory(env));
    return { migrations: manifest.migrations, bytes: manifest.bytes };
  }
  if (!["verify", "migrate", "backup"].includes(command)) throw new Error("Unsupported storage command");
  const store = openSyntheticStore(directory);
  try {
    if (command === "migrate") return applySyntheticMigrations(store.sqlite);
    const migrations = verifyMigrations(store.sqlite);
    verifySyntheticMetadata(store.sqlite);
    verifyIntegrity(store.sqlite);
    if (command === "backup") {
      const manifest = await createSyntheticBackup(store, backupDirectory(env));
      return { migrations, bytes: manifest.bytes };
    }
    return { migrations };
  } finally { store.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error("Expected one command");
    console.log(JSON.stringify({ status: "ok", ...await syntheticStorageCommand(process.argv[2], process.env) }));
  } catch {
    console.error("Synthetic storage command failed");
    process.exitCode = 1;
  }
}
