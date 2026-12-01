export function foldSearch(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function matchesVariant(
  words: string[],
  variant: {
    name: string;
    sku: string;
    attributes: string;
    barcode?: string | null;
    category?: string | null;
  },
) {
  const text = foldSearch(
    [
      variant.name,
      variant.sku,
      variant.attributes,
      variant.barcode,
      variant.category,
    ].join(" "),
  );
  return words.every((word) => text.includes(word));
}
