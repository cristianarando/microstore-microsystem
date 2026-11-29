import { useState } from "react";
import { api, command } from "../../core/api";
import { uploadImage } from "../../core/images";
import { Button, ErrorBox, Field, Panel } from "../../components";

export function StoreMediaPanel({
  config,
  owner,
  onUpdated,
}: {
  config: any;
  owner: boolean;
  onUpdated: (updatedConfig: any, publicStore: any) => void;
}) {
  const [imageBusy, setImageBusy] = useState(false),
    [imageError, setImageError] = useState("");

  async function syncStore() {
    const [updatedConfig, publicStore] = await Promise.all([
      api("/admin/config"),
      api("/public/store"),
    ]);
    onUpdated(updatedConfig, publicStore);
  }

  return (
    <Panel
      title="Identidad y pagos"
      description="Se guardan al subir o quitar cada imagen sin borrar el formulario"
    >
      <ErrorBox message={imageError} />
      {[
        ["logo", "Logotipo"],
        ["qr", "QR bancario del comercio"],
      ].map(([kind, label]) => (
        <div className="upload-setting" key={kind}>
          <strong>{label}</strong>
          {config[kind + "_key"] && (
            <>
              <img
                src={"/api/v1/public/images/" + config[kind + "_key"]}
                alt={label}
              />
              {owner && (
                <Button
                  type="button"
                  variant="ghost compact"
                  busy={imageBusy}
                  onClick={async () => {
                    if (imageBusy) return;
                    setImageBusy(true);
                    setImageError("");
                    try {
                      await command("/admin/config/images/" + kind, {}, "DELETE");
                      await syncStore();
                    } catch (e) {
                      setImageError((e as Error).message);
                    } finally {
                      setImageBusy(false);
                    }
                  }}
                >
                  Quitar {label.toLowerCase()}
                </Button>
              )}
            </>
          )}
          <Field label={"Subir " + label.toLowerCase()}>
            <input
              disabled={!owner || imageBusy}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file || imageBusy) return;
                setImageBusy(true);
                setImageError("");
                try {
                  await uploadImage("/admin/config/images/" + kind, file);
                  await syncStore();
                  input.value = "";
                } catch (err) {
                  setImageError((err as Error).message);
                } finally {
                  setImageBusy(false);
                }
              }}
            />
          </Field>
        </div>
      ))}
      <p className="info-note">
        QR de cobro manual. Microstore no verifica pagos bancarios.
      </p>
    </Panel>
  );
}
