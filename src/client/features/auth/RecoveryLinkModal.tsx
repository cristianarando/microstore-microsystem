import { useState } from "react";
import { Link2 } from "lucide-react";
import { api } from "../../core/api";
import {
  Button,
  ErrorBox,
  Field,
  Form,
  IconActionButton,
  Modal,
} from "../../components";

export function RecoveryLinkModal({
  userId,
  compactIcon = false,
}: {
  userId: string;
  compactIcon?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [url, setUrl] = useState(""),
    [copyError, setCopyError] = useState(""),
    [copied, setCopied] = useState(false);
  return (
    <>
      {compactIcon ? (
        <IconActionButton
          label="Enlace de recuperación"
          icon={<Link2 size={15} />}
          onClick={() => setOpen(true)}
        />
      ) : (
        <Button variant="ghost compact" onClick={() => setOpen(true)}>
          Enlace de recuperación
        </Button>
      )}
      {open && (
        <Modal
          title="Recuperación asistida por el propietario"
          onClose={() => setOpen(false)}
        >
          {url ? (
            <>
              <p className="notice">
                Verifica la identidad del empleado por un canal independiente
                antes de entregarle este enlace. Vence en 15 minutos y es de un
                solo uso.
              </p>
              <ErrorBox message={copyError} />
              <textarea
                className="recovery-url"
                value={url}
                readOnly
                aria-label="Enlace de recuperación"
              />
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setCopied(true);
                    setCopyError("");
                  } catch {
                    setCopyError(
                      "No se pudo copiar. Selecciona el enlace y cópialo manualmente.",
                    );
                  }
                }}
              >
                {copied ? "Enlace copiado" : "Copiar enlace"}
              </Button>
            </>
          ) : (
            <Form
              submit="Crear enlace de un solo uso"
              onCancel={() => setOpen(false)}
              onSubmit={async (f) => {
                const result = await api("/account/recovery-links/" + userId, {
                  method: "POST",
                  body: JSON.stringify({
                    reason: f.get("reason"),
                    password: f.get("password"),
                    otp: f.get("otp") || undefined,
                  }),
                });
                setUrl(result.url);
              }}
            >
              <Field label="Tu contraseña de propietario">
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </Field>
              <Field label="Tu código de dos factores (si está activo)">
                <input name="otp" autoComplete="one-time-code" />
              </Field>
              <Field label="Cómo verificaste la identidad">
                <ErrorBox message={copyError} />
                <textarea name="reason" minLength={3} required />
              </Field>
            </Form>
          )}
        </Modal>
      )}
    </>
  );
}
