export type VariantOption = { name: string; value: string };
export const maxVariantAxes = 6;
export const maxProductVariants = 100;
export const optionText = (text: string) =>
  text.trim().normalize("NFC").toLocaleLowerCase("es");
export const variantLabel = (options: VariantOption[]) =>
  options.map(({ name, value }) => name + ": " + value).join(" · ");

export function combinationKey(options: VariantOption[]) {
  return JSON.stringify(
    options
      .map(({ name, value }) => [optionText(name), optionText(value)])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
