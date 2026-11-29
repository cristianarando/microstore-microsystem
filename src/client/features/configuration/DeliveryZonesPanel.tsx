import { useState } from "react";
import { Plus } from "lucide-react";
import { command } from "../../core/api";
import { money } from "../../core/format";
import { Button, ErrorBox, Panel } from "../../components";

export function DeliveryZonesPanel({
  zones,
  zonesError,
  owner,
  onChanged,
  onOpenModal,
}: {
  zones: any[] | null;
  zonesError: string;
  owner: boolean;
  onChanged: () => void;
  onOpenModal: (modal: any) => void;
}) {
  const [zoneBusy, setZoneBusy] = useState(false),
    [zoneError, setZoneError] = useState("");

  return (
    <Panel
      title="Zonas de delivery"
      description="Se guardan aparte sin afectar los datos del comercio"
      action={
        owner && (
          <Button
            type="button"
            variant="ghost compact"
            onClick={() => onOpenModal("zone")}
          >
            <Plus size={15} />
            Añadir
          </Button>
        )
      }
    >
      <ErrorBox message={zoneError || zonesError} />
      {zones?.map((z) => (
        <div className="setting-row" key={z.id}>
          <span>
            <strong>{z.name}</strong>
            <small>
              {money(z.fee)} · {z.active ? "Activa" : "Inactiva"}
              {typeof z.order_count === "number" && z.order_count > 0
                ? ` · ${z.order_count} pedido${z.order_count === 1 ? "" : "s"}`
                : ""}
            </small>
          </span>
          {owner && (
            <div className="row-actions">
              <Button
                type="button"
                variant="ghost compact"
                onClick={() => onOpenModal({ editZone: z })}
              >
                Editar
              </Button>
              <Button
                type="button"
                variant="ghost compact"
                busy={zoneBusy}
                onClick={async () => {
                  if (zoneBusy) return;
                  setZoneBusy(true);
                  setZoneError("");
                  try {
                    await command("/admin/delivery-zones/" + z.id + "/toggle", {
                      active: !z.active,
                    });
                    onChanged();
                  } catch (e) {
                    setZoneError((e as Error).message);
                  } finally {
                    setZoneBusy(false);
                  }
                }}
              >
                {z.active ? "Desactivar" : "Activar"}
              </Button>
              <Button
                type="button"
                variant="ghost compact"
                onClick={() => onOpenModal({ deleteZone: z })}
              >
                Eliminar
              </Button>
            </div>
          )}
        </div>
      ))}
      {zones && !zones.length && (
        <p className="info-note">
          Sin zonas activas, la tienda ofrece retiro en local.
        </p>
      )}
    </Panel>
  );
}
