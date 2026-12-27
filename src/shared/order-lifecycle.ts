export function nextOrderStatuses(status: string, delivery: string): string[] {
  switch (status) {
    case "PENDING_CONFIRMATION":
      return ["CONFIRMED", "CANCELLED"];
    case "CONFIRMED":
      return ["READY", "CANCELLED"];
    case "READY":
      return [
        delivery === "DELIVERY" ? "OUT_FOR_DELIVERY" : "FULFILLED",
        "CANCELLED",
      ];
    case "OUT_FOR_DELIVERY":
      return ["FULFILLED", "READY", "CANCELLED"];
    default:
      return [];
  }
}

export function returnsFromDelivery(status: string, target: string) {
  return status === "OUT_FOR_DELIVERY" && (target === "CANCELLED" || target === "READY");
}

export function pendingRefund(
  order: {
    status: string;
    total: number;
    returned_amount: number;
    refunded_amount: number;
    exchange_credit?: number;
  },
  paid: boolean,
) {
  const due =
    order.status === "CANCELLED" && paid ? order.total : order.returned_amount;
  return Math.max(0, due - order.refunded_amount - (order.exchange_credit ?? 0));
}
