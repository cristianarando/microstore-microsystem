import { Reconciliation } from "./Reconciliation";
import { branchUrl, clientBranch } from "../../core/api";
import { useState } from "react";
import {
  ChartNoAxesCombined,
  Download,
  ReceiptText,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { can, useApp } from "../../core/context";
import { labels, money, today } from "../../core/format";
import { useData, usePagedData } from "../../core/hooks";
import {
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Loading,
  LoadMore,
  PageHeading,
  Panel,
  Stat,
} from "../../components";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function ReportsPage() {
  const { revision, user, store } = useApp(),
    [start, setStart] = useState(today().slice(0, 7) + "-01"),
    [end, setEnd] = useState(today()),
    [all, setAll] = useState(false),
    [resource, setResource] = useState("orders");

  const exportPath = "/api/v1/admin/exports/" + resource;
  const exportUrl = (csv: boolean) => {
    const params = new URLSearchParams();
    if (csv) params.set("format", "csv");
    if (all && resource !== "audit") params.set("consolidated", "1");
    return branchUrl(exportPath + (params.size ? "?" + params : ""));
  };
  function reviewInventory(branch: string, variant: string) {
    sessionStorage.removeItem("microstore-history-branch:" + user.id);
    sessionStorage.setItem("microstore-branch:" + user.id, branch);
    window.location.assign(
      "/admin/inventario?variante=" + encodeURIComponent(variant),
    );
  }
  const canSummarize = [
    "orders",
    "payments",
    "expenses",
    "returns",
    "refunds",
  ].includes(resource);
  const reportParams = new URLSearchParams({ format: "report", start, end });
  if (all) reportParams.set("consolidated", "1");
  const selected = store?.branches?.find(
    (b: { id: string }) => b.id === (clientBranch() ?? "principal"),
  );
  const scope =
    resource === "audit"
      ? "Auditoría global"
      : all
        ? "Todas las sucursales"
        : "Sucursal " + (selected?.name ?? clientBranch() ?? "principal");
  const validDates = isoDate.test(start) && isoDate.test(end) && start <= end;
  const dateError =
    !isoDate.test(start) || !isoDate.test(end)
      ? "Selecciona una fecha inicial y una fecha final válidas."
      : start > end
        ? "Selecciona un rango de fechas válido (Desde debe ser anterior o igual a Hasta)."
        : "";

  const {
    data: r,
    error,
    loading,
  } = useData(
    validDates
      ? "/admin/reports?start=" +
          start +
          "&end=" +
          end +
          (all ? "&consolidated=1" : "")
      : null,
    revision,
  );

  const shortage = usePagedData<{
    id: string;
    sku: string;
    name: string;
    attributes: string;
    branch_name: string;
    available: number;
    minimum: number;
    sold_30d: number;
    transit: number;
    ordered: number;
    suggested: number;
  }>(
    r?.low_cursor
      ? "/admin/reports?view=low" + (all ? "&consolidated=1" : "")
      : null,
    revision,
  );
  return (
    <>
      <PageHeading
        title="Reportes"
        description="Números claros para tomar mejores decisiones."
        actions={
          <>
            <input
              type="date"
              aria-label="Desde"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
            <span>hasta</span>
            <input
              type="date"
              aria-label="Hasta"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
            {user?.role === "OWNER" && (
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  onChange={(e) => setAll(e.target.checked)}
                />
                Todas las sucursales
              </label>
            )}
          </>
        }
      />
      <ErrorBox message={dateError || error} />
      {loading && validDates ? (
        <Loading />
      ) : (
        r &&
        validDates && (
          <>
            <div className="stats-grid">
              <Stat
                label="Ventas netas"
                value={money(r.sales - r.returned)}
                description="Ventas entregadas − devoluciones del período"
                icon={ShoppingBag}
              />
              <Stat
                label="Cobros netos"
                value={money(
                  r.payments.reduce((s: number, p: any) => s + p.amount, 0) -
                    r.refunds.reduce((s: number, p: any) => s + p.amount, 0),
                )}
                description="Cobros − dinero reembolsado en el período"
                icon={Wallet}
              />
              <Stat
                label="Margen bruto estimado"
                value={
                  r.unknown_cost || r.returned_unknown
                    ? "Margen incompleto · falta costo"
                    : money(
                        r.sales -
                          r.delivery -
                          r.returned -
                          (r.cogs ?? 0) +
                          r.returned_cogs,
                      )
                }
                description="Venta de productos − costo neto; sin delivery"
                icon={ChartNoAxesCombined}
              />
              <Stat
                label="Gastos registrados"
                value={money(r.expenses)}
                description="Pagados y pendientes por fecha del gasto"
                icon={ReceiptText}
              />
            </div>
            {!all && (
              <Reconciliation key={start + end} start={start} end={end} />
            )}
            <div className="dashboard-grid">
              <Panel
                title="Ventas por día"
                description="Solo pedidos entregados · hora de Bolivia"
              >
                {r.trend.length ? (
                  <div className="report-bars">
                    {r.trend.map((d: any) => (
                      <div key={d.day}>
                        <span>{d.day}</span>
                        <div>
                          <i
                            style={{
                              width:
                                Math.max(
                                  2,
                                  (d.amount /
                                    Math.max(
                                      ...r.trend.map((t: any) => t.amount),
                                    )) *
                                    100,
                                ) + "%",
                            }}
                          />
                        </div>
                        <strong>{money(d.amount)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="Sin ventas en este período"
                    description="Ajusta el rango de fechas para explorar tu actividad."
                  />
                )}
              </Panel>
              <Panel
                title="Cobros por medio"
                description="QR y transferencia verificados manualmente"
              >
                <DataTable headers={["Método", "Cobrado", "Reembolsado"]}>
                  {["CASH", "BANK_TRANSFER", "BANK_QR"].map((m) => (
                    <tr key={m}>
                      <td>{labels[m]}</td>
                      <td>
                        {money(
                          r.payments.find((p: any) => p.method === m)?.amount ??
                            0,
                        )}
                      </td>
                      <td>
                        {money(
                          r.refunds.find((p: any) => p.method === m)?.amount ??
                            0,
                        )}
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </Panel>
              <Panel
                title="Productos más vendidos"
                description="Unidades netas de devoluciones sobre ventas del período"
              >
                <DataTable headers={["Producto", "Unidades", "Importe"]}>
                  {r.top.map((p: any) => (
                    <tr key={p.sku}>
                      <td>
                        <strong>{p.name}</strong>
                        <small>
                          {p.sku}
                          {p.attributes && p.attributes !== "Única"
                            ? " · " + p.attributes
                            : ""}
                        </small>
                      </td>
                      <td>{p.units}</td>
                      <td>{money(p.amount)}</td>
                    </tr>
                  ))}
                </DataTable>
              </Panel>
              <Panel
                title="Stock bajo"
                description={`${r.low_count} alertas actuales. Sugerencia para superar el mínimo tras descontar las entradas previstas.`}
              >
                <ErrorBox message={shortage.error} />
                <DataTable
                  mobileCards
                  headers={["Producto", "Disponible", "Mínimo", "Reponer"]}
                >
                  {(shortage.data ?? r.low).map((p: any) => (
                    <tr key={p.id}>
                      <td data-label="Producto">
                        <strong>
                          {p.name} · {p.branch_name}
                        </strong>
                        <small>30 días · {p.sold_30d} vendidas</small>
                        <small>
                          En tránsito {p.transit} · En compra {p.ordered}
                        </small>
                        <small>
                          {p.sku}
                          {p.attributes && p.attributes !== "Única"
                            ? " · " + p.attributes
                            : ""}
                        </small>
                      </td>
                      <td data-label="Disponible" className="low">
                        {p.available}
                      </td>
                      <td data-label="Mínimo">{p.minimum}</td>
                      <td data-label="Reponer">
                        {p.suggested}
                        <small>
                          <Button
                            variant="secondary compact"
                            onClick={() =>
                              reviewInventory(p.branch_id, p.variant_id)
                            }
                          >
                            Ver en {p.branch_name}
                          </Button>
                        </small>
                        {p.transfer_option && (
                          <small>
                            <Button
                              variant="secondary compact"
                              onClick={() =>
                                reviewInventory(
                                  p.transfer_option.origin,
                                  p.variant_id,
                                )
                              }
                            >
                              Revisar traslado de {p.transfer_option.quantity}{" "}
                              desde {p.transfer_option.name}
                            </Button>
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </DataTable>
                <LoadMore
                  hasMore={shortage.hasMore}
                  loading={shortage.loadingMore}
                  onLoadMore={shortage.loadMore}
                />
              </Panel>
            </div>
            <p className="info-note">
              El margen es una estimación gerencial. No incluye impuestos,
              contabilidad fiscal ni costo de delivery. Las devoluciones se
              reconocen en la fecha de devolución; los rankings muestran el
              estado neto actual de las ventas seleccionadas.
            </p>
          </>
        )
      )}
      {can(user, "owner") && (
        <Panel
          title="Exportar mis datos"
          description={
            scope +
            " · JSON y CSV incluyen el historial completo. El resumen usa las fechas del reporte y solo cuenta ventas entregadas."
          }
        >
          <div className="inline-form">
            <select
              aria-label="Datos para exportar"
              value={resource}
              onChange={(e) => setResource(e.target.value)}
            >
              {[
                ["orders", "Pedidos y ventas"],
                ["products", "Catálogo e inventario"],
                ["customers", "Clientes"],
                ["inventory", "Movimientos de inventario"],
                ["expenses", "Gastos"],
                ["payments", "Cobros"],
                ["returns", "Devoluciones"],
                ["refunds", "Reembolsos"],
                ["cash", "Sesiones de caja"],
                ["audit", "Auditoría"],
              ].map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <a className="button secondary" href={exportUrl(false)} download>
              <Download size={16} />
              Descargar JSON
            </a>
            <a className="button secondary" href={exportUrl(true)} download>
              <Download size={16} />
              Descargar CSV
            </a>
            {validDates && canSummarize && (
              <a
                className="button secondary"
                href={branchUrl(exportPath + "?" + reportParams)}
                download
              >
                <Download size={16} /> Resumen y detalle del período (JSON)
              </a>
            )}
          </div>
        </Panel>
      )}
    </>
  );
}
