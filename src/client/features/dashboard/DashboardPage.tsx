import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  Clock,
  Package,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import { money, today } from "../../core/format";
import { can, useApp } from "../../core/context";
import { useData } from "../../core/hooks";
import {
  Badge,
  DataTable,
  Empty,
  ErrorBox,
  Loading,
  PageHeading,
  Panel,
  Stat,
} from "../../components";

export function DashboardPage() {
  const { user, store, revision } = useApp(),
    {
      data: r,
      error,
      loading,
    } = useData(
      "/admin/reports?start=" + today() + "&end=" + today(),
      revision,
    ),
    { data: orders } = useData<any[]>("/admin/orders/recent", revision),
    { data: cash } = useData("/admin/cash/current", revision),
    { data: recovery, error: recoveryError } = useData(
      can(user, "owner") ? "/admin/backups" : null,
      revision,
    );
  if (loading) return <Loading />;
  if (!r) return <ErrorBox message={error} />;
  const stale = (time: string | undefined) =>
    !time || Date.now() - Date.parse(time) > 24 * 3600000;
  const backupAlert = recoveryError
    ? "No se pudo consultar el estado de tus respaldos."
    : !recovery
      ? null
      : !recovery.available
        ? "Configura la clave para proteger tus respaldos."
        : recovery.runs[0]?.status === "FAILED"
          ? "Falló el último respaldo local."
          : stale(recovery.last_local?.completed_at)
            ? "No hay un respaldo local de las últimas 24 horas."
            : recovery.external &&
                (recovery.external.last?.status === "FAILED" ||
                  stale(recovery.external.last_valid?.recorded_at))
              ? "Revisa el respaldo externo. La última copia falló o está pendiente de verificación."
              : null;
  const current = cash?.current,
    recent = orders ?? [];
  return (
    <>
      <PageHeading
        eyebrow="TU NEGOCIO, BAJO CONTROL"
        title={`Buen día, ${user.name.split(" ")[0]} ☀`}
        description="Así se está moviendo tu comercio hoy."
        actions={
          <div className="date-chip">
            <CalendarDays size={16} />
            {new Date().toLocaleDateString("es-BO", {
              timeZone: "America/La_Paz",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </div>
        }
      />
      {backupAlert && (
        <p className="notice" role="alert">
          {backupAlert} <Link to="/admin/respaldos">Revisar respaldos</Link>
        </p>
      )}
      {store && !/^591[67]\d{7}$/.test(store.whatsapp ?? "") && (
        <div className="notice">
          <strong>Tu tienda aún no recibe pedidos online.</strong> Configura un
          número de WhatsApp válido en{" "}
          <Link to="/admin/configuracion">Configurar WhatsApp →</Link>
        </div>
      )}
      <div className="welcome-strip">
        <div className="welcome-icon">
          <ShoppingBag size={24} />
        </div>
        <div>
          <strong>Un buen día comienza con todo en orden.</strong>
          <p>
            {r.pending
              ? `Tienes ${r.pending} solicitud(es) por confirmar. Revisa disponibilidad y coordina con tus clientes.`
              : "Tu espacio está listo. Registra una venta o comparte tu tienda para comenzar."}
          </p>
        </div>
        {(r.pending > 0 || store?.pos_enabled !== 0) && (
          <Link to={r.pending ? "/admin/pedidos" : "/pos"}>
            {r.pending ? "Ver pedidos" : "Ir al punto de venta"}
            <ArrowRight size={17} />
          </Link>
        )}
      </div>
      <div className="stats-grid">
        <Stat
          label="Ventas de hoy"
          value={money(r.sales - r.returned)}
          description={`${r.count} venta(s) entregada(s) · neto de devoluciones`}
          icon={ShoppingBag}
        />
        <Stat
          label="Cobros confirmados"
          value={money(
            r.payments.reduce((s: number, p: any) => s + p.amount, 0) -
              r.refunds.reduce((s: number, p: any) => s + p.amount, 0),
          )}
          description="Efectivo + banco, menos reembolsos"
          icon={Wallet}
        />
        <Stat
          label="Pedidos por atender"
          value={String(r.pending).padStart(2, "0")}
          description="Solicitudes pendientes de confirmación"
          icon={Clock}
        />
        <Stat
          label="Productos con stock bajo"
          value={String(r.low_count ?? r.low.length).padStart(2, "0")}
          description="Variantes en o bajo su mínimo"
          icon={Package}
        />
      </div>
      <div className="dashboard-grid">
        <Panel
          title="Actividad de ventas"
          description="Ventas entregadas hoy · en bolivianos"
          action={
            <Link className="subtle-link" to="/admin/reportes">
              Ver reportes <ArrowUpRight size={16} />
            </Link>
          }
        >
          <div className="chart-summary">
            <strong>{money(r.sales)}</strong>
            <span>Total de ventas entregadas</span>
          </div>
          {r.count ? (
            <DataTable headers={["Canal", "Ventas", "Importe"]}>
              <tr>
                <td>Mostrador</td>
                <td>{r.pos_count}</td>
                <td className="numeric">{money(r.pos_sales)}</td>
              </tr>
              <tr>
                <td>Tienda online</td>
                <td>{r.count - r.pos_count}</td>
                <td className="numeric">{money(r.sales - r.pos_sales)}</td>
              </tr>
            </DataTable>
          ) : (
            <div className="chart-empty">
              <div className="chart-lines" />
              <ChartNoAxesCombined size={32} />
              <strong>Tu próxima venta empieza aquí</strong>
              <span>Cuando completes una venta, verás su actividad.</span>
              {store?.pos_enabled !== 0 && (
                <Link to="/pos" className="subtle-link">
                  Registrar primera venta <ArrowRight size={16} />
                </Link>
              )}
            </div>
          )}
        </Panel>
        <Panel
          title="Tu caja"
          description="Solo efectivo físico"
          action={
            <span className={"badge " + (current ? "confirmed" : "cancelled")}>
              <i />
              {current ? "Abierta" : "Cerrada"}
            </span>
          }
        >
          <div className="cash-summary">
            <div className="cash-illustration">
              <Wallet size={38} strokeWidth={1.3} />
            </div>
            <span>Efectivo esperado</span>
            <strong>
              {current ? money(current.current_expected) : "Sin caja abierta"}
            </strong>
            <p>
              {current
                ? `${current.register_name} · ${current.cashier}`
                : "Abre tu caja para comenzar a cobrar y registrar movimientos."}
            </p>
            <Link to="/admin/caja" className="button secondary full">
              {current ? "Ver movimientos" : "Abrir caja"}
              <ArrowRight size={16} />
            </Link>
          </div>
          <div className="info-note">
            Los pagos por QR y transferencia se registran por separado.
          </div>
        </Panel>
        <Panel
          title="Últimos pedidos y ventas"
          description="La actividad más reciente de tu comercio"
          action={
            <Link to="/admin/pedidos" className="subtle-link">
              Ver todos <ArrowRight size={16} />
            </Link>
          }
        >
          {recent.length ? (
            <DataTable
              headers={["Pedido / cliente", "Canal", "Estado", "Total"]}
            >
              {recent.map((o: any) => (
                <tr key={o.id}>
                  <td>
                    <strong>{o.code}</strong>
                    <small>{o.customer_name || "Cliente ocasional"}</small>
                  </td>
                  <td>
                    <span className="channel">
                      {o.channel === "POS" ? "Presencial" : "Tienda online"}
                    </span>
                  </td>
                  <td>
                    <Badge status={o.status} />
                  </td>
                  <td className="numeric">{money(o.total)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <Empty
              title="Todo listo para tu primera venta"
              description="Las ventas y solicitudes de tu tienda aparecerán aquí."
            />
          )}
        </Panel>
        <Panel
          title="Para tener en cuenta"
          description="Pequeñas acciones, mejor control"
        >
          <div className="task-list">
            <Link to="/admin/inventario">
              <span className="task-icon amber">
                <Package size={19} />
              </span>
              <div>
                <strong>
                  {r.low_count
                    ? r.low_count +
                      (r.low_count === 1
                        ? " variante con stock bajo"
                        : " variantes con stock bajo")
                    : "Inventario bajo control"}
                </strong>
                <small>
                  {r.low.length
                    ? "Revisa tus mínimos y planifica una compra."
                    : "Configura mínimos para anticiparte."}
                </small>
              </div>
              <ChevronRight size={18} />
            </Link>
            <Link to="/admin/configuracion">
              <span className="task-icon green">
                <ShoppingBag size={19} />
              </span>
              <div>
                <strong>Tu tienda, siempre lista</strong>
                <small>Revisa WhatsApp y opciones de entrega.</small>
              </div>
              <ChevronRight size={18} />
            </Link>
            <Link to="/admin/reportes">
              <span className="task-icon blue">
                <ChartNoAxesCombined size={19} />
              </span>
              <div>
                <strong>Conoce tus números</strong>
                <small>Ventas, cobros y margen por separado.</small>
              </div>
              <ChevronRight size={18} />
            </Link>
          </div>
        </Panel>
      </div>
    </>
  );
}
