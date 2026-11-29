import React, { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "./Button";
import { ErrorBox } from "./Feedback";

export type ChoiceOption = {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  swatch?: string;
};

/** Tactile visible radio-card selector for small fixed option sets. */
export function ChoiceCards({
  label,
  name,
  options,
  value,
  defaultValue,
  onChange,
  disabled = false,
  compact = false,
  columns,
  hint,
}: {
  label: string;
  name: string;
  options: ChoiceOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
  columns?: 1 | 2 | 3;
  hint?: string;
}) {
  const fallbackDefault = defaultValue ?? options[0]?.value;
  return (
    <fieldset
      className={
        "choice-field" +
        (compact ? " compact" : "") +
        (columns ? ` cols-${columns}` : "")
      }
      disabled={disabled}
    >
      <legend>{label}</legend>
      <div className="choice-grid">
        {options.map((opt) => {
          const controlled = value !== undefined;
          return (
            <label key={opt.value} className="choice-card">
              <input
                type="radio"
                name={name}
                value={opt.value}
                aria-label={opt.label}
                {...(controlled
                  ? {
                      checked: value === opt.value,
                      onChange: () => onChange?.(opt.value),
                    }
                  : {
                      defaultChecked: fallbackDefault === opt.value,
                      onChange: onChange
                        ? () => onChange(opt.value)
                        : undefined,
                    })}
              />
              <span className="choice-radio" aria-hidden="true" />
              {opt.swatch ? (
                <span
                  className="choice-swatch"
                  style={{ backgroundColor: opt.swatch }}
                  aria-hidden="true"
                />
              ) : opt.icon ? (
                <span className="choice-icon" aria-hidden="true">
                  {opt.icon}
                </span>
              ) : null}
              <span className="choice-copy">
                <strong>{opt.label}</strong>
                {opt.description && <small>{opt.description}</small>}
              </span>
            </label>
          );
        })}
      </div>
      {hint && <small className="choice-hint">{hint}</small>}
    </fieldset>
  );
}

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
