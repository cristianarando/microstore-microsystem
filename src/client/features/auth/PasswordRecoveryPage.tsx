import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../core/api";
import { Field, Form } from "../../components";

export function PasswordRecoveryPage() {
  const [done, setDone] = useState(false),
    token =
      new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
  return (
    <div className="tracking-page">
      <Link to="/admin" className="wordmark">
        microstore.
      </Link>
      <section className="panel recovery-panel">
        <h1>Recuperar acceso</h1>
        {done ? (
          <>
            <p className="notice success">
              Contraseña actualizada. Todas las sesiones anteriores fueron
              cerradas.
            </p>
            <Link className="button" to="/admin">
              Iniciar sesión
            </Link>
          </>
        ) : (
          <Form
            submit="Actualizar contraseña"
            onDone={() => {
              setDone(true);
              history.replaceState(null, "", "/recuperar");
            }}
            onSubmit={(f) =>
              api("/auth/recovery/confirm", {
                method: "POST",
                body: JSON.stringify({
                  token,
                  password: f.get("password"),
                  otp: f.get("otp") || undefined,
                }),
              })
            }
          >
            <Field label="Nueva contraseña">
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Código de dos factores (si está activo)">
              <input name="otp" autoComplete="one-time-code" />
            </Field>
            <p className="info-note">
              El enlace es de un uso y vence en 15 minutos. El propietario debe
              verificar tu identidad antes de entregártelo.
            </p>
          </Form>
        )}
      </section>
    </div>
  );
}
