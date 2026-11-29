import { ExternalLink } from "lucide-react";
import { mapLocation } from "../../../shared/branch-map";

export function BranchMap({
  address,
  link,
  embed,
}: {
  address?: string;
  link?: string;
  embed?: string;
}) {
  const query = address?.trim() ? encodeURIComponent(address.trim()) : "";
  const configured = mapLocation(embed ?? "", true);
  const href =
    mapLocation(link ?? "", false) ||
    (query ? "https://www.google.com/maps/search/?api=1&query=" + query : "");
  const src =
    configured ||
    (query ? "https://www.google.com/maps?q=" + query + "&output=embed" : "");
  if (!href && !src) return null;
  return (
    <div className="branch-map">
      {src && (
        <iframe
          src={src}
          title={
            configured
              ? "Mapa de la sucursal"
              : "Mapa de la dirección publicada"
          }
          loading="lazy"
          allowFullScreen
          referrerPolicy="no-referrer"
        />
      )}
      {href && (
        <a href={href} target="_blank" rel="noreferrer">
          Abrir en Google Maps <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}
