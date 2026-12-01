import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Plus, ReceiptText, Wallet } from "lucide-react";
import { can, useApp } from "../../core/context";
import { command } from "../../core/api";
import { date, labels, money, toCents } from "../../core/format";
import { fstr, useData, usePagedData } from "../../core/hooks";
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
  Panel,
  Stat,
} from "../../components";

export function CashPage() {
  const { revision, refresh, user } = useApp(),
    {
      data: currentData,
      error: currentError,
      loading,
    } = useData<{ current: any }>("/admin/cash/current", revision),
    {
      data: sessions,
      error: sessionsError,
      hasMore: hasMoreSessions,
      loadingMore: loadingMoreSessions,
      loadMore: loadMoreSessions,
    } = usePagedData<any>("/admin/cash/sessions", revision),
    {
      data: movements,
      error: movementError,
      loading: movementLoading,
      hasMore: hasMoreMovements,
      loadingMore: loadingMoreMovements,
      loadMore: loadMoreMovements,
    } = usePagedData<any>("/admin/cash/movements", revision),
    [modal, setModal] = useState<any>(null),
    [counted, setCounted] = useState(""),
    error = currentError || sessionsError,
    current = currentData?.current ?? null,
    closing =
      sessions?.find((s) => s.id === modal?.id) ??
      (current && current.id === modal?.id ? current : undefined),
    showActions =
      can(user, "finance") &&
      !!sessions?.some((s) => !s.closed_at && s.user_id !== user.id);

  const expectedBalance = closing?.current_expected ?? modal?.current_expected ?? 0;
  let hasDifference = false;
  if (modal?.id && counted.trim() !== "") {
    try {
      hasDifference = toCents(counted) !== expectedBalance;
    } catch {
      hasDifference = true;
    }
  }

  function openCloseModal(session: any) {
    setCounted("");
    setModal(session);
  }

  return (
    <>
      <PageHeading
        title="Caja"
        description="Controla el efectivo, desde la apertura hasta el último boliviano."
        actions={
          current ? (
            <>
              <Button variant="secondary" onClick={() => setModal("movement")}>
                <Plus size={16} />
                Movimiento manual
              </Button>
              <Button onClick={() => openCloseModal(current)}>
                Cerrar caja
              </Button>
            </>
          ) : (
            <Button
              disabled={loading || !!error}
              onClick={() => setModal("open")}
            >
              <Plus size={16} />
              Abrir caja
            </Button>
          )
        }
      />
      <ErrorBox message={error || movementError} />
      <div className="stats-grid three">
        <Stat
          label="Estado de tu caja"
          value={
            loading
              ? "Consultando…"
              : error
                ? "Sin verificar"
                : current
                  ? "Abierta"
                  : "Cerrada"
          }
          description={current?.register_name ?? "Sin sesión abierta"}
          icon={Wallet}
        />
        <Stat
          label="Fondo de apertura"
          value={money(current?.opening ?? 0)}
          description={
            current ? date(current.opened_at) : "Abre una sesión para empezar"
          }
          icon={Plus}
        />
        <Stat
          label="Efectivo esperado"
          value={money(current?.current_expected ?? 0)}
          description="No incluye QR ni transferencias"
          icon={ReceiptText}
        />
      </div>
      <Panel
        title="Movimientos de efectivo"
        description="Registros permanentes. Los cobros bancarios no afectan este saldo."
      >
        {movements?.length ? (
          <>
            <DataTable
              mobileCards
              headers={["Fecha", "Tipo", "Motivo", "Responsable", "Importe"]}
            >
              {movements.map((m) => (
                <tr key={m.id}>
                  <td>{date(m.created_at)}</td>
                  <td data-label="Tipo">{labels[m.type] ?? m.type}</td>
                  <td data-label="Motivo">{m.reason}</td>
                  <td data-label="Responsable">{m.actor}</td>
                  <td
                    data-label="Importe"
                    className={"numeric " + (m.amount > 0 ? "positive" : "low")}
                  >
                    {m.amount < 0
                      ? "-" + money(Math.abs(m.amount))
                      : (m.amount > 0 ? "+" : "") + money(m.amount)}
                  </td>
                </tr>
              ))}
            </DataTable>
            <LoadMore
              hasMore={hasMoreMovements}
              loading={loadingMoreMovements}
              onLoadMore={loadMoreMovements}
            />
          </>
        ) : (
          !movementLoading &&
          !movementError && (
            <Empty
              title="Sin movimientos de efectivo"
              description="Aquí verás ventas, gastos, reembolsos e ingresos manuales."
            />
          )
        )}
      </Panel>
      <Panel title="Historial de sesiones">
        <DataTable
          mobileCards
          headers={[
            "Caja",
            "Cajero",
            "Apertura",
            "Estado",
            "Esperado",
            "Contado",
            "Diferencia",
            ...(showActions ? ["Acciones"] : []),
          ]}
        >
          {sessions?.map((s) => (
            <tr key={s.id}>
              <td>
                {s.register_name}
                {Object.entries(JSON.parse(s.tender_totals ?? "{}")).map(
                  ([method, amount]) => (
                    <small key={method}>
                      {labels[method]} · {money(Number(amount))}{" "}
                    </small>
                  ),
                )}
              </td>
              <td data-label="Cajero">{s.cashier}</td>
              <td data-label="Apertura">{date(s.opened_at)}</td>
              <td data-label="Estado">{s.closed_at ? "Cerrada" : "Abierta"}</td>
              <td data-label="Esperado">
                {money(s.expected ?? s.current_expected)}
              </td>
              <td data-label="Contado">
                {s.counted === null ? "—" : money(s.counted)}
              </td>
              <td data-label="Diferencia">
                {s.difference === null ? (
                  "—"
                ) : (
                  <span className={s.difference ? "low" : "positive"}>
                    {money(s.difference)}
                    {s.reason && (
                      <small style={{ display: "block" }}>{s.reason}</small>
                    )}
                  </span>
                )}
              </td>
              {showActions && (
                <td>
                  {!s.closed_at && s.user_id !== user.id && (
                    <Button
                      variant="secondary compact"
                      onClick={() => openCloseModal(s)}
                    >
                      Cerrar turno de {s.cashier}
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </DataTable>
        <LoadMore
          hasMore={hasMoreSessions}
          loading={loadingMoreSessions}
          onLoadMore={loadMoreSessions}
        />
      </Panel>
      {modal === "open" && (
        <Modal title="Abrir sesión de caja" onClose={() => setModal(null)}>
          <Form
            submit="Abrir caja"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/cash/sessions", {
                register_name: fstr(f, "register_name"),
                opening: toCents(f.get("opening")),
              })
            }
          >
            <Field label="Nombre de la caja">
              <input
                name="register_name"
                defaultValue="Caja principal"
                required
              />
            </Field>
            <Field label="Fondo inicial en efectivo">
              <MoneyInput name="opening" defaultValue="0" />
            </Field>
          </Form>
        </Modal>
      )}
      {modal === "movement" && (
        <Modal title="Movimiento manual" onClose={() => setModal(null)}>
          <Form
            submit="Registrar movimiento"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/cash/movements", {
                session_id: current.id,
                amount:
                  toCents(f.get("amount")) * (f.get("type") === "OUT" ? -1 : 1),
                reason: fstr(f, "reason"),
              })
            }
          >
            <ChoiceCards
              label="Tipo"
              name="type"
              defaultValue="IN"
              columns={2}
              options={[
                {
                  value: "IN",
                  label: "Ingreso de efectivo",
                  description: "Suma al saldo en caja",
                  icon: <ArrowDownLeft size={17} />,
                },
                {
                  value: "OUT",
                  label: "Retiro de efectivo",
                  description: "Resta del saldo en caja",
                  icon: <ArrowUpRight size={17} />,
                },
              ]}
            />
            <Field label="Importe">
              <MoneyInput name="amount" />
            </Field>
            <Field label="Motivo obligatorio">
              <textarea name="reason" minLength={3} required />
            </Field>
          </Form>
        </Modal>
      )}
      {modal?.id && (
        <Modal title="Arqueo y cierre de caja" onClose={() => setModal(null)}>
          <p className="notice">
            {modal.register_name} · {modal.cashier}. Efectivo esperado actual:{" "}
            <strong>{money(expectedBalance)}</strong>. Cuenta el efectivo físico
            antes de cerrar.
          </p>
          <div aria-label="Cobros del punto de venta por medio">
            {Object.entries(JSON.parse(closing?.tender_totals ?? "{}")).map(
              ([method, amount]) => (
                <p key={method}>
                  Cobros POS · {labels[method]} · {money(Number(amount))}
                </p>
              ),
            )}
          </div>
          <Form
            submit="Confirmar cierre"
            submitDisabled={!closing || !!closing.closed_at}
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={async (f) => {
              try {
                await command("/admin/cash/sessions/" + modal.id + "/close", {
                  counted: toCents(f.get("counted")),
                  reason: fstr(f, "reason"),
                  expected_balance: closing.current_expected,
                });
              } catch (e) {
                refresh();
                throw e;
              }
            }}
          >
            <Field label="Efectivo contado">
              <MoneyInput
                name="counted"
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
              />
            </Field>
            <Field
              label="Observaciones / motivo de diferencia"
              hint={
                hasDifference
                  ? "Obligatorio (mínimo 3 caracteres) porque el efectivo contado difiere del esperado."
                  : "Opcional cuando el efectivo contado coincide exactamente."
              }
            >
              <textarea
                name="reason"
                minLength={hasDifference ? 3 : undefined}
                required={hasDifference}
              />
            </Field>
            <p className="info-note">
              El cierre conserva cualquier diferencia y bloquea nuevos
              movimientos en esta sesión.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
