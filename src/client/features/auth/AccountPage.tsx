import { useState } from "react";
import { ShieldCheck, KeyRound, Monitor, Copy, LogOut } from "lucide-react";
import { api, command } from "../../core/api";
import { date } from "../../core/format";
import { useApp } from "../../core/context";
import { useData } from "../../core/hooks";
import {
  Button,
  DataTable,
  ErrorBox,
  Field,
  Form,
  Modal,
  PageHeading,
} from "../../components";

const securityModalNotes: Record<string, string> = {
  password: "El cambio de contraseña cierra todas tus sesiones.",
  enroll:
    "Confirma tu contraseña para generar una clave secreta para tu aplicación de autenticación.",
  disable:
    "Al desactivar dos factores se invalidarán también tus códigos de recuperación actuales.",
  codes:
    "Se generarán nuevos códigos de recuperación de un solo uso y los anteriores dejarán de funcionar.",
};

export function AccountPage() {
  const { revision, refresh, setUser, user } = useApp(),
    { data: security } = useData("/account/security", revision),
    { data: sessions, error } = useData<any[]>("/account/sessions", revision),
    [enroll, setEnroll] = useState<any>(null),
    [codes, setCodes] = useState<string[] | null>(null),
    [modal, setModal] = useState(""),
    [actionError, setActionError] = useState("");
  return (
    <>
      <PageHeading
        title="Mi cuenta y seguridad"
        description="Contraseña, autenticación de dos factores y sesiones de tus dispositivos."
      />
      <ErrorBox message={error || actionError} />
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-heading">
            <h2>Credenciales de acceso</h2>
            <KeyRound size={20} />
          </div>
          <div className="panel-body">
            <p>{user.email}</p>
            <p className="muted">
              Usa una contraseña única de al menos 12 caracteres.
            </p>
            <Button variant="secondary" onClick={() => setModal("password")}>
              Cambiar contraseña
            </Button>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h2>Autenticación de dos factores</h2>
            <ShieldCheck size={20} />
          </div>
          <div className="panel-body">
            <p>
              {security?.mfa_enabled
                ? "Activa: se requiere un código adicional al iniciar sesión."
                : "Añade un código temporal desde tu aplicación de autenticación."}
            </p>
            <Button
              disabled={!security?.mfa_available}
              onClick={() =>
                setModal(security?.mfa_enabled ? "disable" : "enroll")
              }
            >
              {security?.mfa_enabled
                ? "Desactivar dos factores"
                : modal === "codes"
                  ? "Renovar códigos de recuperación"
                  : "Configurar dos factores"}
            </Button>
            {security?.mfa_enabled && (
              <Button variant="secondary" onClick={() => setModal("codes")}>
                Renovar códigos de recuperación
              </Button>
            )}
            {!security?.mfa_available && (
              <p className="notice">
                La clave de seguridad de esta instalación aún no está
                configurada.
              </p>
            )}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h2>Sesiones activas</h2>
          <Monitor size={20} />
        </div>
        <DataTable headers={["Dispositivo", "Inicio", "Vencimiento", ""]}>
          {sessions?.map((s) => (
            <tr key={s.id}>
              <td>
                <strong>
                  {s.current ? "Este dispositivo" : "Otro dispositivo"}
                </strong>
                <small className="agent-text">{s.agent}</small>
              </td>
              <td>{s.created_at ? date(s.created_at) : "Sesión anterior"}</td>
              <td>{date(s.expires_at)}</td>
              <td>
                <Button
                  variant="ghost compact"
                  onClick={async () => {
                    try {
                      await command("/account/sessions/" + s.id + "/revoke");
                      if (s.current) setUser(null);
                      else refresh();
                    } catch (e) {
                      setActionError((e as Error).message);
                    }
                  }}
                >
                  <LogOut size={15} />
                  Cerrar sesión
                </Button>
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
      {modal && (
        <Modal
          title={
            modal === "password"
              ? "Cambiar contraseña"
              : modal === "disable"
                ? "Desactivar dos factores"
                : modal === "codes"
                  ? "Renovar códigos de recuperación"
                  : "Configurar dos factores"
          }
          onClose={() => setModal("")}
        >
          <Form
            submit={
              modal === "enroll"
                ? "Generar clave de autenticación"
                : "Confirmar cambio"
            }
            onDone={() => {
              setModal("");
              refresh();
            }}
            onSubmit={async (f) => {
              if (modal === "password") {
                await command("/account/password", {
                  current_password: String(f.get("password")),
                  new_password: String(f.get("new_password")),
                  otp: String(f.get("otp") ?? ""),
                });
                setUser(null);
              } else if (modal === "enroll") {
                setEnroll(
                  await api("/account/mfa/enroll", {
                    method: "POST",
                    body: JSON.stringify({ password: f.get("password") }),
                  }),
                );
              } else if (modal === "codes") {
                const result = await api("/account/mfa/recovery-codes", {
                  method: "POST",
                  body: JSON.stringify({
                    password: f.get("password"),
                    otp: f.get("otp"),
                  }),
                });
                setCodes(result.recovery_codes);
              } else
                await command("/account/mfa/disable", {
                  password: f.get("password"),
                  otp: f.get("otp"),
                });
            }}
          >
            <Field label="Contraseña actual">
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            {modal === "password" && (
              <Field label="Nueva contraseña">
                <input
                  name="new_password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                />
              </Field>
            )}
            {security?.mfa_enabled && (
              <Field label="Código de autenticación o recuperación">
                <input name="otp" autoComplete="one-time-code" required />
              </Field>
            )}
            <p className="info-note">{securityModalNotes[modal] ?? ""}</p>
          </Form>
        </Modal>
      )}
      {enroll && (
        <Modal title="Vincula tu autenticador" onClose={() => setEnroll(null)}>
          <p className="notice">
            Añade una cuenta TOTP en tu aplicación de autenticación. Introduce
            esta clave manualmente y confirma con el código de seis dígitos.
          </p>
          <ErrorBox message={actionError} />
          <code className="secret-code">{enroll.secret}</code>
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(enroll.secret);
                setActionError("");
              } catch {
                setActionError(
                  "No se pudo copiar. Selecciona e introduce la clave manualmente.",
                );
              }
            }}
          >
            <Copy size={15} />
            Copiar clave
          </Button>
          <Form
            submit="Activar dos factores"
            onDone={() => {
              setEnroll(null);
              refresh();
            }}
            onSubmit={async (f) => {
              const result = await api("/account/mfa/confirm", {
                method: "POST",
                body: JSON.stringify({ code: f.get("code") }),
              });
              setCodes(result.recovery_codes);
            }}
          >
            <Field label="Código de seis dígitos">
              <input
                name="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
                required
              />
            </Field>
          </Form>
        </Modal>
      )}
      {codes && (
        <Modal
          title="Guarda tus códigos de recuperación"
          onClose={() => setCodes(null)}
        >
          <p className="notice">
            Cada código se puede usar una sola vez. Guárdalos fuera de este
            dispositivo; no podremos volver a mostrarlos.
          </p>
          <pre className="recovery-codes">{codes.join("\n")}</pre>
          <Button
            onClick={() => {
              const blob = new Blob([codes.join("\n")], { type: "text/plain" }),
                url = URL.createObjectURL(blob),
                anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = "microstore-recovery-codes.txt";
              anchor.click();
              URL.revokeObjectURL(url);
            }}
          >
            Descargar códigos
          </Button>
        </Modal>
      )}
    </>
  );
}
