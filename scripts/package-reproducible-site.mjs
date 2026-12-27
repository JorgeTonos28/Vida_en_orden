/** Normalize the official code-only Site package. No build, push or deployment. */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, lstatSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packageExistingSiteUpdate } from "./package-existing-site-update.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [archiveArg, helper, mode, ...extra] = process.argv.slice(2);
if (!archiveArg || !path.isAbsolute(archiveArg) || !helper || !path.isAbsolute(helper)
  || !["candidate", "recovery-read-only"].includes(mode) || extra.length) {
  throw Error("Uso: node scripts/package-reproducible-site.mjs <archivo absoluto> <helper Sites absoluto> <candidate|recovery-read-only>");
}
const archive = path.resolve(archiveArg), manifestPath = archive + ".manifest.json";
if (path.relative(root, archive).split(path.sep)[0] !== ".." || existsSync(archive) || existsSync(manifestPath))
  throw Error("El destino debe ser nuevo y estar fuera del repositorio.");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
if (!/^[a-f0-9]{40}$/.test(commit) || git("status", "--porcelain")) throw Error("Se requiere una fuente comprometida y limpia.");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const temp = mkdtempSync(path.join(tmpdir(), "veo-reproducible-"));
try {
  const original = path.join(temp, "official.tar.gz");
  await packageExistingSiteUpdate({ project: root, archive: original, sitesPackageHelper: helper });
  execFileSync("tar", ["-xzf", original, "-C", temp]);
  const files = [];
  function walk(directory, prefix) {
    for (const name of readdirSync(directory).sort()) {
      const full = path.join(directory, name), relative = prefix + "/" + name, info = lstatSync(full);
      if (info.isDirectory()) walk(full, relative);
      else if (info.isFile()) {
        if (relative.endsWith(".sql") || relative.includes("/drizzle/")) throw Error("SQL no permitido en el paquete.");
        const bytes = readFileSync(full);
        files.push({ path: relative, size: bytes.length, sha256: hash(bytes) });
      } else throw Error("Entrada de archivo no admitida.");
    }
  }
  walk(path.join(temp, "dist"), "dist");
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const tar = path.join(temp, "normalized.tar");
  execFileSync("tar", ["--sort=name", "--format=posix", "--pax-option=delete=atime,delete=ctime,exthdr.name=%d/PaxHeaders/%f",
    "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner", "--mode=u+rwX,go+rX,go-w", "-cf", tar, "-C", temp, "dist"]);
  const fd = openSync(archive, "wx", 0o600);
  try {
    const result = spawnSync("gzip", ["-n", "-9", "-c", tar], { stdio: ["ignore", fd, "pipe"] });
    if (result.status !== 0) throw Error("No se pudo comprimir el paquete.");
  } finally { closeSync(fd); }
  const manifest = { format: 1, sourceCommit: commit, mode, archiveSha256: hash(readFileSync(archive)),
    contentSha256: hash(JSON.stringify(files)), fileCount: files.length, files };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({ archive, manifest: manifestPath, sourceCommit: commit, mode,
    archiveSha256: manifest.archiveSha256, contentSha256: manifest.contentSha256, fileCount: files.length }));
} finally { rmSync(temp, { recursive: true, force: true }); }
