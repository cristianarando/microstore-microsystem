import { useState } from "react";
import { can, useApp } from "../../core/context";
import { api, command } from "../../core/api";
import { fstr } from "../../core/hooks";
import { ChoiceCards, Field, Form, Panel } from "../../components";
import { normalizeMerchantWhatsapp } from "../../../shared/phone";

export function StoreDetailsForm({
  config,
  formKey,
  dirty,
  onDirtyChange,
  onSaved,
}: {
  config: any;
  formKey: number;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (updatedConfig: any, publicStore: any) => void;
}) {
  const { user } = useApp();
  const owner = can(user, "owner");

  const [catalog, setCatalog] = useState(!!config.catalog_enabled);
  const [orders, setOrders] = useState(!!config.orders_enabled);

  return (
    <Panel
      title="Datos del comercio"
      description="Información que verán tus clientes"
    >
      <Form
        key={formKey}
        submitDisabled={!owner}
        onSubmit={async (f) => {
          if (!["payment_cash","payment_qr","payment_transfer"].some(key=>f.has(key)))
            throw new Error("Mantén al menos un medio de cobro. Puedes pausar los pedidos online o el punto de venta.");
          const rawWhatsapp = fstr(f, "whatsapp");
          await command(
            "/admin/config",
            {
              ...Object.fromEntries(f),
              whatsapp: normalizeMerchantWhatsapp(rawWhatsapp) ?? rawWhatsapp,
              ...Object.fromEntries(
                [
                  "catalog_enabled",
                  "orders_enabled",
                  "pos_enabled",
                  "pickup_enabled",
                  "delivery_enabled",
                  "payment_cash",
                  "payment_transfer",
                  "payment_qr",
                  "maintenance_mode",
                ].map((key) => [
                  key,
                  !orders &&
                  (key === "pickup_enabled" || key === "delivery_enabled")
                    ? !!config[key]
                    : f.get(key) === "on",
                ]),
              ),
              pending_expiry_hours: Number(f.get("pending_expiry_hours")),
              version: config.version,
            },
            "PATCH",
          );
          const [updatedConfig, publicStore] = await Promise.all([
            api("/admin/config"),
            api("/public/store"),
          ]);
          onSaved(updatedConfig, publicStore);
        }}
      >
        <div
          onInput={() => onDirtyChange(true)}
          onChange={() => onDirtyChange(true)}
        >
          <Field label="Nombre comercial">
            <input
              name="name"
              defaultValue={config.name}
              required
              disabled={!owner}
            />
          </Field>
          <div className="form-grid">
            <Field
              label="WhatsApp del comercio"
              hint="Código de país 591 + 8 dígitos. Ej. 59170000000"
            >
              <input
                name="whatsapp"
                defaultValue={config.whatsapp}
                required
                disabled={!owner}
              />
            </Field>
            <Field label="Horario">
              <input
                name="hours"
                defaultValue={config.hours}
                disabled={!owner}
              />
            </Field>
          </div>
          <ChoiceCards
            label="Color de marca"
            name="primary_color"
            defaultValue={config.primary_color}
            disabled={!owner}
            compact
            options={[
              { value: "#171717", label: "Negro", swatch: "#171717" },
              { value: "#23634c", label: "Verde bosque", swatch: "#23634c" },
              { value: "#245d85", label: "Azul profundo", swatch: "#245d85" },
              { value: "#6c4b80", label: "Ciruela", swatch: "#6c4b80" },
              { value: "#8a5339", label: "Terracota", swatch: "#8a5339" },
            ]}
          />
          <Field label="Dirección del local">
            <input
              name="address"
              defaultValue={config.address}
              disabled={!owner}
            />
          </Field>
          <Field
            label="Enlace de Google Maps"
            hint="En la ficha de la sucursal, usa Compartir → Copiar enlace."
          >
            <input
              name="maps_url"
              type="url"
              placeholder="https://maps.app.goo.gl/…"
              defaultValue={config.maps_url}
              disabled={!owner}
              maxLength={4096}
            />
          </Field>
          <Field
            label="Mapa insertado (opcional)"
            hint="Para mostrar el pin exacto, pega el HTML de Compartir → Insertar un mapa → Copiar HTML."
          >
            <textarea
              name="maps_embed"
              rows={2}
              defaultValue={config.maps_embed}
              disabled={!owner}
              maxLength={8192}
            />
          </Field>
          <Field label="Política de privacidad">
            <textarea
              name="privacy"
              rows={3}
              defaultValue={config.privacy}
              disabled={!owner}
            />
          </Field>
          <Field label="Términos de compra y devoluciones">
            <textarea
              name="terms"
              rows={3}
              defaultValue={config.terms}
              disabled={!owner}
            />
          </Field>
          <h3>Operación y disponibilidad</h3>
          <Field label="Aplicar perfil inicial">
            <select
              disabled={!owner}
              defaultValue=""
              onChange={(e) => {
                const profile = e.target.value,
                  form = e.currentTarget.form;
                if (!form || !profile) return;
                setCatalog(profile !== "pos");
                setOrders(profile === "online" || profile === "complete");
                (
                  form.elements.namedItem("pos_enabled") as HTMLInputElement
                ).checked = profile === "pos" || profile === "complete";
                onDirtyChange(true);
              }}
            >
              <option value="">Personalizado</option>
              <option value="catalog">Solo catálogo</option>
              <option value="online">Catálogo y pedidos online</option>
              <option value="pos">Solo punto de venta</option>
              <option value="complete">Tienda y punto de venta</option>
            </select>
          </Field>
          <label className="checkbox">
            <input
              type="checkbox"
              name="catalog_enabled"
              checked={catalog}
              disabled={!owner}
              onChange={(e) => {
                setCatalog(e.target.checked);
                if (!e.target.checked) setOrders(false);
              }}
            />
            Catálogo público
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              name="orders_enabled"
              checked={orders && catalog}
              disabled={!owner || !catalog}
              onChange={(e) => setOrders(e.target.checked)}
            />
            Pedidos online
          </label>
          {!catalog && !!config.catalog_enabled && (
            <p role="alert" className="notice">
              Al guardar, se ocultará el catálogo y se pausarán los pedidos
              online nuevos, incluso desde enlaces y carritos abiertos. Podrás
              seguir atendiendo los pedidos registrados y tus clientes
              conservarán el seguimiento.
            </p>
          )}
          {[
            ["pos_enabled", "Punto de venta"],
            ["pickup_enabled", "Retiro en tienda"],
            ["delivery_enabled", "Delivery en zonas habilitadas"],
            ["payment_cash", "Cobro en efectivo"],
            ["payment_transfer", "Transferencia manual"],
            ["payment_qr", "QR bancario manual"],
            [
              "maintenance_mode",
              "Modo mantenimiento: bloquear nuevas operaciones",
            ],
          ].map(([key, label]) => (
            <label className="checkbox" key={key}>
              <input
                type="checkbox"
                name={key}
                defaultChecked={!!config[key]}
                disabled={
                  !owner ||
                  ((!catalog || !orders) &&
                    (key === "pickup_enabled" || key === "delivery_enabled"))
                }
              />
              {label}
            </label>
          ))}
          <Field label="Vencimiento de solicitudes sin confirmar (horas)">
            <input
              name="pending_expiry_hours"
              type="number"
              min="1"
              max="720"
              defaultValue={config.pending_expiry_hours}
              disabled={!owner}
              required
            />
          </Field>
          <p className="info-note">
            Solo las solicitudes sin confirmar pueden vencer. Los pedidos
            aceptados conservan su reserva hasta resolución manual.
          </p>
          {dirty && (
            <p className="notice">
              Tienes cambios sin guardar en los datos del comercio.
            </p>
          )}
          {!owner && (
            <p className="notice">
              Solo el propietario puede guardar cambios de configuración.
            </p>
          )}
        </div>
      </Form>
    </Panel>
  );
}
