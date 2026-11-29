import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, rename, rm, type FileHandle } from "node:fs/promises";
import { join, dirname } from "node:path";
import { Readable } from "node:stream";
import type {
  ObjectMetadata,
  ObjectInfo,
  ObjectStore,
  StoredObject,
} from "./contracts";

const MAX_METADATA = 16_384;
async function metadata(file: FileHandle) {
  const header = Buffer.alloc(4);
  if ((await file.read(header, 0, 4, 0)).bytesRead !== 4)
    throw new Error("Incomplete object header");
  const length = header.readUInt32BE();
  if (length > MAX_METADATA) throw new Error("Invalid object header");
  const encoded = Buffer.alloc(length);
  if ((await file.read(encoded, 0, length, 4)).bytesRead !== length)
    throw new Error("Incomplete object metadata");
  const start = 4 + length;
  const attributes: ObjectMetadata = JSON.parse(encoded.toString("utf8"));
  const info: ObjectInfo = {
    ...attributes,
    size: (await file.stat()).size - start,
  };
  if (info.size < 0) throw new Error("Invalid object size");
  return { start, info };
}

export class FileObjects implements ObjectStore {
  constructor(private readonly root: string) {}
  private filename(key: string) {
    // The same mapping works for keys containing separators on every operating system.
    const hash = createHash("sha256").update(key).digest("hex");
    return join(this.root, hash.slice(0, 2), hash.slice(2));
  }

  async put(
    key: string,
    value: string | Uint8Array | ArrayBuffer,
    attributes: ObjectMetadata = {},
  ) {
    const filename = this.filename(key);
    const encoded = Buffer.from(JSON.stringify(attributes));
    if (encoded.length > MAX_METADATA)
      throw new Error("Object metadata is too large");
    const header = Buffer.alloc(4);
    header.writeUInt32BE(encoded.length);
    const body = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
    await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
    const temporary = filename + "." + randomUUID() + ".tmp";
    const file = await open(temporary, "wx", 0o600);
    try {
      try {
        await file.writeFile(header);
        await file.writeFile(encoded);
        await file.writeFile(body);
        await file.sync();
      } finally {
        await file.close();
      }
      // One rename replaces bytes and metadata together, even during another read.
      await rename(temporary, filename);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async openObject(key: string) {
    try {
      return await open(this.filename(key), "r");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async head(key: string): Promise<ObjectInfo | null> {
    const file = await this.openObject(key);
    if (!file) return null;
    try {
      return (await metadata(file)).info;
    } finally {
      await file.close();
    }
  }
  async get(key: string): Promise<StoredObject | null> {
    const file = await this.openObject(key);
    if (!file) return null;
    try {
      const { start, info } = await metadata(file);
      const response = new Response(
        Readable.toWeb(
          file.createReadStream({ start }),
        ) as ReadableStream<Uint8Array>,
      );
      return {
        ...info,
        body: response.body!,
        arrayBuffer: () => response.arrayBuffer(),
        text: () => response.text(),
      };
    } catch (error) {
      await file.close();
      throw error;
    }
  }
  async delete(key: string) {
    await rm(this.filename(key), { force: true });
  }
}
