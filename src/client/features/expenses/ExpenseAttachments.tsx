import { useState } from "react";
import { Paperclip } from "lucide-react";
import { useApp } from "../../core/context";
import { date } from "../../core/format";
import { useData } from "../../core/hooks";
import { uploadImage } from "../../core/images";
import { ErrorBox, Field, Modal } from "../../components";

export function ExpenseAttachments({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { revision, refresh } = useApp(),
    { data, error } = useData<any[]>(
      "/admin/expenses/" + id + "/attachments",
      revision,
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <Modal title="Comprobantes del gasto" onClose={onClose}>
      <p className="info-note">
        Imágenes privadas, visibles solo para propietario y administración.
      </p>
      <Field label="Subir imagen de comprobante">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            setMessage("");
            try {
              await uploadImage("/admin/expenses/" + id + "/attachments", file);
              refresh();
            } catch (err) {
              setMessage((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </Field>
      <ErrorBox message={error || message} />
      {data?.map((a) => (
        <p key={a.id}>
          <a
            className="subtle-link"
            href={"/api/v1/admin/attachments/" + a.id}
            target="_blank"
            rel="noreferrer"
          >
            <Paperclip size={15} />
            Ver comprobante · {date(a.created_at)}
          </a>
        </p>
      ))}
    </Modal>
  );
}
