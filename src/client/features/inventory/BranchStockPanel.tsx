import { useState } from "react";
import { Button, ErrorBox, Field, Form, LoadMore } from "../../components";
import { command, clientBranch } from "../../core/api";
import { useApp } from "../../core/context";
import { useAction, usePagedData } from "../../core/hooks";

export function BranchStockPanel({ products }: { products: any[] }) {
  const { revision, refresh, store } = useApp(),
    action = useAction();
  const counts = usePagedData("/admin/stock-counts", revision);
  const transfers = usePagedData("/admin/transfers", revision);
  const [review, setReview] = useState<{
    id: string;
    baseline: number;
    quantity: number;
  } | null>(null);
  const variants = products.filter((p) => p.counted);
  return (
    <details className="panel branch-stock-panel">
      <summary>Conteos físicos y traslados</summary>
      <h3>Iniciar conteo físico</h3>
      <Form
        submit="Iniciar conteo"
        onSubmit={(f) =>
          command("/admin/stock-counts", { variant_id: f.get("variant") })
        }
        onDone={refresh}
      >
        <Field label="Variante a contar">
          <select name="variant" required>
            {variants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </select>
        </Field>
      </Form>
      {counts.data?.map((c) => (
        <div key={c.id}>
          <strong>{c.sku}</strong> · Saldo al iniciar {c.baseline}
          {c.applied_at ? (
            <p>Conteo aplicado · diferencia {c.counted - c.baseline}</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setReview({
                  id: c.id,
                  baseline: c.baseline,
                  quantity: Number(
                    new FormData(e.currentTarget).get("quantity"),
                  ),
                });
              }}
            >
              <label>
                Cantidad física
                <input
                  type="number"
                  name="quantity"
                  min="0"
                  step="1"
                  required
                />
              </label>
              <Button type="submit">Revisar diferencia</Button>
            </form>
          )}
        </div>
      ))}
      <LoadMore
        hasMore={counts.hasMore}
        loading={counts.loadingMore}
        onLoadMore={counts.loadMore}
      />
      {review && (
        <p>
          Diferencia a aplicar: {review.quantity - review.baseline} unidades.{" "}
          <Button
            busy={action.busy}
            onClick={() =>
              action.run(async () => {
                await command("/admin/stock-counts/" + review.id + "/apply", {
                  quantity: review.quantity,
                });
                setReview(null);
              })
            }
          >
            Aplicar diferencia
          </Button>
        </p>
      )}
      {store?.branches?.length > 1 && (
        <>
          <h3>Despachar traslado</h3>
          <Form
            submit="Despachar"
            onDone={refresh}
            onSubmit={(f) =>
              command("/admin/transfers", {
                variant_id: f.get("variant"),
                destination: f.get("destination"),
                quantity: Number(f.get("quantity")),
              })
            }
          >
            <Field label="Variante a trasladar">
              <select name="variant">
                {variants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Destino">
              <select name="destination" required defaultValue="">
                <option value="">Elige una sucursal</option>
                {store.branches
                  .filter((b: any) => b.id !== (clientBranch() ?? "principal"))
                  .map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Unidades a trasladar">
              <input type="number" name="quantity" min="1" step="1" required />
            </Field>
          </Form>
        </>
      )}
      {transfers.data?.map((t) => (
        <p key={t.id}>
          {t.sku} · {t.quantity} unidades · {t.origin_name} →{" "}
          {t.destination_name} · {t.received_at ? "Recibido" : "En tránsito"}
          {!t.received_at && t.can_receive === 1 && (
            <Button
              onClick={() =>
                action.run(() =>
                  command("/admin/transfers/" + t.id + "/receive"),
                )
              }
            >
              Confirmar recepción
            </Button>
          )}
        </p>
      ))}
      <LoadMore
        hasMore={transfers.hasMore}
        loading={transfers.loadingMore}
        onLoadMore={transfers.loadMore}
      />
      <ErrorBox message={counts.error || transfers.error || action.error} />
    </details>
  );
}
