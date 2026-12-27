import { useEffect, useState } from "react";
import {
  csvBatches,
  csvFields,
  mapCsv,
  openCsv,
  type CsvFile,
  type ImportMode,
} from "./catalog-csv";
import { api, command } from "../../core/api";
import { date, money } from "../../core/format";
import { useApp } from "../../core/context";
import { useAction, usePagedData } from "../../core/hooks";
import { Button, DataTable, ErrorBox, Field, Modal } from "../../components";

export function ProductImportModal({ onClose }: { onClose: () => void }) {
  const { refresh, revision } = useApp(),
    { data: jobs } = usePagedData<any>(
      "/admin/imports/products/history?limit=5",
      revision,
    ),
    [file, setFile] = useState<CsvFile | null>(null),
    [mode, setMode] = useState<ImportMode>("create"),
    [batch, setBatch] = useState(0),
    [preview, setPreview] = useState<any>(null),
    action = useAction();
  useEffect(() => {
    const controller = new AbortController();
    setPreview(null);
    setBatch(0);
    if (!file) return;
    const { rows, errors } = mapCsv(file, mode);
    if (errors.length) {
      setPreview({ valid: false, errors });
      return;
    }
    const { signal } = controller;
    async function validate() {
      const batches = csvBatches(rows);
      const previews = [];
      for (const [index, part] of batches.entries()) {
        const result = await api("/admin/imports/products/preview", {
          method: "POST",
          signal,
          body: JSON.stringify({ mode, rows: part }),
        });
        if (signal.aborted) return;
        if (!result.valid) {
          setPreview({
            valid: false,
            errors: result.errors.map((e: string) =>
              batches.length > 1 ? "Lote " + (index + 1) + " · " + e : e,
            ),
          });
          return;
        }
        previews.push({ ...result, rows: part });
      }
      setPreview({ valid: true, errors: [], previews });
    }
    void validate().catch((e: Error) => {
      if (!signal.aborted) setPreview({ valid: false, errors: [e.message] });
    });
    return () => controller.abort();
  }, [file, mode]);
  const part = preview?.previews?.[batch];
  const total = preview?.previews?.length ?? 0;
  const rows: any[] = part?.rows ?? [];
  const locked = action.busy || batch > 0;
  return (
    <Modal title="Importar productos desde CSV" onClose={onClose} wide>
      <p>
        <a download href="/plantilla-catalogo.csv">
          Descargar plantilla editable en bolivianos
        </a>
      </p>
      <Field label="Operación">
        <select
          disabled={locked}
          value={mode}
          onChange={(e) => {
            setPreview(null);
            setMode(e.target.value as ImportMode);
          }}
        >
          <option value="create">Crear productos</option>
          <option value="update">Actualizar precios y mínimos por SKU</option>
        </select>
      </Field>
      {mode === "update" && (
        <p>
          Las celdas vacías conservan el valor actual. Las existencias y los
          costos se mantienen.
        </p>
      )}
      <Field label="Archivo CSV">
        <input
          disabled={locked}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const selected = e.target.files?.[0];
            setFile(null);
            setPreview(null);
            if (selected)
              action.run(async () => {
                if (selected.size > 16 * 1024 * 1024)
                  throw new Error("El CSV supera 16 MB.");
                setFile(openCsv(await selected.text()));
              });
          }}
        />
      </Field>
      {file && (
        <fieldset disabled={locked}>
          <legend>Columnas del archivo</legend>
          <Field label="Unidad de los montos">
            <select
              value={file.unit}
              onChange={(e) => {
                setPreview(null);
                setFile({ ...file, unit: e.target.value as CsvFile["unit"] });
              }}
            >
              <option value="">Elige la unidad</option>
              <option value="bob">Bolivianos (Bs)</option>
              <option value="cents">Centavos</option>
            </select>
          </Field>
          {file.headers.map((header, i) => (
            <Field key={i} label={header}>
              <select
                value={file.mapping[i]}
                onChange={(e) => {
                  setPreview(null);
                  setFile({
                    ...file,
                    mapping: file.mapping.map((key, j) =>
                      j === i ? e.target.value : key,
                    ),
                  });
                }}
              >
                <option value="">Omitir columna</option>
                {Object.entries(csvFields).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
                {header.startsWith("opcion:") && (
                  <option value={header}>{header}</option>
                )}
              </select>
            </Field>
          ))}
        </fieldset>
      )}
      <ErrorBox message={action.error} />
      {file && !preview && <p role="status">Validando todas las filas…</p>}
      {total > 1 && (
        <p className="info-note" role="status">
          Lote {batch + 1} de {total} · {file?.records.length} filas validadas.
          Cada lote se confirma por separado. Al cerrar, se conservan los{" "}
          {batch} lotes ya importados.
        </p>
      )}
      {preview && (
        <>
          <div className={"notice " + (preview.valid ? "success" : "")}>
            <strong>
              {preview.valid
                ? `${rows.length} fila(s) válidas. ${batch ? "Este lote está pendiente." : "Ningún dato fue importado todavía."}`
                : "Corrige los errores antes de importar."}
            </strong>
            {preview.errors.map((e: string) => (
              <p key={e}>{e}</p>
            ))}
          </div>
          <DataTable
            headers={[
              "Nombre",
              "Variante",
              "SKU",
              "Precio",
              "Stock",
              "Costo promedio",
              "Mínimo",
            ]}
          >
            {rows.slice(0, 10).map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                <td>{r.attributes}</td>
                <td>{r.sku}</td>
                <td>{r.price == null ? "Sin cambio" : money(r.price)}</td>
                <td>{r.initial_stock ?? "Sin cambio"}</td>
                <td>{r.cost == null ? "—" : money(r.cost)}</td>
                <td>{r.minimum ?? "Sin cambio"}</td>
              </tr>
            ))}
          </DataTable>
          <Button
            disabled={!preview.valid}
            busy={action.busy}
            onClick={() =>
              action.run(async () => {
                await command("/admin/imports/products/commit", { rows, mode });
                refresh();
                if (batch + 1 < total) setBatch(batch + 1);
                else onClose();
              })
            }
          >
            {mode === "update" ? "Actualizar" : "Importar"}{" "}
            {part?.product_count ?? 0}{" "}
            {part?.product_count === 1 ? "producto" : "productos"}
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
