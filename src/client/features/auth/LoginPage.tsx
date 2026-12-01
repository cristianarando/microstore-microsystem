import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Package, ShieldCheck, Wallet } from "lucide-react";
import { api } from "../../core/api";
import { useApp } from "../../core/context";
import { Field, Form } from "../../components";

export function staffHome(role: string, posEnabled = true) {
  return role === "SELLER"
    ? posEnabled
      ? "/pos"
      : "/admin/pedidos"
    : role === "INVENTORY"
      ? "/admin/inventario"
      : "/admin";
}

export function LoginPage() {
  const { setUser, store } = useApp(),
    [setup, setSetup] = useState(false),
    [demo, setDemo] = useState(false),
    [recovery, setRecovery] = useState(""),
    navigate = useNavigate();
  useEffect(() => {
    api("/auth/status")
      .then((r) => {
        setSetup(!r.configured);
        setDemo(r.demo);
      })
      .catch(() =>
        setRecovery(
          navigator.onLine
            ? "No se pudo comprobar el acceso. Actualiza la página para reintentar."
            : "Se requiere conexión para iniciar sesión.",
        ),
      );
  }, []);
  return (
    <div className="login">
      <div className="login-story">
        <Link to="/" className="wordmark">
          <span className="brand-symbol">m</span>microstore
          <span className="brand-dot">.</span>
        </Link>
        <div>
          <div className="eyebrow">HECHO PARA TU COMERCIO</div>
          <h1>
            Tu negocio,
            <br />
            con más claridad.
          </h1>
          <p>
            Ventas, inventario y pedidos.
            <br />
            Todo conectado, todo bajo control.
          </p>
          <div className="login-illustration">
            <div className="sample-card">
              <Package />
              <span>Inventario al día</span>
              <ShieldCheck />
            </div>
            <div className="sample-card">
              <Wallet />
              <span>Cada boliviano cuenta</span>
              <ShieldCheck />
            </div>
          </div>
        </div>
        <small>Microstore by Blueshift · Bolivia</small>
      </div>
      <div className="login-form">
        <div className="login-box">
          <div className="eyebrow">TU ESPACIO DE TRABAJO</div>
          <h2>
            {setup ? "Configura tu comercio" : "Qué bueno verte de nuevo"}
          </h2>
          <p>
            {setup
              ? "Crea la cuenta del propietario para comenzar."
              : "Ingresa a tu tienda y continúa donde lo dejaste."}
          </p>
          {demo && (
            <p className="notice">Demostración local · datos de ejemplo.</p>
          )}
          <Form
            key={String(setup)}
            submit={setup ? "Crear comercio" : "Iniciar sesión"}
            onSubmit={async (f) => {
              if (setup) {
                await api("/auth/setup", {
                  method: "POST",
                  body: JSON.stringify(Object.fromEntries(f)),
                });
                setSetup(false);
              } else {
                const user = await api("/auth/login", {
                  method: "POST",
                  body: JSON.stringify(Object.fromEntries(f)),
                });
                setUser(user);
                navigate(staffHome(user.role, store?.pos_enabled !== 0), {
                  replace: true,
                });
              }
            }}
          >
            {setup && (
              <>
                <Field label="Código de instalación">
                  <input
                    name="token"
                    type="password"
                    required
                    autoComplete="off"
                    defaultValue={
                      new URLSearchParams(window.location.hash.slice(1)).get(
                        "setup",
                      ) ?? ""
                    }
                  />
                </Field>
                <Field label="Nombre del comercio">
                  <input name="store_name" required />
                </Field>
                <Field label="Tu nombre">
                  <input name="name" required />
                </Field>
              </>
            )}
            <Field label="Correo electrónico">
              <input
                name="email"
                type="email"
                required
                autoComplete="username"
                placeholder="tu@comercio.com"
              />
            </Field>
            <Field
              label="Contraseña"
              hint={setup ? "Mínimo 12 caracteres." : undefined}
            >
              <input
                name="password"
                type="password"
                required
                minLength={setup ? 12 : 1}
                autoComplete={setup ? "new-password" : "current-password"}
              />
            </Field>
            {!setup && (
              <Field label="Código de dos factores (si está activo)">
                <input
                  name="otp"
                  autoComplete="one-time-code"
                  placeholder="Código temporal o de recuperación"
                />
              </Field>
            )}
          </Form>
          {!setup && (
            <button
              className="text-button recovery"
              onClick={async () =>
                setRecovery(
                  (
                    await api("/auth/recovery/request", {
                      method: "POST",
                      body: "{}",
                    })
                  ).message,
                )
              }
            >
              ¿Olvidaste tu contraseña?
            </button>
          )}
          {recovery && <p className="notice">{recovery}</p>}
          <Link to="/" className="back-link">
            ← Volver a la tienda
          </Link>
        </div>
      </div>
    </div>
  );
}
