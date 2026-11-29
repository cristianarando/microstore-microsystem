import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decode } from "fast-png";
import { openStore, listenStore } from "../dist/server/index.js";
const dataDir = await mkdtemp(join(tmpdir(), "microstore-artifact-"));
const server = await listenStore(await openStore({dataDir}), {port:0, publicOrigin:""});
const get = path => fetch(server.url + path);
try {
  const html = await (await get("/admin")).text();
  assert.match(html, /lang="es-BO"/);
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]);
  assert.ok(assets.length >= 2);
  for (const asset of assets) assert.equal((await get(asset)).status, 200);
  assert.equal((await get("/assets/missing.js")).status, 404);
  for (const size of [192,512]) assert.equal(decode(new Uint8Array(await (await get("/icon-" +size+".png")).arrayBuffer())).width, size);
  const sw = await (await get("/sw.js")).text();
  assert.ok(sw.includes(assets[0]) && sw.includes("/offline-shell.html"));
  assert.equal((await (await get("/manifest.webmanifest")).json()).lang,"es-BO");
  assert.equal((await (await get("/api/v1/health")).json()).ok,true);
  console.log("Verified built Node server, SQLite, client, icons and offline shell over HTTP.");
} finally {await server.close(); await rm(dataDir,{recursive:true,force:true});}
