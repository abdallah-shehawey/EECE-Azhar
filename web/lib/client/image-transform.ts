// Client-side photo transform — Rewrite-architecture-plan.md §5.3. Runs in
// the browser so the 8 MB original never crosses the network and Vercel
// spends zero CPU-hours encoding it; the server only ever validates the
// result (lib/photo-upload/staging.server.ts's magic-byte + size checks).
//
// Known gap, disclosed rather than silently missing: the spec's §5.3
// fallback ("if a browser can't encode WebP, transform server-side") isn't
// implemented — that needs a server image library (e.g. sharp), a new
// dependency this pass didn't add. A browser that can't produce a WebP blob
// surfaces a clear error instead of silently uploading the wrong format.
import { THUMB_MAX_BYTES, FULL_MAX_BYTES } from "@/lib/photo-upload/constants";

export interface TransformedPhoto {
  thumb: Blob;
  full: Blob;
}

function drawResized(bitmap: ImageBitmap, maxDim: number): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported in this browser");
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
}

async function encodeUnderSize(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  const qualities = [0.85, 0.7, 0.55, 0.4];
  let last: Blob | null = null;
  for (const q of qualities) {
    const blob = await toBlob(canvas, q);
    if (!blob || blob.type !== "image/webp") {
      throw new Error("This browser can't encode WebP images. Try a different browser.");
    }
    last = blob;
    if (blob.size <= maxBytes) return blob;
  }
  // Every quality step still exceeded the cap — ship the smallest one we
  // got rather than fail the submission; the server-side cap check is what
  // actually enforces the limit and will reject it with an actionable error.
  return last!;
}

export async function transformPhoto(file: File): Promise<TransformedPhoto> {
  const bitmap = await createImageBitmap(file);
  try {
    const [thumb, full] = await Promise.all([
      encodeUnderSize(drawResized(bitmap, 400), THUMB_MAX_BYTES),
      encodeUnderSize(drawResized(bitmap, 1000), FULL_MAX_BYTES),
    ]);
    return { thumb, full };
  } finally {
    bitmap.close();
  }
}
