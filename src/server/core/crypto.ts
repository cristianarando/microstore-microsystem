import { Problem } from "./contracts";

export const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
function base64(bytes: Uint8Array) {
  // Snapshot ciphertext can be megabytes long; spreading it exceeds engine limits.
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192)
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  return btoa(chunks.join(""));
}
const unbase64 = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function encryptionKey(secret?: string) {
  if (!secret || secret.length < 32)
    throw new Problem(
      503,
      "SECRET_NOT_CONFIGURED",
      "Falta configurar la clave de seguridad de esta instalación.",
    );
  return crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(
  value: string,
  secret: string | undefined,
  purpose: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(purpose) },
    await encryptionKey(secret),
    new TextEncoder().encode(value),
  );
  return "v1." + base64(iv) + "." + base64(new Uint8Array(ciphertext));
}

// Binary envelope for receipt images. The authenticated snapshot identifies its format.
export async function sealBytes(bytes: ArrayBuffer, secret: string | undefined, purpose: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(purpose) },
    await encryptionKey(secret), bytes,
  );
  const result = new Uint8Array(iv.length + encrypted.byteLength);
  result.set(iv);
  result.set(new Uint8Array(encrypted), iv.length);
  return result.buffer;
}

export async function unsealBytes(bytes: ArrayBuffer, secret: string | undefined, purpose: string) {
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(purpose) },
    await encryptionKey(secret), bytes.slice(12),
  );
}
export async function unseal(
  value: string,
  secret: string | undefined,
  purpose: string,
) {
  const [version, iv, encrypted] = value.split(".");
  if (version !== "v1")
    throw new Problem(
      422,
      "ENCRYPTION_VERSION",
      "Formato cifrado no compatible.",
    );
  try {
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: unbase64(iv),
          additionalData: new TextEncoder().encode(purpose),
        },
        await encryptionKey(secret),
        unbase64(encrypted),
      ),
    );
  } catch {
    throw new Problem(
      503,
      "DECRYPTION_FAILED",
      "No se pudo descifrar el recurso con la clave de esta instalación.",
    );
  }
}
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes: Uint8Array) {
  let bits = 0,
    value = 0,
    result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
function decode32(value: string) {
  let bits = 0,
    buffer = 0;
  const out = [];
  for (const char of value.replace(/=+$/, "").toUpperCase()) {
    const n = alphabet.indexOf(char);
    if (n < 0) throw new Error("Invalid base32 secret");
    buffer = (buffer << 5) | n;
    bits += 5;
    if (bits >= 8) {
      out.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}
export async function totp(
  secret: string,
  step = Math.floor(Date.now() / 30000),
) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey(
    "raw",
    decode32(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const result = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes)),
    offset = result[result.length - 1] & 15;
  return String(
    (new DataView(result.buffer).getUint32(offset) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
export async function verifyTotp(secret: string, code: string, lastStep = -1) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(Date.now() / 30000);
  for (const candidate of [step, step - 1, step + 1])
    if (candidate > lastStep && (await totp(secret, candidate)) === code)
      return candidate;
  return null;
}
