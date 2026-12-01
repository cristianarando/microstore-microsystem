import { command } from "../../core/api";
import { useAction } from "../../core/hooks";
import { ErrorBox } from "../../components";

type VariantAvailability = {
  id: string;
  offered: number;
  available_today: number;
};

export function BranchAvailability({
  variant,
}: {
  variant: VariantAvailability;
}) {
  const action = useAction();
  function update(offered: boolean, availableToday: boolean) {
    return action.run(() =>
      command(
        "/admin/inventory/" + variant.id + "/availability",
        { offered, available_today: availableToday },
        "PATCH",
      ),
    );
  }
  return (
    <>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={!!variant.offered}
          disabled={action.busy}
          onChange={(e) => update(e.target.checked, !!variant.available_today)}
        />
        Ofrecer en esta sucursal
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={!variant.available_today}
          disabled={action.busy}
          onChange={(e) => update(!!variant.offered, !e.target.checked)}
        />
        Agotado hasta que lo habilites
      </label>
      <ErrorBox message={action.error} />
    </>
  );
}
