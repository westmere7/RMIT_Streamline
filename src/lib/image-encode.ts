"use client";

/** What an image upload was encoded as, and the extension its stored file takes. */
export interface EncodedImage {
  blob: Blob;
  type: "image/webp" | "image/jpeg";
  extension: "webp" | "jpg";
}

/** The kinds the image buckets take (migration 0115). */
export const UPLOAD_IMAGE_TYPES = ["image/webp", "image/jpeg"] as const;

/**
 * A drawn canvas as WebP, or as JPEG where the browser cannot write WebP.
 *
 * Safari decodes WebP but cannot encode it from a canvas: asked for WebP, it
 * hands back a PNG without saying so. Uploaded as it was, that PNG was refused
 * by the storage buckets ("mime type not supported"), so nobody on an iPhone,
 * an iPad or Safari on a Mac could set an avatar or a cover. The blob's own
 * type is checked rather than trusted, and JPEG, which every browser writes, is
 * the fallback. JPEG has no transparency, so it is drawn over white first: a
 * transparent logo would otherwise come out on black.
 */
export async function encodeCanvas(canvas: HTMLCanvasElement, quality: number): Promise<EncodedImage | null> {
  const webp = await toBlob(canvas, "image/webp", quality);
  if (webp?.type === "image/webp") return { blob: webp, type: "image/webp", extension: "webp" };
  const jpeg = await toBlob(onWhite(canvas), "image/jpeg", quality);
  if (jpeg?.type === "image/jpeg") return { blob: jpeg, type: "image/jpeg", extension: "jpg" };
  return null;
}

/** The same canvas as JPEG over white, for an upload that WebP could not get through. */
export async function encodeCanvasAsJpeg(canvas: HTMLCanvasElement, quality: number): Promise<EncodedImage | null> {
  const jpeg = await toBlob(onWhite(canvas), "image/jpeg", quality);
  return jpeg?.type === "image/jpeg" ? { blob: jpeg, type: "image/jpeg", extension: "jpg" } : null;
}

/**
 * Whether an upload failed before any answer came back: the request never got
 * through, or what came back could not be read (Firefox's "NetworkError when
 * attempting to fetch resource", Chrome's "Failed to fetch", Safari's "Load
 * failed"). A refusal the storage server sends (type, size, rights) has a
 * readable answer and is not one of these.
 */
export function isNetworkFailure(error: { name?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.name === "StorageUnknownError" || error.name === "TypeError" || /networkerror|failed to fetch|load failed|network request failed/i.test(error.message ?? "");
}

/**
 * Stores an image, and when the upload fails before any answer comes back,
 * tries once more as a JPEG: different bytes and a different type, which gets
 * through where something between the browser and the server dropped the WebP
 * (seen in Firefox for some images, where Chrome's WebP of the same picture
 * went through). Fails with a plain message when the JPEG cannot get through
 * either; a refusal from the server is passed on as it is.
 */
export async function uploadWithFallback<T>(
  first: EncodedImage,
  asJpeg: () => Promise<EncodedImage | null>,
  upload: (image: EncodedImage) => Promise<{ error: { name?: string; message: string } | null; data?: T }>,
): Promise<{ image: EncodedImage; data?: T; error: { name?: string; message: string } | null }> {
  const tried = await upload(first);
  if (!tried.error || !isNetworkFailure(tried.error) || first.type === "image/jpeg") {
    return tried.error && isNetworkFailure(tried.error) ? { image: first, error: { name: "NetworkFailure", message: UPLOAD_UNREACHABLE } } : { image: first, data: tried.data, error: tried.error };
  }
  const jpeg = await asJpeg();
  if (!jpeg) return { image: first, error: { name: "NetworkFailure", message: UPLOAD_UNREACHABLE } };
  const again = await upload(jpeg);
  if (again.error && isNetworkFailure(again.error)) return { image: jpeg, error: { name: "NetworkFailure", message: UPLOAD_UNREACHABLE } };
  return { image: jpeg, data: again.data, error: again.error };
}

/** What an upload that never reached the server says. */
export const UPLOAD_UNREACHABLE = "The upload couldn't reach the server. Check your connection and try again.";

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** The same picture over a white ground; the canvas itself when one cannot be made. */
function onWhite(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const context = flat.getContext("2d");
  if (!context) return canvas;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(canvas, 0, 0);
  return flat;
}
