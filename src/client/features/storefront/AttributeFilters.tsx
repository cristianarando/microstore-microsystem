import { maxFilterValues } from "../../../shared/catalog";
import { optionText, type VariantOption } from "../../../shared/variant-options";
import { useData } from "../../core/hooks";
import { ErrorBox } from "../../components";

export function AttributeFilters({
  category,
  query,
  selected,
  change,
}: {
  category: string;
  query: string;
  selected: VariantOption[];
  change: (options: VariantOption[]) => void;
}) {
  const { data, error } = useData<VariantOption[]>(
    "/public/variant-filters?" +
      new URLSearchParams({ category, q: query }).toString(),
  );
  const facets = new Map<string, { name: string; values: Set<string> }>();
  for (const option of [...(data ?? []), ...selected]) {
    const key = optionText(option.name);
    const facet = facets.get(key) ?? {
      name: option.name,
      values: new Set<string>(),
    };
    facet.values.add(option.value);
    facets.set(key, facet);
  }
  return (
    <>
      {error && <ErrorBox message={error} />}
      {[...facets].map(([key, facet]) => (
        <fieldset key={key} className="attribute-facet">
          <legend>{facet.name}</legend>
          <div>
            {[...facet.values].map((value) => {
              const current = selected.find(
                (o) =>
                  optionText(o.name) === key &&
                  optionText(o.value) === optionText(value),
              );
              return (
                <label key={value}>
                  <input
                    type="checkbox"
                    checked={!!current}
                    disabled={!current && selected.length >= maxFilterValues}
                    onChange={() =>
                      change(
                        current
                          ? selected.filter((o) => o !== current)
                          : [...selected, { name: facet.name, value }],
                      )
                    }
                  />
                  {value}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </>
  );
}
