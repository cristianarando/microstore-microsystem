export async function uploadImage(path: string, file: File) {
  const image = await createImageBitmap(file);
  const ratio = Math.min(1, 1600 / Math.max(image.width, image.height)),
    canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("No se pudo procesar la imagen.")),
      "image/png",
    ),
  );
  const response = await fetch("/api/v1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "image/png",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: blob,
  });
  const result: any = await response.json();
  if (!response.ok) throw new Error(result.detail);
}
