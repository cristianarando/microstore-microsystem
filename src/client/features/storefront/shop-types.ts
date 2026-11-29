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

export type Offer = { id: string; available: number; price: number };

export type Variant = Offer & {
  options?: import("../../../shared/variant-options").VariantOption[];
  product_id: string;
  name: string;
  description: string;
  image_key: string | null;
  attributes: string;
  sku: string;
};

export type OrderResult = {
  code: string;
  tracking_url: string;
  whatsapp_url: string;
  message: string;
};
