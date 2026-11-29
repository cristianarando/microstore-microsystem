import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  maxVariantAxes,
  variantLabel,
  type VariantOption,
} from "../../../shared/variant-options";
import { Button, Field } from "../../components";

const suggestedNames = [
  "Color",
  "Talla",
  "Contenido",
  "Aroma",
  "Tono",
  "Acabado",
  "RAM",
  "Almacenamiento",
  "Unidades por paquete",
  "Material",
];

export function VariantAttributes({
  options,
  label,
  setOptions,
  setLabel,
}: {
  options: VariantOption[];
  label: string;
  setOptions: (values: VariantOption[]) => void;
  setLabel: (value: string) => void;
}) {
  const list = useId();
  return (
    <div className="variant-attributes">
      {!options.length && (
        <Field label="Nombre de la variante">
          <input
            value={label}
            maxLength={200}
            required
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ej. Presentación única"
          />
        </Field>
      )}
      {options.map((opt, i) => (
        <div className="option-row" key={i}>
          <Field label="Atributo">
            <input
              value={opt.name}
              list={list}
              required
              maxLength={40}
              placeholder="Ej. Contenido"
              onChange={(e) =>
                setOptions(
                  options.map((o, n) =>
                    n === i ? { ...o, name: e.target.value } : o,
                  ),
                )
              }
            />
          </Field>
          <Field label="Valor">
            <input
              value={opt.value}
              required
              maxLength={80}
              placeholder="Ej. 50 ml"
              onChange={(e) =>
                setOptions(
                  options.map((o, n) =>
                    n === i ? { ...o, value: e.target.value } : o,
                  ),
                )
              }
            />
          </Field>
          <button
            className="icon-button"
            type="button"
            aria-label={"Quitar atributo " + (opt.name || i + 1)}
            onClick={() => setOptions(options.filter((_, n) => n !== i))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <datalist id={list}>
        {suggestedNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {options.length < maxVariantAxes && (
        <Button
          type="button"
          variant="ghost compact"
          onClick={() => setOptions([...options, { name: "", value: "" }])}
        >
          <Plus size={15} /> Añadir atributo
        </Button>
      )}
    </div>
  );
}

export function VariantFormFields({
  prefix,
  initialLabel = "Única",
  initialOptions = [],
}: {
  prefix: string;
  initialLabel?: string;
  initialOptions?: VariantOption[];
}) {
  const [label, setLabel] = useState(initialLabel);
  const [options, setOptions] = useState(initialOptions);
  return (
    <>
      <VariantAttributes {...{ label, options, setLabel, setOptions }} />
      <input
        type="hidden"
        name={prefix + "attributes"}
        value={options.length ? variantLabel(options) : label}
      />
      <input
        type="hidden"
        name={prefix + "options"}
        value={JSON.stringify(options)}
      />
    </>
  );
}
