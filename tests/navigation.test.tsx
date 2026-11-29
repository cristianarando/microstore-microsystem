import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";

vi.mock("../src/client/features/dashboard", () => ({
  DashboardPage: () => <h1>Dashboard screen</h1>,
}));
vi.mock("../src/client/features/catalog", () => ({
  ProductsPage: () => <h1>Products screen</h1>,
}));
vi.mock("../src/client/features/inventory", () => ({
  InventoryPage: () => <h1>Inventory screen</h1>,
}));
vi.mock("../src/client/features/orders", () => ({
  OrdersPage: ({ salesOnly }: { salesOnly?: boolean }) => (
    <h1>{salesOnly ? "Sales screen" : "Orders screen"}</h1>
  ),
}));
vi.mock("../src/client/features/purchases", () => ({
  PurchasesPage: () => <h1>Purchases screen</h1>,
}));
vi.mock("../src/client/features/cash", () => ({
  CashPage: () => <h1>Cash screen</h1>,
}));
vi.mock("../src/client/features/expenses", () => ({
  ExpensesPage: () => <h1>Expenses screen</h1>,
}));
vi.mock("../src/client/features/customers", () => ({
  CustomersPage: () => <h1>Customers screen</h1>,
}));
vi.mock("../src/client/features/reports", () => ({
  ReportsPage: () => <h1>Reports screen</h1>,
}));
vi.mock("../src/client/features/team", () => ({
  TeamPage: () => <h1>Team screen</h1>,
}));
vi.mock("../src/client/features/configuration", () => ({
  ConfigurationPage: () => <h1>Configuration screen</h1>,
}));
vi.mock("../src/client/features/audit", () => ({
  AuditPage: () => <h1>Audit screen</h1>,
}));
vi.mock("../src/client/features/pos", () => ({
  PosPage: () => <h1>POS screen</h1>,
}));
vi.mock("../src/client/features/storefront", () => ({
  StorefrontShell: ({ children }: { children?: React.ReactNode }) =>
    children ?? <h1>Storefront screen</h1>,
  TrackingPage: () => <h1>Tracking screen</h1>,
  LegalPage: () => <h1>Legal screen</h1>,
}));
vi.mock("../src/client/features/auth", () => ({
  AccountPage: () => <h1>Account screen</h1>,
  PasswordRecoveryPage: () => <h1>Recovery screen</h1>,
  LoginPage: () => <h1>Login screen</h1>,
  staffHome: (role: string) =>
    role === "SELLER"
      ? "/pos"
      : role === "INVENTORY"
        ? "/admin/inventario"
        : "/admin",
}));
vi.mock("../src/client/features/backups", () => ({
  BackupsPage: () => <h1>Backups screen</h1>,
}));

import { AppContext, AppRoutes } from "../src/client/app";

function render(path: string, role = "OWNER") {
  return renderToString(
    <MemoryRouter initialEntries={[path]}>
      <AppContext.Provider
        value={{
          user: {
            id: "test-owner",
            name: "Navigation Owner",
            role,
            email: "navigation@example.test",
          },
          store: { name: "Navigation store" },
          refresh: () => {},
          revision: 0,
          setUser: () => {},
        }}
      >
        <AppRoutes />
      </AppContext.Provider>
    </MemoryRouter>,
  );
}

const sections = [
  ["/admin", "Dashboard"],
  ["/admin/productos", "Products"],
  ["/admin/inventario", "Inventory"],
  ["/admin/compras", "Purchases"],
  ["/admin/pedidos", "Orders"],
  ["/admin/ventas", "Sales"],
  ["/admin/caja", "Cash"],
  ["/admin/gastos", "Expenses"],
  ["/admin/clientes", "Customers"],
  ["/admin/reportes", "Reports"],
  ["/admin/equipo", "Team"],
  ["/admin/configuracion", "Configuration"],
  ["/admin/auditoria", "Audit"],
  ["/admin/respaldos", "Backups"],
  ["/admin/cuenta", "Account"],
  ["/pos", "POS"],
];

describe("Authenticated application navigation", () => {
  it.each(sections)(
    "renders %s through the actual root route tree",
    (path, screen) => {
      const html = render(path);
      expect(html).toContain("<h1>" + screen + " screen</h1>");
      expect(html).not.toContain("Esta sección no existe.");
    },
  );
  it("keeps the unknown-section fallback for genuinely unknown admin URLs", () => {
    expect(render("/admin/unknown")).toContain("Esta sección no existe.");
  });
  it("shows role denial instead of a missing section", () => {
    expect(render("/admin/reportes", "SELLER")).toContain(
      "Tu rol no tiene acceso",
    );
  });
  it("lets a seller open POS and their own cash section", () => {
    expect(render("/pos", "SELLER")).toContain("<h1>POS screen</h1>");
    expect(render("/admin/caja", "SELLER")).toContain("<h1>Cash screen</h1>");
  });
  it("preserves public storefront and tracking routes", () => {
    expect(render("/catalogo")).toContain("<h1>Storefront screen</h1>");
    expect(render("/pedido/test-token")).toContain("<h1>Tracking screen</h1>");
  });
});
