import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { AssetFetcher } from "./contracts";

const mime: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  webmanifest: "application/manifest+json",
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  woff2: "font/woff2",
  txt: "text/plain; charset=utf-8",
  ico: "image/x-icon",
};

export class ClientAssets implements AssetFetcher {
  constructor(private readonly directory: string) {}
  async fetch(request: Request) {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response(null, { status: 400 });
    }
    const segments = pathname.split("/").filter(Boolean);
    if (segments.some((s) => s.startsWith(".") || /[\\:\0]/.test(s)))
      return new Response(null, { status: 404 });
    const root = await realpath(this.directory);
    const name = segments.at(-1) ?? "";
    const isAssetDir = ["assets", "fonts"].includes(segments[0]);
    const isClientRoute = !name.includes(".") && !isAssetDir;
    const relative = isClientRoute ? "index.html" : segments.join("/");
    let file: string;
    try {
      file = await realpath(path.join(root, relative));
    } catch (error) {
      if (
        ["ENOENT", "ENOTDIR"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      ) {
        if (!isAssetDir && name.includes(".") && segments.length >= 2) {
          try {
            file = await realpath(path.join(root, "index.html"));
          } catch {
            return new Response(null, { status: 404 });
          }
        } else {
          return new Response(null, { status: 404 });
        }
      } else {
        throw error;
      }
    }
    const fromRoot = path.relative(root, file);
    if (
      fromRoot.startsWith("..") ||
      path.isAbsolute(fromRoot) ||
      !(await stat(file)).isFile()
    )
      return new Response(null, { status: 404 });
    const ext = path.extname(file).slice(1);
    const headers = {
      "Content-Type": mime[ext] ?? "application/octet-stream",
      "Cache-Control":
        segments[0] === "assets"
          ? "public,max-age=31536000,immutable"
          : "no-cache",
    };
    const body =
      request.method === "HEAD"
        ? null
        : (Readable.toWeb(
            createReadStream(file),
          ) as ReadableStream<Uint8Array>);
    return new Response(body, { headers });
  }
}
