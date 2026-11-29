import { useId, useState } from "react";
import { MAX_LINE_QUANTITY } from "../../../shared/cart-limits";
import type { CartItem } from "./CartLines";

export function BagQuantity({
  item,
  form,
  change,
}: {
  item: CartItem;
  form: string;
  change: (quantity: number) => void;
}) {
  const [draft, setDraft] = useState<{ value: string; saved: number }>();
  const errorId = useId();
  const max = Math.min(item.available, MAX_LINE_QUANTITY);
  const value =
    draft?.saved === item.quantity ? draft.value : String(item.quantity);
  const invalid =
    !Number.isInteger(Number(value)) ||
    Number(value) < 1 ||
    Number(value) > max;
  return (
    <>
      <input
        type="number"
        inputMode="numeric"
        form={form}
        required
        min={1}
        max={max}
        step={1}
        value={value}
        disabled={!max}
        aria-label={"Cantidad de " + item.name + " · " + item.attributes}
        aria-invalid={invalid}
        aria-describedby={invalid && max > 0 ? errorId : undefined}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
          if (e.key === "Escape") setDraft(undefined);
        }}
        onChange={(e) => {
          const raw = e.target.value;
          const quantity = Number(raw);
          if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
            setDraft({ value: raw, saved: item.quantity });
            return;
          }
          setDraft(undefined);
          change(quantity);
        }}
        onBlur={() => {
          if (!draft) return;
          const raw = draft.value.trim();
          const num = Number(raw);
          setDraft(undefined);
          if (!raw || !Number.isFinite(num) || num < 1 || max <= 0) return;
          if (num > max) change(max);
          else if (!Number.isInteger(num))
            change(Math.min(max, Math.max(1, Math.round(num))));
        }}
      />
      {invalid && max > 0 && (
        <small className="bag-quantity-error" id={errorId}>
          Ingresa de 1 a {max}.
        </small>
      )}
    </>
  );
}
