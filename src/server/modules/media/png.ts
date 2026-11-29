import { decode, encode } from "fast-png";
import { Problem } from "../../core/contracts";

export function validatePng(buffer: ArrayBuffer) {
  const b = new Uint8Array(buffer),
    v = new DataView(buffer);
  if (
    b.length < 45 ||
    b.length > 2_000_000 ||
    ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => b[i] === n)
  )
    throw new Problem(
      422,
      "IMAGE_INVALID",
      "Sube una imagen PNG procesada de hasta 2 MB.",
    );
  let offset = 8,
    hasHeader = false,
    hasData = false,
    hasEnd = false;
  while (offset + 12 <= b.length) {
    const size = v.getUint32(offset),
      type = String.fromCharCode(...b.slice(offset + 4, offset + 8));
    if (
      size > 2_000_000 ||
      offset + size + 12 > b.length ||
      !["IHDR", "PLTE", "IDAT", "IEND", "tRNS"].includes(type)
    )
      throw new Problem(
        422,
        "IMAGE_METADATA",
        "La imagen contiene metadatos o formato no permitido.",
      );
    if (type === "IHDR") {
      if (hasHeader || offset !== 8 || size !== 13)
        throw new Problem(
          422,
          "IMAGE_INVALID",
          "Cabecera de imagen no válida.",
        );
      const width = v.getUint32(offset + 8),
        height = v.getUint32(offset + 12);
      if (!width || !height || width > 1600 || height > 1600)
        throw new Problem(
          422,
          "IMAGE_DIMENSIONS",
          "La imagen debe medir hasta 1600 × 1600 píxeles.",
        );
      hasHeader = true;
    }
    if (type === "IDAT") hasData = true;
    if (type === "IEND") {
      hasEnd = true;
      offset += size + 12;
      break;
    }
    offset += size + 12;
  }
  if (!hasHeader || !hasData || !hasEnd || offset !== b.length)
    throw new Problem(422, "IMAGE_INVALID", "La imagen no está completa.");
}

export async function sanitizePng(buffer: ArrayBuffer) {
  validatePng(buffer);
  const bytes = new Uint8Array(buffer),
    view = new DataView(buffer);
  const width = view.getUint32(16),
    height = view.getUint32(20),
    depth = bytes[24],
    color = bytes[25];
  if (depth !== 8 || ![2, 6].includes(color) || bytes[28] !== 0)
    throw new Problem(
      422,
      "IMAGE_FORMAT",
      "Convierte la imagen a PNG RGB/RGBA de 8 bits sin entrelazado.",
    );
  const dataChunks: Uint8Array[] = [];
  let size = 0;
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const length = view.getUint32(offset),
      type = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
    if (type === "IDAT") {
      const chunk = bytes.slice(offset + 8, offset + 8 + length);
      dataChunks.push(chunk);
      size += chunk.length;
    }
    offset += length + 12;
  }
  const compressed = new Uint8Array(size);
  let position = 0;
  for (const chunk of dataChunks) {
    compressed.set(chunk, position);
    position += chunk.length;
  }
  const maximum = (width * (color === 6 ? 4 : 3) + 1) * height;
  const reader = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let inflated = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      inflated += part.value.byteLength;
      if (inflated > maximum) {
        await reader.cancel();
        throw new Error("Image exceeds declared dimensions");
      }
    }
    if (inflated !== maximum) throw new Error("Truncated image");
    const decoded = decode(bytes, { checkCrc: true });
    return encode({
      width: decoded.width,
      height: decoded.height,
      depth: decoded.depth,
      channels: decoded.channels,
      data: decoded.data,
    });
  } catch {
    throw new Problem(
      422,
      "IMAGE_INVALID",
      "La imagen está dañada o supera sus dimensiones declaradas.",
    );
  }
}
