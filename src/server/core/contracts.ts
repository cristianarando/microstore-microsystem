import { can, type Role, type Permission } from "../../shared/permissions";
import { normalizeCustomerPhone } from "../../shared/phone";
import { z } from "zod";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "../../shared/cart-limits";
import type { AssetFetcher, Database, ObjectStore } from "../../runtime/contracts";

export const cents = z.number().int().min(0).max(100_000_000);
export const quantity = z.number().int().min(1).max(MAX_LINE_QUANTITY);
export const method = z.enum(["CASH", "BANK_TRANSFER", "BANK_QR"]);
export const text = z.string().trim().min(1).max(200);
export const id = z.string().min(1).max(100);
export const cart = z
  .array(z.object({ variant_id: id, quantity, expected_price: cents }))
  .min(1)
  .max(MAX_CART_LINES)
  .refine(
    (items) => new Set(items.map((i) => i.variant_id)).size === items.length,
    "No se permiten variantes duplicadas.",
  );
export const online = z.object({
  items: cart,
  customer: z.object({
    name: text,
    phone: z.string().transform((value, ctx) => {
      const normalized = normalizeCustomerPhone(value);
      if (!normalized) {
        ctx.addIssue({
          code: "custom",
          message: "Ingresa un celular boliviano válido.",
        });
        return z.NEVER;
      }
      return normalized;
    }),
  }),
  delivery_type: z.enum(["PICKUP", "DELIVERY"]),
  zone_id: id.optional(),
  branch_id: id.optional(),
  expected_fee: cents.optional(),
  address: z.string().max(500).default(""),
  notes: z.string().max(500).default(""),
});
export const pos = z.object({
  items: cart,
  session_id: id.optional(),
  held_id: id.optional(),
  customer_id: id.optional(),
  payments: z
    .array(
      z.object({
        method,
        amount: cents.min(1),
        verified: z.boolean().optional(),
        reference: z.string().trim().max(100).optional(),
      }),
    )
    .min(1)
    .max(3)
    .optional(),
  method: method.default("CASH"),
  received: cents.optional(),
  verified: z.boolean().default(false),
  reference: z.string().max(100).optional(),
  discount: cents.default(0),
});
export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  auth_version?: number;
};
export type Bindings = {
  DB: Database;
  BUCKET: ObjectStore;
  ASSETS: AssetFetcher;
  CLIENT_IP: string;
  runInBackground(task: Promise<unknown>): void;
  SETUP_TOKEN?: string;
  TRACKING_SECRET?: string;
  TRACKING_RETENTION_DAYS?: number;
  LOCAL_DEMO?: string;
  AUTH_SECRET?: string;
  BACKUP_SECRET?: string;
  OPERATIONS_SECRET?: string;
  EXTERNAL_BACKUP_DIR?: string;
  INSTALLATION_ID?: string;
};
export type Variables = { user: User; requestId: string };
export type AppEnv = { Bindings: Bindings; Variables: Variables };
export class Problem extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function authorize(user: User, permission: Permission) {
  if (!can(user, permission))
    throw new Problem(
      403,
      "FORBIDDEN",
      "No tienes permiso para esta operación.",
    );
}
export function allocateDiscount(prices: number[], discount: number) {
  const total = prices.reduce((a, b) => a + b, 0);
  if (discount < 0 || discount > total)
    throw new Problem(
      422,
      "DISCOUNT_INVALID",
      "El descuento supera el subtotal.",
    );
  if (total === 0) return prices.map(() => 0);
  let cumulative = 0n;
  let allocated = 0n;
  return prices.map((price) => {
    // Cumulative allocation conserves cents without over-discounting a small line.
    cumulative += BigInt(price);
    const next = (BigInt(discount) * cumulative) / BigInt(total);
    const share = next - allocated;
    allocated = next;
    return price - Number(share);
  });
}
