import React, { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "./Button";
import { ErrorBox } from "./Feedback";

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  const labelId = React.useId(),
    hintId = React.useId();
  const control = React.isValidElement(children)
    ? React.cloneElement(
        children as React.ReactElement<React.HTMLAttributes<HTMLElement>>,
        {
          "aria-labelledby": labelId,
          ...(hint ? { "aria-describedby": hintId } : {}),
        },
      )
    : children;
  return (
    <label className="field">
      <span id={labelId}>{label}</span>
      {control}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Buscar…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search">
      <Search size={18} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <kbd>/</kbd>
    </div>
  );
}

export function MoneyInput({
  name,
  defaultValue,
  required = true,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="money-input">
      <span>Bs</span>
      <input
        name={name}
        inputMode="decimal"
        type="number"
        step="0.01"
        min="0"
        defaultValue={defaultValue}
        required={required}
        {...props}
      />
    </div>
  );
}

export function Form({
  id,
  onSubmit,
  children,
  submit = "Guardar",
  onDone,
  submitDisabled = false,
  onCancel,
  cancelLabel = "Cancelar",
}: {
  id?: string;
  onSubmit: (form: FormData) => Promise<any>;
  children: React.ReactNode;
  submit?: string;
  onDone?: () => void;
  submitDisabled?: boolean;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      id={id}
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          await onSubmit(new FormData(e.currentTarget));
          onDone?.();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      <ErrorBox message={error} />
      <div className="form-footer">
        {onCancel && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
        )}
        <Button busy={busy} type="submit" disabled={submitDisabled}>
          {submit}
        </Button>
      </div>
    </form>
  );
}
