import { scrypt } from "node:crypto";
import { Problem } from "../../core/contracts";

export const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

let activeHashes = 0;
const MAX_CONCURRENT_HASHES = 4;
const MAX_QUEUED_HASHES = 8;
const hashQueue: Array<() => void> = [];

async function acquireHash() {
  if (activeHashes >= MAX_CONCURRENT_HASHES) {
    if (hashQueue.length >= MAX_QUEUED_HASHES)
      throw new Problem(
        429,
        "AUTH_BUSY",
        "Hay varios accesos en curso. Espera unos segundos y vuelve a intentar.",
      );
    await new Promise<void>((resolve) => hashQueue.push(resolve));
  }
  activeHashes++;
}

function releaseHash() {
  activeHashes--;
  const next = hashQueue.shift();
  if (next) next();
}

export async function passwordHash(
  password: string,
  salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16))),
) {
  await acquireHash();
  try {
    const derived = await new Promise<Buffer>((resolve, reject) =>
      scrypt(
        password,
        salt,
        32,
        { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
        (error, key) => (error ? reject(error) : resolve(key)),
      ),
    );
    return `scrypt-32768-8-3$${salt}$${derived.toString("hex")}`;
  } finally {
    releaseHash();
  }
}

export async function verifyPassword(password: string, stored: string) {
  const salt = stored.split("$")[1];
  if (!salt) return false;
  const actual = await passwordHash(password, salt);
  let diff = actual.length ^ stored.length;
  for (let i = 0; i < Math.max(actual.length, stored.length); i++)
    diff |= (actual.charCodeAt(i) || 0) ^ (stored.charCodeAt(i) || 0);
  return diff === 0;
}
