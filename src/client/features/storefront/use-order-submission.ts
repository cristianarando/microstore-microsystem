import { useState } from "react";
import { isDefinitiveRejection } from "../../core/api";
import { useCheckoutRecovery } from "../checkout/checkout-recovery";
import type { OrderResult } from "./shop-types";
import type { basket } from "../checkout/cart";

export type OrderRequest = {
  items: ReturnType<typeof basket>;
  customer: { name: string; phone: string };
  delivery_type: string;
  expected_fee: number;
  branch_id?: string;
  zone_id?: string;
  address: string;
  notes: string;
};

export function useOrderSubmission(
  onRecorded: (result: OrderResult, items: OrderRequest["items"]) => void,
) {
  const recovery = useCheckoutRecovery<OrderRequest>(
    "microstore-pending-order",
    "/public/orders",
  );
  const [rejection, setRejection] = useState("");
  async function send(body: OrderRequest) {
    setRejection("");
    try {
      await recovery.submit<OrderResult>(body, (result, original) =>
        onRecorded(result, original.items),
      );
    } catch (error) {
      if (recovery.pending && isDefinitiveRejection(error))
        setRejection(
          error.code === "INVENTORY_INSUFFICIENT"
            ? error.message
            : "La solicitud no se registró. " + error.message,
        );
      throw error;
    }
  }
  return {
    pending: recovery.pending,
    send,
    rejection: recovery.error || rejection,
  };
}
