import { encode } from "fast-png";
import { writeFile } from "node:fs/promises";
const polygon = [
  [0.24, 0.68],
  [0.24, 0.34],
  [0.35, 0.34],
  [0.5, 0.52],
  [0.65, 0.34],
  [0.76, 0.34],
  [0.76, 0.68],
  [0.65, 0.68],
  [0.65, 0.51],
  [0.5, 0.69],
  [0.35, 0.51],
  [0.35, 0.68],
];
function inside(x, y) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i],
      [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      result = !result;
  }
  return result;
}
for (const size of [192, 512]) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4,
        color = inside((x + 0.5) / size, (y + 0.5) / size)
          ? [255, 255, 255]
          : [23, 23, 23];
      data.set([...color, 255], i);
    }
  await writeFile(
    `public/icon-${size}.png`,
    encode({ width: size, height: size, data, channels: 4, depth: 8 }),
  );
}
