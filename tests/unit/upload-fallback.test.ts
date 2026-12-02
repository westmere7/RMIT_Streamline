import { describe, expect, it, vi } from "vitest";
import { isNetworkFailure, UPLOAD_UNREACHABLE, uploadWithFallback, type EncodedImage } from "@/lib/image-encode";

/**
 * An image upload that never gets an answer (Firefox's "NetworkError when
 * attempting to fetch resource" on some avatars) goes again as a JPEG, and
 * says so plainly if that fails too (v0.193.3). A refusal from the server is
 * passed on as it is.
 */
const webp: EncodedImage = { blob: new Blob(["w"], { type: "image/webp" }), type: "image/webp", extension: "webp" };
const jpeg: EncodedImage = { blob: new Blob(["j"], { type: "image/jpeg" }), type: "image/jpeg", extension: "jpg" };
const network = { name: "StorageUnknownError", message: "NetworkError when attempting to fetch resource." };

describe("uploading an image when the WebP can't get through", () => {
  it("tells a failed request from the server's refusal", () => {
    expect(isNetworkFailure(network)).toBe(true);
    expect(isNetworkFailure({ name: "StorageApiError", message: "Failed to fetch" })).toBe(true);
    expect(isNetworkFailure({ message: "Load failed" })).toBe(true);
    expect(isNetworkFailure({ name: "StorageApiError", message: "mime type image/png is not supported" })).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);
  });

  it("goes through as WebP when it can, without making a JPEG", async () => {
    const asJpeg = vi.fn(async () => jpeg);
    const upload = vi.fn(async () => ({ error: null }));
    const result = await uploadWithFallback(webp, asJpeg, upload);
    expect(result).toMatchObject({ image: webp, error: null });
    expect(asJpeg).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("tries again as a JPEG after a network failure, and keeps the JPEG", async () => {
    const upload = vi.fn().mockResolvedValueOnce({ error: network }).mockResolvedValueOnce({ error: null });
    const result = await uploadWithFallback(webp, async () => jpeg, upload);
    expect(result).toMatchObject({ image: jpeg, error: null });
    expect(upload.mock.calls.map(([image]) => image.type)).toEqual(["image/webp", "image/jpeg"]);
  });

  it("says plainly when the JPEG can't get through either", async () => {
    const upload = vi.fn().mockResolvedValue({ error: network });
    const result = await uploadWithFallback(webp, async () => jpeg, upload);
    expect(result.error).toEqual({ name: "NetworkFailure", message: UPLOAD_UNREACHABLE });
  });

  it("passes a refusal from the server on as it is, with no second try", async () => {
    const refusal = { name: "StorageApiError", message: "The object exceeded the maximum allowed size" };
    const upload = vi.fn().mockResolvedValue({ error: refusal });
    const result = await uploadWithFallback(webp, async () => jpeg, upload);
    expect(result.error).toBe(refusal);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("a JPEG that fails for the network is not tried twice", async () => {
    const upload = vi.fn().mockResolvedValue({ error: network });
    const result = await uploadWithFallback(jpeg, async () => jpeg, upload);
    expect(result.error?.message).toBe(UPLOAD_UNREACHABLE);
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
