export const money = (value: number = 0) =>
  "Bs " +
  new Intl.NumberFormat("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);

export function toCents(value: FormDataEntryValue | null) {
  const s = String(value ?? "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw new Error("Ingresa un monto válido, con hasta dos decimales.");
  const [whole, fraction = ""] = s.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export const date = (value: string) =>
  new Date(value).toLocaleString("es-BO", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/La_Paz" });

export const labels: Record<string, string> = {
  PENDING_CONFIRMATION: "Por confirmar",
  CONFIRMED: "Confirmado",
  READY: "Listo para entregar",
  OUT_FOR_DELIVERY: "En reparto",
  FULFILLED: "Entregado",
  CANCELLED: "Cancelado",
  ORDERED: "Por recibir",
  PARTIALLY_RECEIVED: "Recepción parcial",
  RECEIVED: "Recibido",
  CANCELLED_REMAINDER: "Pendiente cancelado",
  CASH: "Efectivo",
  BANK_TRANSFER: "Transferencia",
  BANK_QR: "QR bancario",
  OWNER: "Propietario",
  ADMIN: "Administrador",
  SELLER: "Vendedor",
  INVENTORY: "Inventario",
  MIXED: "Pago combinado",
  COST_STOCK: "Conciliación de inventario",
  COST_SALE: "Conciliación de costo de venta",
  COST_TRANSFER: "Conciliación de traslado",
  TRANSFER_IN: "Recepción de traslado",
  TRANSFER_OUT: "Despacho de traslado",
  COUNT_PAUSED: "Conteo desactivado",
  COUNT_REACTIVATION: "Ajuste por reactivación",
  PHYSICAL_COUNT: "Conteo físico",
  SALE_OUT: "Venta",
  RESERVE: "Reserva",
  RELEASE: "Liberación",
  INITIAL: "Stock inicial",
  ADJUSTMENT: "Ajuste",
  PURCHASE_IN: "Compra",
  RETURN_IN: "Devolución",
  SALE: "Venta",
  PAYMENT: "Cobro",
  EXPENSE: "Gasto",
  REFUND: "Reembolso",
  MANUAL_IN: "Ingreso manual",
  MANUAL_OUT: "Retiro manual",
};
