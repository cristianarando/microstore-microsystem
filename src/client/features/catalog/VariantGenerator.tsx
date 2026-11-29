import { useState } from "react";
import {
  maxProductVariants,
  maxVariantAxes,
  optionText,
  variantLabel,
  type VariantOption,
} from "../../../shared/variant-options";
import { Button, ErrorBox, Field } from "../../components";

const examples = {
  Perfumería: [["Contenido", "30 ml, 50 ml, 100 ml"]],
  Maquillaje: [
    ["Tono", "Arena, Miel"],
    ["Acabado", "Mate, Satinado"],
  ],
  Tecnología: [
    ["RAM", "8 GB, 16 GB"],
    ["Almacenamiento", "256 GB, 512 GB"],
  ],
  Ropa: [
    ["Talla", "S, M, L"],
    ["Color", "Blanco, Negro"],
  ],
};

export type VariantDefaults = { sku: string; price: string; stock: number };

export function VariantGenerator({
  onGenerate,
}: {
  onGenerate: (options: VariantOption[][], defaults: VariantDefaults) => number;
}) {
  const [sku, setSku] = useState(""),
    [price, setPrice] = useState(""),
    [stock, setStock] = useState("0");
  const [axes, setAxes] = useState([["", ""]]);
  const [template, setTemplate] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const rows = axes.map(([name, list]) => ({
    name: name.trim(),
    values: list
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  }));
  const count = rows.reduce((n, axis) => n * axis.values.length, 1);
  function edit(next: string[][]) {
    setAxes(next);
    setTemplate("");
    setMessage("");
    setError("");
  }
  function generate() {
    try {
      const names = rows.map((r) => optionText(r.name));
      if (new Set(names).size !== names.length)
        throw new Error("Usa un nombre distinto para cada atributo.");
      let combinations: VariantOption[][] = [[]];
      for (const axis of rows) {
        if (
          !axis.name ||
          !axis.values.length ||
          new Set(axis.values.map(optionText)).size !== axis.values.length
        )
          throw new Error(
            "Completa el nombre y los valores de cada atributo sin repetirlos.",
          );
        if (axis.values.some((value) => value.length > 80))
          throw new Error("Cada valor admite hasta 80 caracteres.");
        if (count > maxProductVariants)
          throw new Error(
            "El máximo por producto es de " +
              maxProductVariants +
              " variantes.",
          );
        combinations = combinations.flatMap((group) =>
          axis.values.map((value) => [...group, { name: axis.name, value }]),
        );
      }
      if (combinations.some((group) => variantLabel(group).length > 200))
        throw new Error(
          "Acorta los atributos para que cada combinación tenga hasta 200 caracteres.",
        );
      if (
        (price &&
          (!/^\d+(?:\.\d{1,2})?$/.test(price) || Number(price) > 1000000)) ||
        !/^\d+$/.test(stock) ||
        Number(stock) > 100000
      )
        throw new Error(
          "Revisa el precio y las existencias iniciales por variante.",
        );
      const n = onGenerate(combinations, {
        sku: sku.trim(),
        price,
        stock: Number(stock),
      });
      setMessage(
        n
          ? "Variantes añadidas: " +
              n +
              ". Completa los SKU, precios y existencias."
          : "Estas combinaciones ya están en el producto.",
      );
      setError("");
    } catch (err) {
      setError((err as Error).message);
      setMessage("");
    }
  }
  return (
    <details className="variant-generator">
      <summary>Generar combinaciones de atributos</summary>
      <Field label="Punto de partida">
        <select
          value={template}
          onChange={(e) => {
            const value = e.target.value;
            edit(examples[value as keyof typeof examples] ?? [["", ""]]);
            setTemplate(value);
          }}
        >
          <option value="">Personalizado</option>
          {Object.keys(examples).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
      {axes.map((axis, i) => (
        <div className="option-row" key={i}>
          <Field label="Nombre del atributo">
            <input
              value={axis[0]}
              maxLength={40}
              placeholder="Ej. Material"
              onChange={(e) =>
                edit(axes.map((r, n) => (n === i ? [e.target.value, r[1]] : r)))
              }
            />
          </Field>
          <Field label="Valores separados por comas">
            <input
              value={axis[1]}
              placeholder="Algodón, Lino"
              onChange={(e) =>
                edit(axes.map((r, n) => (n === i ? [r[0], e.target.value] : r)))
              }
            />
          </Field>
          {axes.length > 1 && (
            <button
              type="button"
              className="text-button"
              onClick={() => edit(axes.filter((_, n) => n !== i))}
            >
              Quitar
            </button>
          )}
        </div>
      ))}
      <div className="form-grid">
        <Field label="Prefijo de SKU (opcional)">
          <input
            value={sku}
            maxLength={80}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Ej. PERF"
          />
        </Field>
        <Field label="Precio común en Bs (opcional)">
          <input
            type="number"
            min="0"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        <Field label="Stock inicial por combinación">
          <input
            type="number"
            min="0"
            max="100000"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />
        </Field>
      </div>
      <div className="variant-actions">
        {axes.length < maxVariantAxes && (
          <Button
            type="button"
            variant="secondary compact"
            onClick={() => edit([...axes, ["", ""]])}
          >
            Otro atributo
          </Button>
        )}
        <Button type="button" onClick={generate}>
          Generar {count} {count === 1 ? "variante" : "variantes"}
        </Button>
      </div>
      <ErrorBox message={error} />
      {message && <p role="status">{message}</p>}
    </details>
  );
}
