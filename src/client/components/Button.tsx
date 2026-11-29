import React from "react";
import { LoaderCircle } from "lucide-react";

export function Button({
  children,
  variant = "",
  busy = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: string;
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      className={"button " + variant + " " + (props.className ?? "")}
      disabled={props.disabled || busy}
    >
      {busy ? <LoaderCircle size={16} className="spin" /> : null}
      {children}
    </button>
  );
}

/** Compact table/panel icon-only action button with accessible label and tooltip. */
export function IconActionButton({
  label,
  icon,
  tone = "default",
  busy = false,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  icon: React.ReactNode;
  tone?: "default" | "danger";
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      title={label}
      disabled={props.disabled || busy}
      className={
        "icon-action" +
        (tone === "danger" ? " danger" : "") +
        (props.className ? " " + props.className : "")
      }
    >
      {busy ? <LoaderCircle size={15} className="spin" /> : icon}
    </button>
  );
}
