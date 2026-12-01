import { useAction } from "../../core/hooks";
import { BranchStockPanel } from "./BranchStockPanel";
import { useState } from "react";
import { foldSearch, matchesVariant } from "../../../shared/product-search";
import { ApiError, command } from "../../core/api";
import { date, labels, money } from "../../core/format";
import { useApp } from "../../core/context";
import {
  fstr,
  useData,
  useDebouncedValue,
  usePagedData,
} from "../../core/hooks";
import {
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Field,
  Form,
  Loading,
  LoadMore,
  Modal,
  PageHeading,
  SearchBox,
} from "../../components";

export function InventoryPage() {
  const { revision, refresh } = useApp(),
    [tab, setTab] = useState("balances"),
    [search, setSearch] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    {
      data: products,
      error,
      loading,
    } = useData<any[]>(tab === "balances" ? "/admin/products" : null, revision),
    {
      data: movements,
      error: movementError,
      loading: movementLoading,
      hasMore,
      loadingMore,
      loadMore,
    } = usePagedData<any>(
      tab === "movements"
        ? "/admin/inventory/movements" +
            (debounced ? "?q=" + encodeURIComponent(debounced) : "")
        : null,
      revision,
    ),
    [opened, setSelected] = useState<any>(null),
    [delta, setDelta] = useState("");
  const availability = useAction();
  const words = foldSearch(search.trim()).split(/\s+/);
  const balances = products?.filter((p) => matchesVariant(words, p)) ?? [];
  const ledger = movements?.filter((m) => matchesVariant(words, m)) ?? [];
  const currentSelection = opened && products?.find((p) => p.id === opened.id);
  const selected = currentSelection ?? opened;
  const freeUnits = selected ? selected.on_hand - selected.reserved : 0;
  const change = Number(delta);
  const validChange =
    !!currentSelection &&
    Number.isSafeInteger(change) &&
    change !== 0 &&
    Math.abs(change) <= 100000 &&
    freeUnits + change >= 0;
  return (
    <>
      <PageHeading
        title="Inventario"
        description="Cada unidad tiene una historia. Consulta existencias y movimientos."
      />
      {tab === "balances" && <BranchStockPanel products={products ?? []} />}
      <div className="tabs">
        <button
          className={tab === "balances" ? "active" : ""}
          onClick={() => setTab("balances")}
        >
          Existencias
        </button>
        <button
          className={tab === "movements" ? "active" : ""}
          onClick={() => setTab("movements")}
        >
          Kardex de movimientos
        </button>
      </div>
      <ErrorBox message={availability.error || error || movementError} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar producto o SKU…"
          />
          <span className="muted">Disponible = físico − reservado</span>
        </div>
        {loading || movementLoading ? (
          <Loading />
        ) : availability.error || error || movementError ? null : !(
            tab === "balances" ? balances : ledger
          ).length ? (
          <Empty
            title={
              search
                ? "Sin coincidencias"
                : tab === "balances"
                  ? "Sin existencias registradas"
                  : "Aún no hay movimientos"
            }
            description={
              search
                ? "Prueba otro producto, variante o SKU."
                : "Los registros de inventario aparecerán aquí."
            }
          />
        ) : tab === "balances" ? (
          <DataTable
            mobileCards
            headers={[
              "Producto / variante",
              "SKU",
              "Físico",
              "Reservado",
              "Disponible",
              "Costo medio",
              "",
            ]}
          >
            {balances.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <small>{p.attributes}</small>
                </td>
                <td data-label="SKU" className="mono">
                  {p.sku}
                </td>
                <td data-label="Físico">
                  {p.counted ? p.on_hand : "Último saldo: " + p.on_hand}
                </td>
                <td data-label="Reservado">{p.reserved}</td>
                <td data-label="Disponible">
                  <span
                    className={
                      p.counted && p.on_hand - p.reserved <= p.minimum
                        ? "low stock-number"
                        : "stock-number"
                    }
                  >
                    {p.counted
                      ? p.on_hand - p.reserved
                      : p.available
                        ? "Sin conteo"
                        : "Agotado"}
                  </span>
                </td>
                <td data-label="Costo medio">
                  {p.avg_cost === null ? "Sin determinar" : money(p.avg_cost)}
                </td>
                <td>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!p.offered}
                      onChange={() =>
                        availability.run(() =>
                          command(
                            "/admin/inventory/" + p.id + "/availability",
                            {
                              offered: !p.offered,
                              available_today: !!p.available_today,
                            },
                            "PATCH",
                          ),
                        )
                      }
                    />
                    Ofrecer en esta sucursal
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={!p.available_today}
                      onChange={() =>
                        availability.run(() =>
                          command(
                            "/admin/inventory/" + p.id + "/availability",
                            {
                              offered: !!p.offered,
                              available_today: !p.available_today,
                            },
                            "PATCH",
                          ),
                        )
                      }
                    />
                    Agotado hasta que lo habilites
                  </label>
                  <Button
                    disabled={!p.counted}
                    variant="secondary compact"
                    onClick={() => {
                      setDelta("");
                      setSelected(p);
                    }}
                  >
                    Ajustar
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <>
            <DataTable
              mobileCards
              headers={[
                "Fecha",
                "Producto",
                "Movimiento",
                "Δ físico",
                "Δ reserva",
                "Motivo",
                "Responsable",
              ]}
            >
              {ledger.map((m) => (
                <tr key={m.id}>
                  <td>{date(m.created_at)}</td>
                  <td>
                    <strong>{m.name}</strong>
                    <small>
                      {m.sku} · {m.attributes}
                    </small>
                  </td>
                  <td data-label="Movimiento">{labels[m.type] ?? m.type}</td>
                  <td data-label="Cambio físico">
                    {m.delta > 0 ? "+" : ""}
                    {m.delta}
                  </td>
                  <td data-label="Cambio en reserva">
                    {m.reserve_delta > 0 ? "+" : ""}
                    {m.reserve_delta}
                  </td>
                  <td data-label="Motivo">{m.reason}</td>
                  <td data-label="Responsable">{m.actor ?? "Sistema"}</td>
                </tr>
              ))}
            </DataTable>
            <LoadMore
              hasMore={hasMore}
              loading={loadingMore}
              onLoadMore={loadMore}
            />
          </>
        )}
      </div>
      {selected && (
        <Modal
          title={"Ajustar · " + selected.name}
          onClose={() => setSelected(null)}
        >
          <p className="info-note">
            {selected.sku} · {selected.attributes}. Físico: {selected.on_hand} ·
            Reservado: {selected.reserved} · Disponible: {freeUnits}.
          </p>
          <Form
            submit="Registrar ajuste"
            submitDisabled={!validChange}
            onCancel={() => setSelected(null)}
            onDone={() => {
              setSelected(null);
              refresh();
            }}
            onSubmit={async (f) => {
              try {
                await command("/admin/inventory/adjustments", {
                  variant_id: selected.id,
                  delta: Number(f.get("delta")),
                  reason: fstr(f, "reason"),
                  expected: {
                    on_hand: selected.on_hand,
                    reserved: selected.reserved,
                  },
                });
              } catch (error) {
                if (
                  error instanceof ApiError &&
                  error.code === "TRANSACTION_CONFLICT"
                ) {
                  refresh();
                  throw new Error(
                    "El ajuste no se registró. Revisa las existencias actualizadas y confirma la cantidad.",
                  );
                }
                throw error;
              }
            }}
          >
            <Field
              label="Variación de unidades"
              hint="Usa un valor negativo para retirar, positivo para ingresar."
            >
              <input
                type="number"
                name="delta"
                step="1"
                min={-Math.min(100000, freeUnits)}
                max={100000}
                value={delta}
                onChange={(e) => setDelta(e.target.value)}
                required
              />
            </Field>
            {delta && (
              <p role="status" className="info-note">
                {validChange
                  ? "Disponible después del ajuste: " +
                    (freeUnits + change)
                  : change < -freeUnits
                    ? "El retiro supera las unidades disponibles. Las unidades reservadas deben conservarse."
                    : "Ingresa una variación entera distinta de cero, hasta 100.000 unidades."}
              </p>
            )}
            <Field label="Motivo del ajuste">
              <textarea name="reason" minLength={3} required />
            </Field>
          </Form>
        </Modal>
      )}
    </>
  );
}