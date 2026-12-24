"use client";

const maximumDataUrlLength = 150 * 1024;
const maximumBlobBytes = Math.floor(
  ((maximumDataUrlLength - "data:image/jpeg;base64,".length) * 3) / 4,
);

export async function compressDonorPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new TypeError("Select an image file.");
  const bitmap = await createImageBitmap(file);
  try {
    let scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    while (true) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not initialize image compression.");
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.7),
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
      if (Math.min(width, height) <= 256) {
        throw new RangeError("Photo could not be compressed under 150 KB.");
      }
      scale *= 0.82;
    }
  } finally {
    bitmap.close();
  }
}
