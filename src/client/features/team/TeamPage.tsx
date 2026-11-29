import { useState } from "react";
import { Plus } from "lucide-react";
import { can, useApp } from "../../core/context";
import { command } from "../../core/api";
import { labels } from "../../core/format";
import { useAction, useData } from "../../core/hooks";
import {
  Button,
  DataTable,
  ErrorBox,
  Field,
  Form,
  Modal,
  PageHeading,
} from "../../components";
import { RecoveryLinkModal } from "../auth";

export function TeamPage() {
  const { revision, refresh, user } = useApp(),
    { data, error } = useData<any[]>("/admin/team", revision),
    [modal, setModal] = useState<any>(null),
    action = useAction();
  return (
    <>
      <PageHeading
        title="Equipo"
        description="Cada persona con el acceso que necesita."
        actions={
          can(user, "owner") && (
            <Button onClick={() => setModal("new")}>
              <Plus size={16} />
              Añadir empleado
            </Button>
          )
        }
      />
      <ErrorBox message={error || action.error} />
      <div className="panel">
        <DataTable headers={["Persona", "Correo", "Rol", "Estado", ""]}>
          {data?.map((u) => (
            <tr key={u.id}>
              <td>
                <div className="product-cell">
                  <span className="avatar">
                    {u.name.slice(0, 2).toUpperCase()}
                  </span>
                  <strong>{u.name}</strong>
                </div>
              </td>
              <td>{u.email}</td>
              <td>{labels[u.role]}</td>
              <td>{u.active ? "Activo" : "Desactivado"}</td>
              <td>
                {can(user, "owner") && u.role !== "OWNER" && (
                  <div className="row-actions">
                    <RecoveryLinkModal userId={u.id} />
                    <Button variant="ghost compact" onClick={() => setModal(u)}>
                      Cambiar contraseña
                    </Button>
                    <Button
                      variant="ghost compact"
                      busy={action.busy}
                      onClick={() =>
                        action.run(() =>
                          command("/admin/team/" + u.id + "/status", {
                            active: !u.active,
                          }),
                        )
                      }
                    >
                      {u.active ? "Desactivar" : "Activar"}
                    </Button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </div>
      <p className="info-note">
        Vendedor: POS, pedidos y caja propia. Inventario: existencias, compras y
        proveedores. Administrador: operación y reportes. Propietario:
        configuración, empleados y exportación.
      </p>
      {modal === "new" && (
        <Modal title="Añadir empleado" onClose={() => setModal(null)}>
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) => command("/admin/team", Object.fromEntries(f))}
          >
            <Field label="Nombre">
              <input name="name" required />
            </Field>
            <Field label="Correo">
              <input name="email" type="email" required />
            </Field>
            <Field
              label="Contraseña inicial"
              hint="Mínimo 12 caracteres. Entrégala por un canal seguro."
            >
              <input
                name="password"
                type="password"
                minLength={12}
                required
                autoComplete="new-password"
              />
            </Field>
            <Field label="Rol">
              <select name="role">
                <option value="SELLER">Vendedor / cajero</option>
                <option value="INVENTORY">Inventario</option>
                <option value="ADMIN">Administrador</option>
              </select>
            </Field>
          </Form>
        </Modal>
      )}
      {modal?.id && (
        <Modal
          title={"Cambiar contraseña · " + modal.name}
          onClose={() => setModal(null)}
        >
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(
                "/admin/team/" + modal.id + "/password",
                Object.fromEntries(f),
              )
            }
          >
            <Field label="Nueva contraseña">
              <input
                name="password"
                type="password"
                minLength={12}
                required
                autoComplete="new-password"
              />
            </Field>
            <Field label="Tu contraseña de propietario">
              <input
                name="current_password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="Tu código de dos factores (si está activo)">
              <input name="otp" autoComplete="one-time-code" />
            </Field>
            <Field label="Motivo / verificación de identidad">
              <textarea name="reason" required minLength={3} />
            </Field>
            <p className="notice">
              Se cerrarán todas las sesiones de esta persona.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
