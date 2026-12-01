async function request(
  input: RequestInfo | URL,
  options: RequestInit,
): Promise<Response> {
  try {
    const branch = clientBranch();
    if (branch && /\/api\/v1\/(admin|pos)\//.test(String(input))) {
      const headers = new Headers(options.headers);
      headers.set("X-Branch-Id", branch);
      options = { ...options, headers };
    }
    return await fetch(input, options);
  } catch {
    throw new Error(
      "No se pudo conectar con la tienda. Revisa tu conexión y vuelve a intentar.",
    );
  }
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export function isDefinitiveRejection(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 408, 425, 429].includes(error.status) &&
    error.code !== "IDEMPOTENCY_CONFLICT"
  );
}

export async function apiPage<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<{ items: T[]; nextCursor: string | null }> {
  if (!navigator.onLine && options.method && options.method !== "GET")
    throw new Error("Se requiere conexión para registrar operaciones.");
  const response = await request("/api/v1" + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data: any = await response.json().catch(() => {
    throw new Error(
      "La respuesta de la tienda llegó incompleta. Verifica la operación al recuperar la conexión.",
    );
  });
  if (!response.ok) {
    if (response.status === 401 && data.code === "UNAUTHORIZED")
      window.dispatchEvent(new Event("microstore-auth-expired"));
    throw new ApiError(
      data.code,
      data.detail ?? "No se pudo completar la solicitud.",
      response.status,
    );
  }
  return {
    items: Array.isArray(data) ? data : [],
    nextCursor: response.headers.get("X-Next-Cursor"),
  };
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (!navigator.onLine && options.method && options.method !== "GET")
    throw new Error("Se requiere conexión para registrar operaciones.");
  let response = await request("/api/v1" + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data: any = await response.json().catch(() => {
    throw new Error(
      "La respuesta de la tienda llegó incompleta. Verifica la operación al recuperar la conexión.",
    );
  });
  if (!response.ok) {
    if (response.status === 401 && data.code === "UNAUTHORIZED")
      window.dispatchEvent(new Event("microstore-auth-expired"));
    throw new ApiError(
      data.code,
      data.detail ?? "No se pudo completar la solicitud.",
      response.status,
    );
  }
  if (Array.isArray(data) && (!options.method || options.method === "GET")) {
    let cursor = response.headers.get("X-Next-Cursor");
    const seen = new Set<string>();
    while (cursor && seen.size < 50) {
      if (seen.has(cursor))
        throw new Error("No se pudo continuar la paginación.");
      seen.add(cursor);
      const url = new URL("/api/v1" + path, location.origin);
      url.searchParams.set("cursor", cursor);
      response = await request(url, {
        ...options,
        headers: { "Content-Type": "application/json", ...options.headers },
      });
      const page: any = await response.json();
      if (!response.ok || !Array.isArray(page))
        throw new Error(
          page.detail ?? "No se pudo cargar la siguiente página.",
        );
      data.push(...page);
      cursor = response.headers.get("X-Next-Cursor");
    }
  }
  return data;
}

let commandActor: string | null = null;
export function clientBranch() {
  return commandActor && typeof sessionStorage !== "undefined"
    ? sessionStorage.getItem("microstore-branch:" + commandActor)
    : null;
}
export function branchUrl(url: string) {
  const branch = clientBranch();
  return branch
    ? url +
        (url.includes("?") ? "&" : "?") +
        "branch=" +
        encodeURIComponent(branch)
    : url;
}
export function setCommandActor(actor: string | null) {
  commandActor = actor;
}

async function intentKey(path: string, body: unknown) {
  return hashIntent(
    (path.startsWith("/public/")
      ? ""
      : JSON.stringify(commandActor) +
        ":" +
        (clientBranch() && clientBranch() !== "principal"
          ? clientBranch() + ":"
          : "")) +
      path +
      JSON.stringify(body),
  );
}

async function hashIntent(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return (
    "microstore-intent:" +
    Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("")
  );
}

export async function acknowledgeIntent(path: string, body: unknown) {
  const storageKey = await intentKey(path, body);
  sessionStorage.removeItem(storageKey);
  sessionStorage.removeItem(storageKey + ":result");
}

export async function previousCheckoutKey(path: string, body: unknown) {
  const scoped = sessionStorage.getItem(await intentKey(path, body));
  if (scoped || path !== "/pos/checkout") return scoped;
  return sessionStorage.getItem(await hashIntent(path + JSON.stringify(body)));
}

export async function command<T = any>(
  path: string,
  body: unknown = {},
  method = "POST",
): Promise<T> {
  const storageKey = await intentKey(path, body);
  if (path === "/pos/checkout") {
    // Older builds did not namespace intents by cashier. Keep their request key
    // for server-side deduplication, but never trust their unowned cached result.
    const legacyKey = await hashIntent(path + JSON.stringify(body));
    const legacyId = sessionStorage.getItem(legacyKey);
    if (legacyId && !sessionStorage.getItem(storageKey))
      sessionStorage.setItem(storageKey, legacyId);
    sessionStorage.removeItem(legacyKey);
    sessionStorage.removeItem(legacyKey + ":result");
  }
  const important = ["/public/orders", "/pos/checkout"].includes(path),
    saved = important ? sessionStorage.getItem(storageKey + ":result") : null;
  if (saved) return JSON.parse(saved);
  const id = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
  sessionStorage.setItem(storageKey, id);
  const result = await api<T>(path, {
    method,
    signal: important ? AbortSignal.timeout(30000) : undefined,
    body: JSON.stringify(body),
    headers: { "Idempotency-Key": id },
  });
  if (important)
    sessionStorage.setItem(storageKey + ":result", JSON.stringify(result));
  else sessionStorage.removeItem(storageKey);
  return result;
}
