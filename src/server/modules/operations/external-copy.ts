import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
  stat,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Bindings } from "../../core/contracts";
import { backupFiles, VERSION, type Snapshot } from "./integrity";

export async function copyExternal(
  env: Bindings,
  run: string,
  snapshot: Snapshot,
  encrypted: string,
  checksum: string,
) {
  const root = env.EXTERNAL_BACKUP_DIR!;
  if (!isAbsolute(root) || !(await stat(root)).isDirectory())
    throw new Error("External backup directory is unavailable");
  const directory = await mkdtemp(join(root, "." + run + ".partial-"));
  try {
    async function save(name: string, bytes: Uint8Array, expected: string) {
      const path = resolve(directory, name),
        sub = relative(directory, path);
      if (!sub || sub.startsWith("..") || isAbsolute(sub))
        throw new Error("Invalid backup path");
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
      if (
        createHash("sha256")
          .update(await readFile(path))
          .digest("hex") !== expected
      )
        throw new Error("External backup verification failed");
    }
    await save("snapshot.enc", Buffer.from(encrypted), checksum);
    const files = backupFiles(snapshot);
    for (const f of files) {
      const obj = await env.BUCKET.get(f.backup_key);
      if (!obj || obj.size !== f.size) throw new Error("Backup file missing");
      await save(
        join("media", f.key),
        new Uint8Array(await obj.arrayBuffer()),
        f.checksum,
      );
    }
    const manifest = Buffer.from(
      JSON.stringify({
        version: snapshot.version,
        release: VERSION,
        source_installation: snapshot.source_installation,
        created_at: snapshot.created_at,
        snapshot_sha256: checksum,
        media: files.map(({ key, size, checksum }) => ({
          key,
          size,
          checksum,
        })),
      }),
    );
    await save(
      "manifest.json",
      manifest,
      createHash("sha256").update(manifest).digest("hex"),
    );
    await rename(directory, join(root, run));
  } catch (error) {
    // Only clean the unique staging directory created by this attempt.
    await rm(directory, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
