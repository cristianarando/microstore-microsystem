import { useApp } from "../../core/context";

export function LegalPage({ type }: { type: "terms" | "privacy" }) {
  const { store } = useApp();
  return (
    <main className="market-wrap market-page market-info market-legal">
      <h1>
        {type === "privacy"
          ? "Política de privacidad"
          : "Compra, entrega y devoluciones"}
      </h1>
      <p style={{ whiteSpace: "pre-wrap" }}>
        {store?.[type] ||
          (type === "privacy"
            ? "Recabamos nombre, teléfono y, para delivery, dirección, únicamente para gestionar tu solicitud y coordinar la entrega. Contacta al comercio para solicitar acceso, corrección o eliminación de tus datos, sujeto a obligaciones de conservación."
            : "Las solicitudes están sujetas a disponibilidad y confirmación del comercio. El pago se coordina directamente por efectivo, transferencia o QR bancario con verificación manual. Contacta al comercio para conocer sus condiciones de entrega y devoluciones. Los comprobantes emitidos por este sistema no son documentos fiscales.")}
      </p>
      <h2>Contacto del comercio</h2>
      <p>
        {store?.name}
        <br />
        {store?.address}
        <br />
        {store?.whatsapp}
      </p>
      <p className="info-note">
        Los pagos y la entrega son gestionados directamente por el comercio.
      </p>
    </main>
  );
}
