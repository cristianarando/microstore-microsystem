import { z } from "zod";
import {
  combinationKey,
  maxVariantAxes,
  optionText,
  variantLabel,
  type VariantOption,
} from "../../../shared/variant-options";

export const variantOptions = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(40),
      value: z.string().trim().min(1).max(80),
    }),
  )
  .max(maxVariantAxes)
  .refine(
    (options) =>
      new Set(options.map((o) => optionText(o.name))).size === options.length,
    "Cada atributo debe tener un nombre distinto.",
  )
  .refine(
    (options) => variantLabel(options).length <= 200,
    "La descripción de la combinación supera 200 caracteres.",
  )
  .optional();

export function optionColumns(
  options: VariantOption[] | undefined,
  label: string,
) {
  return options?.length
    ? {
        label: variantLabel(options),
        json: JSON.stringify(options),
        key: combinationKey(options),
      }
    : { label, json: null, key: null };
}

export function withOptions({
  options_json,
  option_key,
  ...row
}: Record<string, any>) {
  return {
    ...row,
    options: options_json ? (JSON.parse(options_json) as VariantOption[]) : [],
  };
}
