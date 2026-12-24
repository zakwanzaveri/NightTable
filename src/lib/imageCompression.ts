"use client";

const maximumDataUrlLength = 150 * 1024;
const maximumBlobBytes = Math.floor(
  ((maximumDataUrlLength - "data:image/webp;base64,".length) * 3) / 4,
);
const minimumDimension = 256;

export async function compressFoodThumbnail(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new TypeError("Select an image file.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    let scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    while (true) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not initialize image compression.");
      context.drawImage(bitmap, 0, 0, width, height);

      for (let quality = 0.82; quality >= 0.46; quality -= 0.08) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/webp", quality),
        );
        if (blob && blob.size <= maximumBlobBytes) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result !== "string") {
                reject(new Error("Compressed image could not be encoded."));
                return;
              }
              resolve(reader.result);
            };
            reader.onerror = () => reject(new Error("Compressed image could not be read."));
            reader.readAsDataURL(blob);
          });
          if (dataUrl.length <= maximumDataUrlLength) return dataUrl;
        }
      }

      if (Math.min(width, height) <= minimumDimension) {
        throw new RangeError("Image could not be compressed below the 150 KB limit.");
      }
      scale *= 0.82;
    }
  } finally {
    bitmap.close();
  }
}
