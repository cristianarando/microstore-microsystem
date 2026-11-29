import { optionText } from "../../../shared/variant-options";
import { money } from "../../core/format";
import { Field } from "../../components";
import type { Variant } from "./shop-types";

export function VariantChooser({
  variants,
  selected,
  onSelect,
}: {
  variants: Variant[];
  selected: Variant;
  onSelect: (id: string) => void;
}) {
  const axes = variants[0]?.options ?? [];
  const rows = variants.map((variant) => ({
    variant,
    values: new Map(variant.options?.map((o) => [optionText(o.name), o.value])),
  }));
  if (
    !axes.length ||
    rows.some(
      ({ values }) =>
        axes.length !== values.size ||
        axes.some((axis) => !values.has(optionText(axis.name))),
    )
  ) {
    return (
      <Field label="Elige tu variante">
        <select value={selected.id} onChange={(e) => onSelect(e.target.value)}>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.attributes} · {money(v.price)}
              {v.available <= 0 ? " · Agotado" : ""}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  const current = rows.find(({ variant }) => variant.id === selected.id)!.values;
  return (
    <div className="variant-choices">
      {axes.map((axis, index) => {
        const key = optionText(axis.name);
        const values = new Map(
          rows.map((row) => [
            optionText(row.values.get(key)!),
            row.values.get(key)!,
          ]),
        );
        const matchesEarlier = rows.filter((row) =>
          axes.slice(0, index).every((prior) => {
            const name = optionText(prior.name);
            return (
              optionText(row.values.get(name)!) ===
              optionText(current.get(name)!)
            );
          }),
        );
        const choices = [...values].map(([value, label]) => {
          const strictMatching = matchesEarlier.filter(
            (row) => optionText(row.values.get(key)!) === value,
          );
          const anyMatching = rows.filter(
            (row) => optionText(row.values.get(key)!) === value,
          );
          const direct = strictMatching.length > 0;
          const matching = direct ? strictMatching : anyMatching;
          function score(row: (typeof rows)[number]) {
            return (
              Number(row.variant.available > 0) * (axes.length + 1) +
              axes.filter(
                (a) =>
                  optionText(row.values.get(optionText(a.name))!) ===
                  optionText(current.get(optionText(a.name))!),
              ).length
            );
          }
          const bestRow = matching.sort(
            (a, b) => score(b) - score(a) || a.variant.price - b.variant.price,
          )[0];
          const best = bestRow?.variant;
          const priorLabel =
            !direct && bestRow
              ? axes
                  .slice(0, index)
                  .map((a) => bestRow.values.get(optionText(a.name)))
                  .filter(Boolean)
                  .join(" / ")
              : "";
          return {
            value,
            direct,
            label:
              label +
              (!best
                ? " · Sin combinación"
                : (!direct && priorLabel ? " · En " + priorLabel : "") +
                  (best.available <= 0 ? " · Agotado" : "")),
            best,
          };
        });
        if (choices.length > 8)
          return (
            <Field key={key} label={axis.name}>
              <select
                value={optionText(current.get(key)!)}
                onChange={(e) => {
                  const v = choices.find((c) => c.value === e.target.value)?.best;
                  if (v) onSelect(v.id);
                }}
              >
                {choices.map((c) => (
                  <option key={c.value} disabled={!c.best} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          );
        return (
          <fieldset key={key}>
            <legend>{axis.name}</legend>
            {choices.map((c) => (
              <button
                type="button"
                key={c.value}
                disabled={!c.best}
                data-cross={!c.direct || undefined}
                aria-pressed={optionText(current.get(key)!) === c.value}
                onClick={() => {
                  if (c.best && optionText(current.get(key)!) !== c.value)
                    onSelect(c.best.id);
                }}
              >
                {c.label}
              </button>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}
