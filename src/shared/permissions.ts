export type Role = "OWNER" | "ADMIN" | "SELLER" | "INVENTORY";

export const permissions = {
  all: ["OWNER", "ADMIN", "SELLER", "INVENTORY"],
  owner: ["OWNER"],
  finance: ["OWNER", "ADMIN"],
  sales: ["OWNER", "ADMIN", "SELLER"],
  inventory: ["OWNER", "ADMIN", "INVENTORY"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof permissions;

export function can(
  user: { role: string } | null | undefined,
  permission: string,
) {
  if (!user || !Object.hasOwn(permissions, permission)) return false;
  const allowed: readonly string[] = permissions[permission as Permission];
  return allowed.includes(user.role);
}
