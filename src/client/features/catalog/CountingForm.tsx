import { useState } from "react";
import { Button, ErrorBox, Field, Form } from "../../components";
import { useApp } from "../../core/context";
import { useData } from "../../core/hooks";
import { command } from "../../core/api";

export function CountingForm({ product }: { product: any }) {
  const { revision, refresh } = useApp(),
    [edit, setEdit] = useState(false);
  const path = "/admin/products/" + product.product_id;
  const { data, error } = useData<any[]>(
    edit && !product.counted ? path + "/balances" : null,
    revision,
  );
  return (
    <section>
      <h3>Control de existencias</h3>
      <p>
        {product.counted
          ? "Este producto controla existencias."
          : "Este producto se vende sin conteo."}
      </p>
      {!edit ? (
        <Button variant="secondary" onClick={() => setEdit(true)}>
          {product.counted ? "Vender sin conteo" : "Activar conteo"}
        </Button>
      ) : (
        <Form
          submit="Confirmar cambio de modo"
          submitDisabled={!product.counted && !data}
          onCancel={() => setEdit(false)}
          onDone={() => {
            setEdit(false);
            refresh();
          }}
          onSubmit={(f) =>
            command(path + "/counting", {
              counted: !product.counted,
              balances: product.counted
                ? []
                : data?.map((b, i) => ({
                    branch_id: b.branch_id,
                    variant_id: b.variant_id,
                    quantity: Number(f.get("count" + i)),
                  })),
            })
          }
        >
          {product.counted ? (
            <p>
              Se conservará el último saldo de cada sucursal. Las ventas
              posteriores dejarán de descontar unidades.
            </p>
          ) : (
            data?.map((b, i) => (
              <Field
                key={i}
                label={
                  b.name +
                  " · " +
                  b.sku +
                  " · Último saldo conocido: " +
                  b.on_hand
                }
              >
                <input
                  type="number"
                  min="0"
                  step="1"
                  name={"count" + i}
                  required
                  placeholder="Cantidad física actual"
                />
              </Field>
            ))
          )}
          <ErrorBox message={error} />
        </Form>
      )}
    </section>
  );
}
