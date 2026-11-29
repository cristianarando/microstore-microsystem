import { useState } from "react";
import { variantLabel } from "../../../shared/variant-options";
import { api, command } from "../../core/api";
import { date, money, toCents } from "../../core/format";
import { useApp } from "../../core/context";
import { useAction, usePagedData } from "../../core/hooks";
import { Button, DataTable, ErrorBox, Field, Modal } from "../../components";

function parseCsv(text: string) {
  const result: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(Boolean)) result.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some(Boolean)) result.push(row);
  if (quoted) throw new Error("El CSV contiene comillas sin cerrar.");
  return result;
}

export function ProductImportModal({ onClose }: { onClose: () => void }) {
  const { refresh, revision } = useApp(),
    { data: jobs } = usePagedData<any>(
      "/admin/imports/products/history?limit=5",
      revision,
    ),
    [rows, setRows] = useState<any[]>([]),
    [preview, setPreview] = useState<any>(null),
    action = useAction();
  return (
    <Modal title="Importar productos desde CSV" onClose={onClose} wide>
      <p className="muted">
        Valida hasta 500 filas antes de escribir. Montos en bolivianos.
      </p>
      <code className="csv-example">
        name,sku,attributes,price,cost,initial_stock,minimum
      </code>
      <p className="info-note">
        Para agrupar variantes, repite el mismo <code>product_group</code> en
        sus filas. Puedes añadir columnas como <code>opcion:Color</code> u{" "}
        <code>opcion:RAM</code>.
      </p>
      <Field label="Archivo CSV">
        <input
          type="file"
          disabled={action.busy}
          accept=".csv,text/csv"
          onChange={(e) =>
            action.run(async () => {
              const file = e.target.files?.[0];
              setPreview(null);
              setRows([]);
              if (!file) return;
              const matrix = parseCsv(
                  (await file.text()).replace(/^\uFEFF/, ""),
                ),
                headers = matrix.shift()?.map((name) => name.trim()) ?? [];
              if (
                !headers.includes("name") ||
                !headers.includes("sku") ||
                !headers.includes("price")
              )
                throw new Error(
                  "Incluye las columnas name, sku y price en la primera fila.",
                );
              if (new Set(headers).size !== headers.length)
                throw new Error("El archivo tiene encabezados repetidos.");
              const parsed = matrix.map((row, rowIndex) => {
                const o = Object.fromEntries(
                  headers.map((h, i) => [h.trim(), row[i] ?? ""]),
                );
                const options = Object.entries(o)
                  .filter(
                    ([key, value]) => key.startsWith("opcion:") && value.trim(),
                  )
                  .map(([key, value]) => ({
                    name: key.slice(7).trim(),
                    value: value.trim(),
                  }));
                try {
                  return {
                    name: o.name,
                    sku: o.sku,
                    attributes: options.length
                      ? variantLabel(options)
                      : o.attributes || "Única",
                    ...(options.length ? { options } : {}),
                    ...(o.product_group?.trim()
                      ? { product_group: o.product_group.trim() }
                      : {}),
                    price: toCents(o.price.trim()),
                    cost: o.cost?.trim() ? toCents(o.cost.trim()) : null,
                    initial_stock: o.initial_stock?.trim()
                      ? Number(o.initial_stock.trim())
                      : 0,
                    minimum: o.minimum?.trim() ? Number(o.minimum.trim()) : 3,
                  };
                } catch (err) {
                  throw new Error(
                    "Fila " + (rowIndex + 1) + ": " + (err as Error).message,
                  );
                }
              });
              setRows(parsed);
              setPreview(
                await api("/admin/imports/products/preview", {
                  method: "POST",
                  body: JSON.stringify({ rows: parsed }),
                }),
              );
            })
          }
        />
      </Field>
      <ErrorBox message={action.error} />
      {preview && (
        <>
          <div className={"notice " + (preview.valid ? "success" : "")}>
            <strong>
              {preview.valid
                ? `${rows.length} fila(s) válidas. Ningún dato fue importado todavía.`
                : "Corrige los errores antes de importar."}
            </strong>
            {preview.errors.map((e: string) => (
              <p key={e}>{e}</p>
            ))}
          </div>
          <DataTable headers={["Nombre", "Variante", "SKU", "Precio", "Stock"]}>
            {rows.slice(0, 10).map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                <td>{r.attributes}</td>
                <td>{r.sku}</td>
                <td>{money(r.price)}</td>
                <td>{r.initial_stock}</td>
              </tr>
            ))}
          </DataTable>
          <Button
            disabled={!preview.valid}
            busy={action.busy}
            onClick={() =>
              action.run(async () => {
                await command("/admin/imports/products/commit", { rows });
                refresh();
                onClose();
              })
            }
          >
            Importar {preview.product_count}{" "}
            {preview.product_count === 1 ? "producto" : "productos"}
          </Button>
        </>
      )}
      {!!jobs?.length && (
        <>
          <h3>Importaciones recientes</h3>
          <DataTable headers={["Fecha", "Filas", "Responsable"]}>
            {jobs.slice(0, 5).map((job) => (
              <tr key={job.id}>
                <td>{date(job.created_at)}</td>
                <td>{job.row_count}</td>
                <td>{job.actor}</td>
              </tr>
            ))}
          </DataTable>
        </>
      )}
    </Modal>
  );
}
