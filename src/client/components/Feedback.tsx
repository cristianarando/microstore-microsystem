import React from "react";
import { AlertCircle, LoaderCircle, Package } from "lucide-react";
import { labels } from "../core/format";

export function Badge({ status }: { status: string }) {
  return (
    <span className={"badge " + status.toLowerCase()}>
      <i />
      {labels[status] ?? status}
    </span>
  );
}

export function Empty({
  title = "Todavía no hay registros",
  description = "Los nuevos registros aparecerán aquí.",
  action,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Package size={28} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error">
      <AlertCircle size={18} />
      {message}
    </div>
  ) : null;
}

export function Loading() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" /> Cargando información…
    </div>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-actions">{actions}</div>
    </div>
  );
}

export function Stat({
  label,
  value,
  description,
  icon: Icon,
}: {
  label: string;
  value: string;
  description: string;
  icon: React.ElementType;
}) {
  return (
    <div className="stat">
      <div className="stat-label">
        {label}
        <Icon size={18} />
      </div>
      <strong>{value}</strong>
      <small>{description}</small>
    </div>
  );
}
