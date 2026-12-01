import { BranchesPanel } from "./BranchesPanel";
import { useEffect, useState } from "react";
import { can, useApp } from "../../core/context";
import { command } from "../../core/api";
import { money, toCents } from "../../core/format";
import { fstr, useData } from "../../core/hooks";
import {
  ErrorBox,
  Field,
  Form,
  Loading,
  Modal,
  MoneyInput,
  PageHeading,
} from "../../components";
import { StoreDetailsForm } from "./StoreDetailsForm";
import { StoreMediaPanel } from "./StoreMediaPanel";
import { DeliveryZonesPanel } from "./DeliveryZonesPanel";
import { CategoriesPanel } from "./CategoriesPanel";

export function ConfigurationPage() {
  const { setStore, user, store } = useApp(),
    [configRev] = useState(0),
    [zonesRev, setZonesRev] = useState(0),
    [categoriesRev, setCategoriesRev] = useState(0),
    { data: configData, error } = useData("/admin/config", configRev),
    { data: zonesData, error: zonesError } = useData<any[]>(
      "/admin/delivery-zones",
      zonesRev,
    ),
    { data: categoriesData, error: categoriesError } = useData<any[]>(
      "/admin/categories",
      categoriesRev,
    ),
    [latestConfig, setLatestConfig] = useState<any>(null),
    [latestZones, setLatestZones] = useState<any[] | null>(null),
    [latestCategories, setLatestCategories] = useState<any[] | null>(null),
    [formKey, setFormKey] = useState(0),
    [dirty, setDirty] = useState(false),
    [modal, setModal] = useState<any>(null),
    [success, setSuccess] = useState("");

  useEffect(() => {
    if (configData) setLatestConfig(configData);
  }, [configData]);
  useEffect(() => {
    if (zonesData) setLatestZones(zonesData);
  }, [zonesData]);
  useEffect(() => {
    if (categoriesData) setLatestCategories(categoriesData);
  }, [categoriesData]);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (!latestConfig)
    return (
      <>
        <ErrorBox message={error} />
        <Loading />
      </>
    );

  const owner = can(user, "owner");

  return (
    <>
      <PageHeading
        title="Configuración"
        description="Tu marca, tus reglas. Un espacio que se adapta a tu comercio."
      />
      {success && (
        <p role="status" className="notice success">
          {success}
        </p>
      )}
      <div className="settings-grid">
        <StoreDetailsForm
          key={formKey}
          config={latestConfig}
          formKey={formKey}
          dirty={dirty}
          onDirtyChange={(next) => {
            setDirty(next);
            if (next) setSuccess("");
          }}
          onSaved={(updatedConfig, publicStore) => {
            setLatestConfig(updatedConfig);
            setStore(publicStore);
            setDirty(false);
            setFormKey((k) => k + 1);
            setSuccess("Los datos de tu comercio se guardaron correctamente.");
          }}
        />
        <div>
          {owner && <BranchesPanel />}
          <StoreMediaPanel
            config={latestConfig}
            owner={owner}
            onUpdated={(updatedConfig, publicStore) => {
              setLatestConfig(updatedConfig);
              setStore(publicStore);
            }}
          />
          <DeliveryZonesPanel
            zones={latestZones}
            zonesError={zonesError}
            owner={owner}
            onChanged={() => setZonesRev((r) => r + 1)}
            onOpenModal={setModal}
          />
          <CategoriesPanel
            categories={latestCategories}
            categoriesError={categoriesError}
            onOpenModal={setModal}
          />
        </div>
      </div>
      {modal && (
        <Modal
          title={
            modal === "zone"
              ? "Nueva zona de delivery"
              : modal === "category"
                ? "Nueva categoría"
                : modal.editZone
                  ? "Editar zona de delivery"
                  : modal.deleteZone
                    ? "Eliminar zona de delivery"
                    : modal.deleteCategory
                      ? "Eliminar categoría"
                      : "Editar categoría"
          }
          onClose={() => setModal(null)}
        >
          {modal.deleteZone ? (
            <Form
              submit="Eliminar zona"
              onCancel={() => setModal(null)}
              onDone={() => {
                setModal(null);
                setZonesRev((r) => r + 1);
              }}
              onSubmit={() =>
                command(
                  "/admin/delivery-zones/" + modal.deleteZone.id,
                  {},
                  "DELETE",
                )
              }
            >
              <p className="info-note">
                ¿Eliminar la zona <strong>{modal.deleteZone.name}</strong> (
                {money(modal.deleteZone.fee)})?
                {modal.deleteZone.order_count > 0
                  ? ` Tiene ${modal.deleteZone.order_count} pedido${modal.deleteZone.order_count === 1 ? "" : "s"} registrado${modal.deleteZone.order_count === 1 ? "" : "s"}: conservarán el nombre de zona y la tarifa en su historial, y dejará de mostrarse para nuevos pedidos.`
                  : " Si solo quieres pausarla temporalmente, usa «Desactivar» en su lugar."}
              </p>
            </Form>
          ) : modal.deleteCategory ? (
            <Form
              submit={
                modal.deleteCategory.product_count > 0
                  ? "Quitar de productos y eliminar"
                  : "Eliminar categoría"
              }
              onCancel={() => setModal(null)}
              onDone={() => {
                setModal(null);
                setCategoriesRev((r) => r + 1);
              }}
              onSubmit={() =>
                command(
                  "/admin/categories/" +
                    modal.deleteCategory.id +
                    (modal.deleteCategory.product_count > 0 ? "?detach=1" : ""),
                  {},
                  "DELETE",
                )
              }
            >
              <p className="info-note">
                {modal.deleteCategory.product_count > 0
                  ? `Esta categoría tiene ${modal.deleteCategory.product_count} producto${modal.deleteCategory.product_count === 1 ? "" : "s"} activo${modal.deleteCategory.product_count === 1 ? "" : "s"}. No se eliminará ningún producto: quedarán «Sin categoría».`
                  : `¿Eliminar la categoría «${modal.deleteCategory.name}» de forma permanente?`}
              </p>
            </Form>
          ) : (
            <Form
              onCancel={() => setModal(null)}
              onDone={() => {
                const wasZone = modal === "zone" || Boolean(modal.editZone);
                setModal(null);
                if (wasZone) setZonesRev((r) => r + 1);
                else setCategoriesRev((r) => r + 1);
              }}
              onSubmit={(f) =>
                modal === "zone"
                  ? command("/admin/delivery-zones", {
                      name: fstr(f, "name"),
                      fee: toCents(f.get("fee")),
                      ...(f.get("branch")
                        ? { branch_id: f.get("branch") }
                        : {}),
                    })
                  : modal === "category"
                    ? command("/admin/categories", { name: fstr(f, "name") })
                    : modal.editZone
                      ? command(
                          "/admin/delivery-zones/" + modal.editZone.id,
                          {
                            name: fstr(f, "name"),
                            fee: toCents(f.get("fee")),
                            ...(f.get("branch")
                              ? { branch_id: f.get("branch") }
                              : {}),
                          },
                          "PATCH",
                        )
                      : command(
                          "/admin/categories/" + modal.editCategory.id,
                          { name: fstr(f, "name") },
                          "PATCH",
                        )
              }
            >
              <Field label="Nombre">
                <input
                  name="name"
                  defaultValue={
                    modal.editZone?.name ?? modal.editCategory?.name ?? ""
                  }
                  required
                />
              </Field>
              {(modal === "zone" || modal.editZone) &&
                store?.branches?.length > 1 && (
                  <Field label="Sucursal responsable">
                    <select
                      name="branch"
                      defaultValue={modal.editZone?.branch_id ?? ""}
                    >
                      <option value="">Sucursal activa</option>
                      {store.branches.map((b: any) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              {(modal === "zone" || modal.editZone) && (
                <Field label="Tarifa fija">
                  <MoneyInput
                    name="fee"
                    defaultValue={
                      modal.editZone ? modal.editZone.fee / 100 : undefined
                    }
                  />
                </Field>
              )}
            </Form>
          )}
        </Modal>
      )}
    </>
  );
}
