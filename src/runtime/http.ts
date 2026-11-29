import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { closeStoreEvents } from "../server/core/events";
import type { Store } from "./store";

export async function serveRequest(
  store: Store,
  req: IncomingMessage,
  res: ServerResponse,
  origin: string,
  trustedProxy?: string,
) {
  const remote = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  const forwarded = req.headers["x-real-ip"];
  const clientIp =
    trustedProxy &&
    remote === trustedProxy &&
    typeof forwarded === "string" &&
    isIP(forwarded)
      ? forwarded
      : remote;
  const target = new URL(req.url ?? "/", origin);
  if (
    target.origin !== origin ||
    !req.url?.startsWith("/") ||
    req.url.startsWith("//")
  ) {
    res.writeHead(400).end();
    return;
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value))
      value.forEach((item) => headers.append(key, item));
    else if (value !== undefined) headers.set(key, value);
  }
  const abortController = new AbortController();
  const onClose = () => abortController.abort();
  res.once("close", onClose);
  const init: RequestInit & { duplex?: "half" } = {
    method: req.method,
    headers,
    signal: abortController.signal,
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
    init.duplex = "half";
  }
  try {
    const result = await store.fetch(new Request(target, init), clientIp);
    res.statusCode = result.status;
    result.headers.forEach((value, key) => {
      if (key !== "set-cookie") res.setHeader(key, value);
    });
    const cookies = result.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    const streaming = result.headers
      .get("content-type")
      ?.startsWith("text/event-stream");
    if (streaming) res.flushHeaders();
    if (result.body && req.method !== "HEAD") {
      try {
        await pipeline(
          Readable.fromWeb(result.body as import("node:stream/web").ReadableStream),
          res,
        );
      } catch (error) {
        if (!abortController.signal.aborted && !res.destroyed) throw error;
      }
    } else {
      await result.body?.cancel();
      res.end();
    }
  } finally {
    res.off("close", onClose);
  }
}
export async function listenStore(
  store: Store,
  {
    host = "127.0.0.1",
    port = 3000,
    publicOrigin,
    trustProxyIp,
  }: {
    host?: string;
    port?: number;
    publicOrigin?: string;
    trustProxyIp?: string;
  } = {},
) {
  let configuredOrigin = "";
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
    ) {
      throw new Error(
        "PUBLIC_ORIGIN must be an HTTPS origin. Local loopback also supports HTTP.",
      );
    }
    configuredOrigin = url.origin;
  }
  const server = createServer((req, res) => {
    const localPort = (server.address() as AddressInfo).port;
    let origin = configuredOrigin;
    if (!origin) {
      const allowed = ["localhost", "127.0.0.1", "[::1]"].map(
        (name) => name + ":" + localPort,
      );
      if (!allowed.includes(req.headers.host ?? "")) {
        res.writeHead(400).end("Set PUBLIC_ORIGIN for this host.");
        return;
      }
      origin = "http://" + req.headers.host;
    }
    void serveRequest(store, req, res, origin, trustProxyIp).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => {
      server.off("error", fail);
      ok();
    });
  });
  return {
    url:
      configuredOrigin ||
      "http://" +
        (host.includes(":") ? "[" + host + "]" : host) +
        ":" +
        (server.address() as AddressInfo).port,
    async close() {
      closeStoreEvents(store.env.DB);
      await new Promise<void>((ok, fail) =>
        server.close((error) => (error ? fail(error) : ok())),
      );
      await store.close();
    },
  };
}
