import {
  Banknote,
  Boxes,
  ChartNoAxesCombined,
  ContactRound,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  path: string;
  label: string;
  permission: string;
  icon: LucideIcon;
  group: "workspace" | "management";
};

export const adminNavItems: NavItem[] = [
  {
    path: "/admin",
    label: "Resumen",
    permission: "finance",
    icon: LayoutDashboard,
    group: "workspace",
  },
  {
    path: "/admin/pedidos",
    label: "Pedidos",
    permission: "sales",
    icon: ShoppingBag,
    group: "workspace",
  },
  {
    path: "/admin/productos",
    label: "Productos",
    permission: "all",
    icon: Package,
    group: "workspace",
  },
  {
    path: "/admin/inventario",
    label: "Inventario",
    permission: "inventory",
    icon: Boxes,
    group: "workspace",
  },
  {
    path: "/admin/compras",
    label: "Compras",
    permission: "inventory",
    icon: Truck,
    group: "workspace",
  },
  {
    path: "/admin/ventas",
    label: "Ventas",
    permission: "sales",
    icon: ReceiptText,
    group: "workspace",
  },
  {
    path: "/admin/caja",
    label: "Caja",
    permission: "sales",
    icon: Wallet,
    group: "workspace",
  },
  {
    path: "/admin/gastos",
    label: "Gastos",
    permission: "finance",
    icon: Banknote,
    group: "workspace",
  },
  {
    path: "/admin/clientes",
    label: "Clientes",
    permission: "sales",
    icon: ContactRound,
    group: "workspace",
  },
  {
    path: "/admin/reportes",
    label: "Reportes",
    permission: "finance",
    icon: ChartNoAxesCombined,
    group: "workspace",
  },
  {
    path: "/admin/equipo",
    label: "Equipo",
    permission: "finance",
    icon: Users,
    group: "management",
  },
  {
    path: "/admin/configuracion",
    label: "Configuración",
    permission: "finance",
    icon: Settings,
    group: "management",
  },
  {
    path: "/admin/auditoria",
    label: "Auditoría",
    permission: "owner",
    icon: ShieldCheck,
    group: "management",
  },
  {
    path: "/admin/respaldos",
    label: "Respaldos",
    permission: "owner",
    icon: ShieldCheck,
    group: "management",
  },
  {
    path: "/admin/cuenta",
    label: "Mi cuenta",
    permission: "all",
    icon: ShieldCheck,
    group: "management",
  },
];

export const breadcrumbLabels: Record<string, string> = {
  ...Object.fromEntries(adminNavItems.map((item) => [item.path, item.label])),
  "/pos": "Punto de venta",
};
