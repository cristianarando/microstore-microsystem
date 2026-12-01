import type { CartVariant } from "../checkout/cart";

export type Category = {
  id: string;
  name: string;
  count: number;
  image_key: string | null;
};

export type Product = {
  product_id: string;
  name: string;
  description: string;
  category_id: string | null;
  category: string | null;
  image_key: string | null;
  variant_count: number;
  preferred_variant: string;
  price: number;
  available: number;
};

export type Selection = { items: Product[]; total: number; has_more: boolean };

export type { Offer } from "../checkout/cart";

export type Variant = CartVariant & {
  counted?: number;
  options?: import("../../../shared/variant-options").VariantOption[];
  product_id: string;
  description: string;
};

export type OrderResult = {
  code: string;
  tracking_url: string;
  whatsapp_url: string;
  message: string;
};
