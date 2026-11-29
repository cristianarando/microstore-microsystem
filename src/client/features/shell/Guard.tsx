import type React from "react";
import { can, useApp } from "../../core/context";
import { ErrorBox } from "../../components";

export function Guard({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) {
  const { user } = useApp();
  return can(user, permission) ? (
    children
  ) : (
    <ErrorBox message="Tu rol no tiene acceso a esta sección." />
  );
}
