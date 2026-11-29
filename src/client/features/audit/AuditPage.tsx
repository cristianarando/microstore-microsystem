import { useState } from "react";
import { can, useApp } from "../../core/context";
import { date } from "../../core/format";
import { useData, useDebouncedValue, usePagedData } from "../../core/hooks";
import { auditLabel } from "../../../shared/audit-labels";
import { foldSearch } from "../../../shared/product-search";
import {
  Button,
  DataTable,
  Empty,
  ErrorBox,
  LoadMore,
  PageHeading,
  SearchBox,
} from "../../components";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function AuditPage() {
  const { revision, user } = useApp(),
    [search, setSearch] = useState(""),
    [actorId, setActorId] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    { data: team } = useData<any[]>(
      can(user, "owner") ? "/admin/team" : null,
      revision,
    );

  const invalidStart = Boolean(start && !isoDate.test(start));
  const invalidEnd = Boolean(end && !isoDate.test(end));
  const validDates =
    !invalidStart && !invalidEnd && !(start && end && start > end);
  const dateError =
    invalidStart || invalidEnd
      ? "Selecciona fechas válidas."
      : start && end && start > end
        ? "Selecciona un rango de fechas válido (Desde debe ser anterior o igual a Hasta)."
        : "";

  const params = new URLSearchParams();
  if (debounced) params.set("q", debounced);
  if (actorId) params.set("actor_id", actorId);
  if (start) params.set("start", start);
  if (end) params.set("end", end);
  const qs = params.toString();

  const { data, error, hasMore, loadingMore, loadMore } = usePagedData<any>(
    validDates ? "/admin/audit" + (qs ? "?" + qs : "") : null,
    revision,
  );
  const query = foldSearch(search.trim());
  const items =
    data?.filter((a) => {
      if (actorId === "public" && a.actor_id) return false;
      if (actorId && actorId !== "public" && a.actor_id !== actorId)
        return false;
      return (
        !query ||
        foldSearch(
          a.action +
            " " +
            auditLabel(a.action) +
            " " +
            (a.actor ?? "Cliente online") +
            " " +
            a.entity_id,
        ).includes(query)
      );
    }) ?? [];
  const hasFilters = Boolean(search || actorId || start || end);

  return (
    <>
      <PageHeading
        title="Auditoría"
        description="Historial inmutable de operaciones. Cada acción tiene un responsable."
      />
      <ErrorBox message={dateError || error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar operación, responsable o referencia…"
          />
          <select
            aria-label="Filtrar por persona"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
          >
            <option value="">Todas las personas</option>
            <option value="public">Cliente online</option>
            {team?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.active ? "" : " (desactivado)"}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Desde"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
          <input
            type="date"
            aria-label="Hasta"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
          {hasFilters && (
            <Button
              variant="ghost compact"
              onClick={() => {
                setSearch("");
                setActorId("");
                setStart("");
                setEnd("");
              }}
            >
              Limpiar filtros
            </Button>
          )}
        </div>
        {items.length ? (
          <>
            <DataTable
              headers={[
                "Fecha",
                "Persona",
                "Operación",
                "Referencia",
                "Solicitud",
              ]}
            >
              {items.map((a) => (
                <tr key={a.id}>
                  <td>{date(a.created_at)}</td>
                  <td>{a.actor ?? "Cliente online"}</td>
                  <td>{auditLabel(a.action)}</td>
                  <td className="mono">{a.entity_id.slice(0, 12)}…</td>
                  <td className="mono">{a.request_id.slice(0, 8)}</td>
                </tr>
              ))}
            </DataTable>
            <LoadMore
              hasMore={hasMore}
              loading={loadingMore}
              onLoadMore={loadMore}
            />
          </>
        ) : (
          <Empty
            title="Sin coincidencias en auditoría"
            description="Prueba ajustando el rango de fechas, la persona o el texto de búsqueda."
          />
        )}
      </div>
    </>
  );
}
