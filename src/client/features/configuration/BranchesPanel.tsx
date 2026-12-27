import { useState } from "react";
import { useApp } from "../../core/context";
import { api, command } from "../../core/api";
import { fstr, useData } from "../../core/hooks";
import { Button, ErrorBox, Field, Form, Modal } from "../../components";

export function BranchesPanel() {
  const { revision, refresh, setStore } = useApp(),
    { data, error } = useData<any[]>("/admin/branches", revision);
  const [edit, setEdit] = useState<any>(null);
  return (
    <section className="panel">
      <h2>Sucursales</h2>
      <ErrorBox message={error} />
      {data?.map((b) => (
        <p key={b.id}>
          <strong>{b.name}</strong> ·{" "}
          {b.active ? b.address || "Activa" : "Desactivada"}{" "}
          <Button variant="secondary compact" onClick={() => setEdit(b)}>
            Editar sucursal
          </Button>
        </p>
      ))}
      <Button
        onClick={() =>
          setEdit({ active: 1, pickup_enabled: 1, delivery_enabled: 1 })
        }
      >
        Nueva sucursal
      </Button>
      {edit && (
        <Modal
          title={edit.id ? "Editar sucursal" : "Nueva sucursal"}
          onClose={() => setEdit(null)}
        >
          <Form
            onCancel={() => setEdit(null)}
            onDone={() => {
              setEdit(null);
              refresh();
            }}
            onSubmit={async (f) => {
              await command(
                "/admin/branches" + (edit.id ? "/" + edit.id : ""),
                {
                  name: fstr(f, "name"),
                  address: fstr(f, "address"),
                  whatsapp: fstr(f, "whatsapp"),
                  hours: fstr(f, "hours"),
                  active: f.has("active"),
                  pickup_enabled: f.has("pickup_enabled"),
                  delivery_enabled: f.has("delivery_enabled"),
                },
                edit.id ? "PATCH" : "POST",
              );
              setStore(await api("/public/store"));
            }}
          >
            {[
              ["name", "Nombre"],
              ["address", "Dirección"],
              ["whatsapp", "WhatsApp (591…)"],
              ["hours", "Horarios"],
            ].map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  name={key}
                  defaultValue={edit[key]}
                  required={key === "name" || key === "whatsapp"}
                />
              </Field>
            ))}
            {!!edit.pending?.length && (
              <p className="notice">Antes de desactivar, resuelve {edit.pending.join(", ")}.</p>
            )}
            {[
              ["active", "Sucursal activa"],
              ["pickup_enabled", "Ofrece retiro"],
              ["delivery_enabled", "Ofrece delivery"],
            ].map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name={key}
                  defaultChecked={!!edit[key]}
                />
                {label}
              </label>
            ))}
          </Form>
        </Modal>
      )}
    </section>
  );
}
