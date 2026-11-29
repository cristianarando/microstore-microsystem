import { Navigate, Route, Routes } from "react-router-dom";
import { useApp } from "./core/context";
import { ErrorBox } from "./components";
import { AccountPage, PasswordRecoveryPage, staffHome } from "./features/auth";
import { AuditPage } from "./features/audit";
import { BackupsPage } from "./features/backups";
import { CashPage } from "./features/cash";
import { ProductsPage } from "./features/catalog";
import { ConfigurationPage } from "./features/configuration";
import { CustomersPage } from "./features/customers";
import { DashboardPage } from "./features/dashboard";
import { ExpensesPage } from "./features/expenses";
import { InventoryPage } from "./features/inventory";
import { OrdersPage } from "./features/orders";
import { PosPage } from "./features/pos";
import { PurchasesPage } from "./features/purchases";
import { ReportsPage } from "./features/reports";
import { AdminShell, Guard } from "./features/shell";
import { LegalPage, StorefrontShell, TrackingPage } from "./features/storefront";
import { TeamPage } from "./features/team";

function StaffHome() {
  const { user } = useApp();
  const home = staffHome(user.role);
  return home === "/admin" ? (
    <Guard permission="finance">
      <DashboardPage />
    </Guard>
  ) : (
    <Navigate to={home} replace />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AdminShell />}>
        <Route
          path="/admin/respaldos"
          element={
            <Guard permission="owner">
              <BackupsPage />
            </Guard>
          }
        />
        <Route path="/admin/cuenta" element={<AccountPage />} />
        <Route path="/admin" element={<StaffHome />} />
        <Route path="/admin/productos" element={<ProductsPage />} />
        <Route
          path="/admin/inventario"
          element={
            <Guard permission="inventory">
              <InventoryPage />
            </Guard>
          }
        />
        <Route
          path="/admin/compras"
          element={
            <Guard permission="inventory">
              <PurchasesPage />
            </Guard>
          }
        />
        <Route
          path="/admin/pedidos"
          element={
            <Guard permission="sales">
              <OrdersPage key="orders" />
            </Guard>
          }
        />
        <Route
          path="/admin/ventas"
          element={
            <Guard permission="sales">
              <OrdersPage key="sales" salesOnly />
            </Guard>
          }
        />
        <Route
          path="/admin/caja"
          element={
            <Guard permission="sales">
              <CashPage />
            </Guard>
          }
        />
        <Route
          path="/admin/gastos"
          element={
            <Guard permission="finance">
              <ExpensesPage />
            </Guard>
          }
        />
        <Route
          path="/admin/clientes"
          element={
            <Guard permission="sales">
              <CustomersPage />
            </Guard>
          }
        />
        <Route
          path="/admin/reportes"
          element={
            <Guard permission="finance">
              <ReportsPage />
            </Guard>
          }
        />
        <Route
          path="/admin/equipo"
          element={
            <Guard permission="finance">
              <TeamPage />
            </Guard>
          }
        />
        <Route
          path="/admin/configuracion"
          element={
            <Guard permission="finance">
              <ConfigurationPage />
            </Guard>
          }
        />
        <Route
          path="/admin/auditoria"
          element={
            <Guard permission="owner">
              <AuditPage />
            </Guard>
          }
        />
        <Route
          path="/pos"
          element={
            <Guard permission="sales">
              <PosPage />
            </Guard>
          }
        />
        <Route
          path="/admin/*"
          element={<ErrorBox message="Esta sección no existe." />}
        />
      </Route>
      <Route path="/recuperar" element={<PasswordRecoveryPage />} />
      <Route
        path="/pedido/:token"
        element={
          <StorefrontShell>
            <TrackingPage />
          </StorefrontShell>
        }
      />
      <Route
        path="/privacidad"
        element={
          <StorefrontShell>
            <LegalPage type="privacy" />
          </StorefrontShell>
        }
      />
      <Route
        path="/terminos"
        element={
          <StorefrontShell>
            <LegalPage type="terms" />
          </StorefrontShell>
        }
      />
      <Route path="/*" element={<StorefrontShell />} />
    </Routes>
  );
}
