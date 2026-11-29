import { useState } from "react";
import { Banknote, Landmark, Plus, QrCode } from "lucide-react";
import { useApp } from "../../core/context";
import { command } from "../../core/api";
import { labels, money, toCents, today } from "../../core/format";
import { fstr, useAction, useDebouncedValue, usePagedData } from "../../core/hooks";
import {
  Button,
  ChoiceCards,
  DataTable,
  Empty,
  ErrorBox,
  Field,
  Form,
  LoadMore,
  Modal,
  MoneyInput,
  PageHeading,
  SearchBox,
} from "../../components";
import { ExpenseAttachments } from "./ExpenseAttachments";

export function ExpensesPage() {
  const { revision, refresh } = useApp(),
    [search, setSearch] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    { data, error, hasMore, loadingMore, loadMore } = usePagedData<any>(
      "/admin/expenses" + (debounced ? "?q=" + encodeURIComponent(debounced) : ""),
      revision,
    ),
    [modal, setModal] = useState(false),
    [attachmentId, setAttachmentId] = useState<string | null>(null),
    action = useAction();
  const items =
    data?.filter((e) =>
      (e.description + " " + e.category).toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  return (
    <>
      <PageHeading
        title="Gastos"
        description="Registra los gastos operativos de tu comercio, sin duplicar compras de mercadería."
        actions={
          <Button onClick={() => setModal(true)}>
            <Plus size={16} />
            Nuevo gasto
          </Button>
        }
      />
      <ErrorBox message={error || action.error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar gasto o categoría…"
          />
        </div>
        {items.length ? (
          <>
            <DataTable
              headers={[
                "Fecha",
                "Descripción",
                "Categoría",
                "Método",
                "Estado",
                "Importe",
              ]}
            >
              {items.map((e) => (
                <tr key={e.id}>
                  <td>{e.incurred_on}</td>
                  <td>
                    {e.description}
                    <Button
                      variant="ghost compact"
                      onClick={() => setAttachmentId(e.id)}
                    >
                      Comprobantes
                    </Button>
                  </td>
                  <td>{e.category}</td>
                  <td>{labels[e.method]}</td>
                  <td>
                    {e.paid ? (
                      "Pagado"
                    ) : (
                      <Button
                        variant="ghost compact"
                        busy={action.busy}
                        onClick={() => {
                          if (
                            confirm(
                              "¿Confirmas que pagaste este gasto? Si es efectivo, se registrará la salida de caja.",
                            )
                          )
                            action.run(() =>
                              command("/admin/expenses/" + e.id + "/settle"),
                            );
                        }}
                      >
                        Registrar pago
                      </Button>
                    )}
                  </td>
                  <td className="numeric">{money(e.amount)}</td>
                </tr>
              ))}
            </DataTable>
            <LoadMore hasMore={hasMore} loading={loadingMore} onLoadMore={loadMore} />
          </>
        ) : (
          <Empty
            title="Cada gasto, en su lugar"
            description="Añade alquiler, servicios y otros gastos operativos."
          />
        )}
      </div>
      {modal && (
        <Modal title="Registrar gasto" onClose={() => setModal(false)}>
          <Form
            onCancel={() => setModal(false)}
            onDone={() => {
              setModal(false);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/expenses", {
                description: fstr(f, "description"),
                category: fstr(f, "category"),
                amount: toCents(f.get("amount")),
                method: fstr(f, "method"),
                paid: f.get("paid") === "on",
                incurred_on: fstr(f, "incurred_on"),
              })
            }
          >
            <Field label="Descripción">
              <input name="description" required />
            </Field>
            <ChoiceCards
              label="Categoría"
              name="category"
              defaultValue="Servicios"
              compact
              options={["Servicios", "Alquiler", "Personal", "Transporte", "Otros"].map(
                (category) => ({ value: category, label: category }),
              )}
            />
            <div className="form-grid">
              <Field label="Importe">
                <MoneyInput name="amount" />
              </Field>
              <Field label="Fecha">
                <input
                  type="date"
                  name="incurred_on"
                  defaultValue={today()}
                  required
                />
              </Field>
            </div>
            <ChoiceCards
              label="Medio de pago"
              name="method"
              defaultValue="CASH"
              options={[
                { value: "CASH", label: "Efectivo", icon: <Banknote size={17} /> },
                {
                  value: "BANK_TRANSFER",
                  label: "Transferencia",
                  icon: <Landmark size={17} />,
                },
                {
                  value: "BANK_QR",
                  label: "QR bancario",
                  icon: <QrCode size={17} />,
                },
              ]}
            />
            <label className="checkbox">
              <input type="checkbox" name="paid" defaultChecked />
              Ya se pagó este gasto
            </label>
            <p className="info-note">
              Un gasto pagado en efectivo requiere tu caja abierta.
            </p>
          </Form>
        </Modal>
      )}
      {attachmentId && (
        <ExpenseAttachments
          id={attachmentId}
          onClose={() => setAttachmentId(null)}
        />
      )}
    </>
  );
}
