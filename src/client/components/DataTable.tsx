import React from "react";
import { Button } from "./Button";

export function Panel({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function DataTable({
  headers,
  children,
  mobileCards = false,
}: {
  headers: string[];
  children: React.ReactNode;
  mobileCards?: boolean;
}) {
  return (
    <div className={"table-scroll" + (mobileCards ? " mobile-records" : "")}>
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th scope="col" key={h}>
                {h || <span className="sr-only">Acciones</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function LoadMore({
  hasMore,
  loading,
  onLoadMore,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}) {
  if (!hasMore) return null;
  return (
    <div
      className="form-footer"
      style={{ justifyContent: "center", padding: "14px" }}
    >
      <Button
        type="button"
        variant="secondary"
        busy={loading}
        onClick={onLoadMore}
      >
        Cargar más registros
      </Button>
    </div>
  );
}
