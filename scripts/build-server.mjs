import { build } from "esbuild";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const client = "dist/client";
await copyFile(
  path.join(client, "index.html"),
  path.join(client, "offline-shell.html"),
);
const entries = await readdir(client, { recursive: true, withFileTypes: true });
const core = entries
  .filter((entry) => entry.isFile())
  .map(
    (entry) =>
      "/" +
      path
        .relative(client, path.join(entry.parentPath, entry.name))
        .replaceAll("\\", "/"),
  )
  .filter(
    (name) =>
      name.startsWith("/assets/") ||
      name.startsWith("/fonts/") ||
      [
        "/offline-shell.html",
        "/manifest.webmanifest",
        "/icon.svg",
        "/icon-192.png",
        "/icon-512.png",
      ].includes(name),
  )
  .sort();
const version = createHash("sha256");
for (const name of core)
  version.update(name).update(await readFile(path.join(client, name)));
const worker = (await readFile("public/sw.js", "utf8"))
  .replace(
    'const CACHE = "microstore-dev";',
    'const CACHE = "microstore-' + version.digest("hex").slice(0, 16) + '";',
  )
  .replace("const CORE = [];", "const CORE = " + JSON.stringify(core) + ";");
await writeFile(path.join(client, "sw.js"), worker);
await mkdir("dist/server", { recursive: true });
await build({
  entryPoints: ["src/runtime/main.ts"],
  outfile: "dist/server/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
});
