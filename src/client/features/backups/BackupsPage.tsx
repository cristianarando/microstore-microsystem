import { useEffect, useState } from "react";
import { Download, RefreshCw, ShieldCheck } from "lucide-react";
import { useApp } from "../../core/context";
import { api } from "../../core/api";
import { date } from "../../core/format";
import { useData } from "../../core/hooks";
import { Button, DataTable, ErrorBox, PageHeading } from "../../components";

export function BackupsPage() {
  const { revision, refresh } = useApp(),
    { data, error } = useData("/admin/backups", revision),
    { data: integrity, error: integrityError } = useData(
      "/admin/integrity",
      revision,
    ),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState("");
  useEffect(() => {
    if (!data) return;
    const timer = setInterval(
      refresh,
      data.runs.some((r: any) => r.running) ? 3000 : 60000,
    );
    return () => clearInterval(timer);
  }, [data, refresh]);
  return (
    <>
      <PageHeading
        title="Respaldos e integridad"
        description="Copias cifradas de registros y archivos. Verifica y descarga una copia externa."
        actions={
          <Button
            disabled={
              !data?.available || busy || data?.runs.some((r: any) => r.running)
            }
            onClick={async () => {
              setBusy(true);
              setActionError("");
              try {
                await api("/admin/backups", { method: "POST", body: "{}" });
                refresh();
              } catch (e) {
                setActionError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <ShieldCheck size={17} />
            Crear respaldo
          </Button>
        }
      />
      <ErrorBox message={error || integrityError || actionError} />
      {data && !data.available && (
        <p className="notice">
          La clave de cifrado de respaldos aún no está configurada.
        </p>
      )}
      {data?.release && <p>Versión instalada · {data.release}</p>}
      {data?.available && (
        <section aria-label="Continuidad de la tienda" className="panel">
          <h2>Recuperación</h2>
          <p>
            Último respaldo local ·{" "}
            {data.last_local
              ? date(data.last_local.completed_at)
              : "Sin respaldo completado"}
          </p>
          <p>
            Última restauración en esta instalación ·{" "}
            {data.last_restore
              ? date(data.last_restore.created_at)
              : "Sin registro"}
          </p>
          {data.runs[0]?.status === "FAILED" && (
            <p className="notice" role="alert">
              Falló el último respaldo local. Revisa el historial y vuelve a
              intentarlo.
            </p>
          )}
          {(!data.last_local ||
            Date.now() - Date.parse(data.last_local.completed_at) >
              24 * 3600000) && (
            <p className="notice" role="alert">
              Falta un respaldo local de las últimas 24 horas.
            </p>
          )}
          {!data.external && (
            <p className="notice">
              No hay destino externo configurado. Descarga el respaldo y su
              manifiesto para guardarlos en otro medio.
            </p>
          )}
        </section>
      )}
      {data?.external && (
        <p
          role={data.external.last?.status === "FAILED" ? "alert" : "status"}
          className="notice"
        >
          {data.external.last?.status === "FAILED" &&
            "Falló la última copia externa tras reintentar. Revisa el destino y crea un nuevo respaldo. "}
          {!data.external.last_valid ||
          Date.now() - Date.parse(data.external.last_valid.recorded_at) >
            24 * 3600000
            ? "La copia externa está vencida o aún no se verificó."
            : "Hay una copia externa válida de las últimas 24 horas."}
          {data.external.last_valid &&
            " Última verificación: " +
              date(data.external.last_valid.recorded_at)}
        </p>
      )}
      {integrity && (
        <div className={"notice " + (integrity.ok ? "success" : "")}>
          <strong>
            {integrity?.ok
              ? "Conciliación correcta"
              : "Revisa la conciliación antes de operar"}
          </strong>
          <p>
            Claves foráneas: {integrity.foreign_key_errors} errores · Stock
            físico: {integrity.physical_errors} · Reservas:{" "}
            {integrity.reservation_errors} · Caja: {integrity.cash_errors}
          </p>
          {integrity.cost_errors > 0 && (
            <p role="alert">
              Revisa costos fraccionarios en inventario (
              {integrity.costs.inventory}), ventas ({integrity.costs.sales}) y
              traslados ({integrity.costs.transfers}). Conserva el respaldo
              antes de conciliar los importes desde Inventario en cada sucursal.
            </p>
          )}
        </div>
      )}
      <section className="panel">
        <div className="panel-heading">
          <h2>Historial de respaldos</h2>
          <Button variant="ghost compact" onClick={refresh}>
            <RefreshCw size={15} />
            Actualizar
          </Button>
        </div>
        <DataTable
          headers={["Fecha", "Estado", "Tamaño", "Verificación", "Descargar"]}
        >
          {data?.runs.map((r: any) => (
            <tr key={r.id}>
              <td>{date(r.created_at)}</td>
              <td>
                {r.status === "COMPLETED"
                  ? "Completado"
                  : r.running
                    ? "En curso"
                    : "Falló"}
                {r.external_status && (
                  <small>
                    Externa ·{" "}
                    {r.external_status === "COMPLETED"
                      ? "Verificada"
                      : r.external_status === "FAILED"
                        ? "Falló"
                        : r.running
                          ? "En curso"
                          : "Sin verificar"}
                  </small>
                )}
                {r.error_code && (
                  <small>La copia no se completó. Reintenta y verifica.</small>
                )}
              </td>
              <td>
                {r.byte_size ? Math.ceil(r.byte_size / 1024) + " KB" : "—"}
              </td>
              <td className="mono">{r.checksum?.slice(0, 16) ?? "—"}</td>
              <td>
                {r.status === "COMPLETED" && (
                  <div className="row-actions">
                    <a
                      className="button secondary compact"
                      href={"/api/v1/admin/backups/" + r.id + "/download"}
                      download
                    >
                      <Download size={14} />
                      Respaldo principal
                    </a>
                    <a
                      className="button ghost compact"
                      href={"/api/v1/admin/backups/" + r.id + "/manifest"}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Lista de archivos
                    </a>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
      <p className="notice">
        Usa la herramienta de respaldo para descargar una copia completa con
        todas las partes de la base de datos y los archivos adjuntos. La
        herramienta verifica cada archivo. Guarda las claves de recuperación por
        separado.
      </p>
      <section className="panel">
        <div className="panel-heading">
          <h2>Restauración segura</h2>
        </div>
        <div className="panel-body">
          <p>
            La restauración se realiza en una base nueva y aislada, mediante una
            autorización operativa independiente. Comprueba datos, archivos y
            acceso del propietario antes de reemplazar una instalación.
          </p>
          <p className="info-note">
            Al terminar la restauración, la tienda queda en mantenimiento hasta
            que el propietario revise y reactive la operación.
          </p>
        </div>
      </section>
    </>
  );
}
