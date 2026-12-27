import { toCents } from "../../core/format";
import {
  variantLabel,
  maxProductVariants,
} from "../../../shared/variant-options";

export function parseCsv(text: string) {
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

export const csvFields = {
  name: "Nombre",
  sku: "SKU",
  attributes: "Variante",
  product_group: "Grupo",
  price: "Precio",
  cost: "Costo promedio",
  initial_stock: "Existencias (unidades)",
  minimum: "Mínimo (unidades)",
  options_json: "Opciones (JSON)",
};
export type ImportMode = "create" | "update";
type Unit = "" | "bob" | "cents";
export type CsvFile = {
  headers: string[];
  records: string[][];
  mapping: string[];
  unit: Unit;
};
const aliases: Record<string, string> = {
  sku: "sku",
  nombre: "name",
  variante: "attributes",
  grupo: "product_group",
  precio_bs: "price",
  costo_promedio_bs: "cost",
  existencias_unidades: "initial_stock",
  minimo_unidades: "minimum",
  opciones_json: "options_json",
  on_hand: "initial_stock",
  avg_cost: "cost",
};

export function openCsv(text: string): CsvFile {
  const [header, ...records] = parseCsv(text.replace(/^\uFEFF/, ""));
  const headers = (header ?? []).map((h) => h.trim());
  if (!headers.length || !records.length || records.length > 20000)
    throw new Error("Elige un CSV con encabezados y entre 1 y 20.000 filas.");
  if (new Set(headers).size !== headers.length)
    throw new Error("El archivo tiene encabezados repetidos.");
  const report = ["price", "avg_cost", "on_hand", "reserved"].every((h) =>
    headers.includes(h),
  );
  const template =
    headers.includes("precio_bs") ||
    (["name", "sku", "price"].every((h) => headers.includes(h)) &&
      ["initial_stock", "minimum", "product_group", "cost"].some((h) =>
        headers.includes(h),
      ));
  return {
    headers,
    records,
    unit: report ? "cents" : template ? "bob" : "",
    mapping: headers.map(
      (h) =>
        aliases[h.toLowerCase()] ??
        (Object.hasOwn(csvFields, h) || h.startsWith("opcion:") ? h : ""),
    ),
  };
}

export function mapCsv(file: CsvFile, mode: ImportMode) {
  const errors: string[] = [],
    rows: Record<string, unknown>[] = [];
  const fields = file.mapping.filter(Boolean);
  const monetary =
    fields.includes("price") || (mode === "create" && fields.includes("cost"));
  if (monetary && !file.unit) errors.push("Elige la unidad de los montos.");
  if (
    mode === "update" &&
    !fields.includes("price") &&
    !fields.includes("minimum")
  )
    errors.push("Asigna una columna de precio o mínimo para actualizar.");
  if (new Set(fields).size !== fields.length)
    errors.push("Asigna cada campo una sola vez.");
  if (
    !(mode === "update" ? ["sku"] : ["sku", "name", "price"]).every((h) =>
      fields.includes(h),
    )
  )
    errors.push("Completa la asignación de las columnas obligatorias.");
  if (errors.length) return { rows, errors };
  const amount = (value: string) => {
    if (file.unit === "bob") return toCents(value);
    if (!/^\d+$/.test(value))
      throw new Error("Los centavos deben ser enteros.");
    return Number(value);
  };
  file.records.forEach((record, index) => {
    try {
      if (record.length !== file.headers.length)
        throw new Error("La cantidad de columnas difiere del encabezado.");
      const o: Record<string, string> = {};
      file.mapping.forEach((key, i) => {
        if (key && record[i].trim()) {
          const value = record[i].trim();
          o[key] =
            (file.headers.includes("precio_bs") ||
              [
                "sku",
                "price",
                "on_hand",
                "avg_cost",
                "reserved",
                "branch_id",
              ].every((key) => file.headers.includes(key))) &&
            /^'[\x27=+@\-\t\r]/.test(value)
              ? value.slice(1)
              : value;
        }
      });
      const row: Record<string, unknown> = { sku: o.sku };
      if (o.price) row.price = amount(o.price);
      if (o.minimum) row.minimum = Number(o.minimum);
      if (mode === "create") {
        const options = Object.entries(o)
          .filter(([key]) => key.startsWith("opcion:"))
          .map(([key, value]) => ({ name: key.slice(7).trim(), value }));
        Object.assign(row, {
          name: o.name,
          attributes: options.length
            ? variantLabel(options)
            : o.attributes || "Única",
          initial_stock: Number(o.initial_stock ?? 0),
          minimum: row.minimum ?? 3,
          cost: o.cost ? amount(o.cost) : null,
        });
        if (options.length || o.options_json)
          row.options = options.length ? options : JSON.parse(o.options_json);
        if (o.product_group) row.product_group = o.product_group;
      }
      rows.push(row);
    } catch (e) {
      errors.push("Fila " + (index + 1) + ": " + (e as Error).message);
    }
  });
  return { rows, errors };
}

// Preserve complete product groups even if variants are separated in the file.
// The server still validates and commits no more than 500 rows per transaction.
export function csvBatches(rows: Record<string, unknown>[]) {
  const seen = new Set<string>();
  const groups = new Map<string, typeof rows>();
  for (const [index, row] of rows.entries()) {
    const sku = String(row.sku ?? "").trim();
    if (!sku) throw new Error("Falta el SKU en la fila " + (index + 1) + ".");
    if (seen.has(sku)) throw new Error("SKU duplicado " + sku);
    seen.add(sku);
    const key = row.product_group
      ? "product:" + row.product_group
      : "row:" + index;
    const variants = groups.get(key) ?? [];
    variants.push(row);
    if (variants.length > maxProductVariants)
      throw new Error(
        "El grupo " +
          row.product_group +
          " supera las " +
          maxProductVariants +
          " variantes.",
      );
    groups.set(key, variants);
  }
  const batches: (typeof rows)[] = [];
  for (const group of groups.values()) {
    let batch = batches.at(-1);
    if (!batch || batch.length + group.length > 500) {
      batch = [];
      batches.push(batch);
    }
    batch.push(...group);
  }
  return batches;
}
