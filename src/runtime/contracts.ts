/** Storage contracts used by retail commands and queries. */
export type Row = Record<string, unknown>;

export interface PreparedStatement {
  bind(...parameters: unknown[]): PreparedStatement;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<void>;
}

export interface Database {
  prepare(query: string): PreparedStatement;
  batch(statements: PreparedStatement[]): Promise<unknown>;
}

export interface ObjectMetadata {
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}
export type ObjectInfo = ObjectMetadata & { size: number };
export type StoredObject = ObjectInfo & {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
};

export interface ObjectStore {
  put(
    key: string,
    value: string | Uint8Array | ArrayBuffer,
    metadata?: ObjectMetadata,
  ): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  head(key: string): Promise<ObjectInfo | null>;
  delete(key: string): Promise<void>;
}

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}
