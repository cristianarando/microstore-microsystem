import { useState } from "react";
import {
  KeyRound,
  Package,
  Pencil,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { can, useApp } from "../../core/context";
import { command } from "../../core/api";
import { labels } from "../../core/format";
import { useAction, useData } from "../../core/hooks";
import {
  Button,
  ChoiceCards,
  DataTable,
  Empty,
  ErrorBox,
  Field,
  Form,
  IconActionButton,
  Modal,
  PageHeading,
  SearchBox,
  type ChoiceOption,
} from "../../components";
import { RecoveryLinkModal } from "../auth";

const ROLE_OPTIONS: ChoiceOption[] = [
  {
    value: "SELLER",
    label: "Vendedor / cajero",
    description: "POS, pedidos, clientes y su propia caja",
    icon: <ShoppingBag size={16} />,
  },
  {
    value: "INVENTORY",
    label: "Inventario",
    description: "Existencias, compras y proveedores",
    icon: <Package size={16} />,
  },
  {
    value: "ADMIN",
    label: "Administrador",
    description: "Operación completa, gastos y reportes",
    icon: <ShieldCheck size={16} />,
  },
];

type TeamModal =
  | { kind: "create" }
  | { kind: "edit"; item: any }
  | { kind: "password"; item: any }
  | { kind: "delete"; item: any }
  | null;

export function TeamPage() {
  const { revision, refresh, user } = useApp(),
    { data: branches } = useData<any[]>(
      user?.role === "OWNER" ? "/admin/branches" : null,
      revision,
    ),
    { data, error } = useData<any[]>("/admin/team", revision),
    [statusFilter, setStatusFilter] = useState<"ACTIVE" | "INACTIVE" | "ALL">(
      "ACTIVE",
    ),
    [search, setSearch] = useState(""),
    [modal, setModal] = useState<TeamModal>(null),
    action = useAction();

  const activeCount = data?.filter((u) => u.active).length ?? 0;
  const inactiveCount = data?.filter((u) => !u.active).length ?? 0;
  const query = search.trim().toLowerCase();
  const items =
    data?.filter((u) => {
      if (statusFilter === "ACTIVE" && !u.active) return false;
      if (statusFilter === "INACTIVE" && u.active) return false;
      if (query && !(u.name + " " + u.email).toLowerCase().includes(query))
        return false;
      return true;
    }) ?? [];

  return (
    <>
      <PageHeading
        title="Equipo"
        description="Cada persona con el acceso que necesita."
        actions={
          can(user, "owner") && (
            <Button onClick={() => setModal({ kind: "create" })}>
              <Plus size={16} />
              Añadir empleado
            </Button>
          )
        }
      />
      <div className="tabs">
        {[
          ["ACTIVE", "Activos", activeCount],
          ["INACTIVE", "Desactivados", inactiveCount],
          ["ALL", "Todos", data?.length ?? 0],
        ].map(([key, label, count]) => (
          <button
            key={String(key)}
            type="button"
            className={statusFilter === key ? "active" : ""}
            aria-pressed={statusFilter === key}
            onClick={() =>
              setStatusFilter(key as "ACTIVE" | "INACTIVE" | "ALL")
            }
          >
            {label}
            <span>{count}</span>
          </button>
        ))}
      </div>
      <ErrorBox message={error || action.error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar por nombre o correo…"
          />
        </div>
        {items.length ? (
          <DataTable headers={["Persona", "Correo", "Rol", "Estado", ""]}>
            {items.map((u) => (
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
                <td>
                  <span
                    className={
                      "status-pill " + (u.active ? "active" : "inactive")
                    }
                  >
                    {u.active ? "Activo" : "Desactivado"}
                  </span>
                </td>
                <td>
                  {can(user, "owner") && u.role !== "OWNER" && (
                    <div className="row-actions">
                      <IconActionButton
                        label="Editar"
                        icon={<Pencil size={15} />}
                        onClick={() => setModal({ kind: "edit", item: u })}
                      />
                      {Boolean(u.active) && (
                        <RecoveryLinkModal userId={u.id} compactIcon />
                      )}
                      <IconActionButton
                        label="Cambiar contraseña"
                        icon={<KeyRound size={15} />}
                        onClick={() => setModal({ kind: "password", item: u })}
                      />
                      <IconActionButton
                        label={u.active ? "Desactivar" : "Activar"}
                        busy={action.busy}
                        icon={
                          u.active ? (
                            <UserX size={15} />
                          ) : (
                            <UserCheck size={15} />
                          )
                        }
                        onClick={() =>
                          action.run(() =>
                            command("/admin/team/" + u.id + "/status", {
                              active: !u.active,
                            }),
                          )
                        }
                      />
                      {!u.has_history && (
                        <IconActionButton
                          label="Eliminar"
                          tone="danger"
                          icon={<Trash2 size={15} />}
                          onClick={() => setModal({ kind: "delete", item: u })}
                        />
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty
            title={
              statusFilter === "INACTIVE" && !query
                ? "No hay cuentas desactivadas"
                : "Sin coincidencias en el equipo"
            }
            description={
              statusFilter === "INACTIVE" && !query
                ? "Las personas desactivadas aparecerán aquí para conservar su historial."
                : "Prueba con otro nombre, correo o filtro de estado."
            }
          />
        )}
      </div>
      <p className="info-note">
        Vendedor: POS, pedidos y caja propia. Inventario: existencias, compras y
        proveedores. Administrador: operación y reportes. Propietario:
        configuración, empleados y exportación.
      </p>
      {modal?.kind === "create" && (
        <Modal title="Añadir empleado" onClose={() => setModal(null)}>
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/team", {
                ...Object.fromEntries(f),
                ...(branches?.length ? { branches: f.getAll("branches") } : {}),
              })
            }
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
            <ChoiceCards
              label="Rol"
              name="role"
              defaultValue="SELLER"
              columns={1}
              options={ROLE_OPTIONS}
            />
            <fieldset>
              <legend>Sucursales autorizadas</legend>
              {branches?.map((b: any) => (
                <label key={b.id}>
                  <input
                    type="checkbox"
                    name="branches"
                    value={b.id}
                    defaultChecked={b.id === branches[0].id}
                  />
                  {b.name}
                </label>
              ))}
            </fieldset>
          </Form>
        </Modal>
      )}
      {modal?.kind === "edit" && (
        <Modal
          title={"Editar empleado · " + modal.item.name}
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
                "/admin/team/" + modal.item.id,
                Object.fromEntries(f),
                "PATCH",
              )
            }
          >
            <Field label="Nombre">
              <input name="name" defaultValue={modal.item.name} required />
            </Field>
            <Field label="Correo">
              <input
                name="email"
                type="email"
                defaultValue={modal.item.email}
                required
              />
            </Field>
            <ChoiceCards
              label="Rol"
              name="role"
              defaultValue={modal.item.role}
              columns={1}
              options={ROLE_OPTIONS}
            />
            <p className="info-note">
              Si cambias el correo o el rol, se cerrarán sus sesiones activas.
            </p>
            <fieldset>
              <legend>Sucursales autorizadas</legend>
              {branches?.map((b: any) => (
                <label key={b.id}>
                  <input
                    type="checkbox"
                    name="branches"
                    value={b.id}
                    defaultChecked={
                      modal.kind === "edit"
                        ? JSON.parse(modal.item.branch_ids).includes(b.id)
                        : b.id === branches[0].id
                    }
                  />
                  {b.name}
                </label>
              ))}
            </fieldset>
          </Form>
        </Modal>
      )}
      {modal?.kind === "password" && (
        <Modal
          title={"Cambiar contraseña · " + modal.item.name}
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
                "/admin/team/" + modal.item.id + "/password",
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
      {modal?.kind === "delete" && (
        <Modal
          title={"Eliminar cuenta · " + modal.item.name}
          onClose={() => setModal(null)}
        >
          <Form
            submit="Eliminar definitivamente"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={() =>
              command("/admin/team/" + modal.item.id, {}, "DELETE")
            }
          >
            <p>
              Esta cuenta no tiene operaciones ni inicios de sesión registrados.
              Se eliminará de forma permanente del sistema.
            </p>
            <p className="notice">
              Si prefieres conservar el usuario inactivo para reactivarlo luego,
              usa Desactivar en su lugar.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
