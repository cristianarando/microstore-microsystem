import { useState } from "react";
import { useApp } from "../../core/context";
import { date } from "../../core/format";
import { useDebouncedValue, usePagedData } from "../../core/hooks";
import { auditLabel } from "../../../shared/audit-labels";
import { foldSearch } from "../../../shared/product-search";
import {
  DataTable,
  ErrorBox,
  LoadMore,
  PageHeading,
  SearchBox,
} from "../../components";

export function AuditPage() {
  const { revision } = useApp(),
    [search, setSearch] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    { data, error, hasMore, loadingMore, loadMore } = usePagedData<any>(
      "/admin/audit" + (debounced ? "?q=" + encodeURIComponent(debounced) : ""),
      revision,
    );
  const query = foldSearch(search.trim());
  const items =
    data?.filter((a) =>
      !query ||
      foldSearch(
        a.action +
          " " +
          auditLabel(a.action) +
          " " +
          (a.actor ?? "Cliente online") +
          " " +
          a.entity_id,
      ).includes(query),
    ) ?? [];
  return (
    <>
      <PageHeading
        title="Auditoría"
        description="Historial inmutable de operaciones. Cada acción tiene un responsable."
      />
      <ErrorBox message={error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar operación, responsable o referencia…"
          />
        </div>
        <DataTable
          headers={["Fecha", "Persona", "Operación", "Referencia", "Solicitud"]}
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
      </div>
    </>
  );
}
