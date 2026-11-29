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
    if (!data?.runs.some((r: any) => r.running)) return;
    const timer = setInterval(refresh, 3000);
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
              !data?.available ||
              busy ||
              data?.runs.some((r: any) => r.running)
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
                      Base cifrada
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
        La base cifrada y la lista de archivos no reemplazan una copia externa
        completa de las imágenes. Usa la herramienta de respaldo para descargar
        ambos y verificar sus sumas. Conserva las claves de recuperación fuera
        de esta cuenta.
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
