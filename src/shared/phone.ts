const PHONE_STRIP_RE = /[\s+().\-\u00A0\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

export function cleanPhoneInput(raw: string): string {
  const stripped = raw.replace(PHONE_STRIP_RE, "");
  return stripped.startsWith("00591") ? "591" + stripped.slice(5) : stripped;
}

export function normalizeCustomerPhone(raw: string): string | null {
  const cleaned = cleanPhoneInput(raw);
  return /^(?:591)?[67]\d{7}$/.test(cleaned) ? cleaned : null;
}

export function normalizeMerchantWhatsapp(raw: string): string | null {
  const cleaned = cleanPhoneInput(raw);
  const candidate = /^[67]\d{7}$/.test(cleaned) ? "591" + cleaned : cleaned;
  return /^591[67]\d{7}$/.test(candidate) ? candidate : null;
}
