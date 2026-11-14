import { describe, expect, it } from "vitest";
import { isPosterUploadError, PosterUploadError, type PosterUploadErrorCode } from "@/features/catalog/poster-upload/errors";
import {
  POSTER_ACCEPT_ATTRIBUTE,
  POSTER_ALLOWED_FORMATS,
  POSTER_ALLOWED_MIME_TYPES,
  POSTER_ASPECT_HEIGHT,
  POSTER_ASPECT_WIDTH,
  POSTER_LARGE_HEIGHT,
  POSTER_LARGE_WIDTH,
  POSTER_MAX_PIXELS,
  POSTER_MAX_SIDE,
  POSTER_MAX_UPLOAD_BYTES,
  POSTER_MIN_HEIGHT,
  POSTER_MIN_WIDTH,
  POSTER_SMALL_HEIGHT,
  POSTER_SMALL_WIDTH,
} from "@/features/catalog/poster-upload/limits";

describe("poster limits", () => {
  it("the upload limit is exactly 3 MiB", () => {
    expect(POSTER_MAX_UPLOAD_BYTES).toBe(3_145_728);
  });

  it("the approved image limits", () => {
    expect(POSTER_MIN_WIDTH).toBe(640);
    expect(POSTER_MIN_HEIGHT).toBe(360);
    expect(POSTER_MAX_SIDE).toBe(8000);
    expect(POSTER_MAX_PIXELS).toBe(25_000_000);
  });

  it("every size is 16:9", () => {
    expect(POSTER_ASPECT_WIDTH / POSTER_ASPECT_HEIGHT).toBeCloseTo(16 / 9, 10);
    for (const [width, height] of [
      [POSTER_MIN_WIDTH, POSTER_MIN_HEIGHT],
      [POSTER_SMALL_WIDTH, POSTER_SMALL_HEIGHT],
      [POSTER_LARGE_WIDTH, POSTER_LARGE_HEIGHT],
    ] as const) {
      expect((width * POSTER_ASPECT_HEIGHT) / POSTER_ASPECT_WIDTH).toBe(height);
    }
  });

  it("the small variant is not larger than the large one, and not smaller than the minimum", () => {
    expect(POSTER_SMALL_WIDTH).toBeLessThanOrEqual(POSTER_LARGE_WIDTH);
    expect(POSTER_SMALL_WIDTH).toBeGreaterThanOrEqual(POSTER_MIN_WIDTH);
    expect(POSTER_SMALL_HEIGHT).toBeGreaterThanOrEqual(POSTER_MIN_HEIGHT);
  });

  it("accepts JPEG, PNG and WebP only", () => {
    expect([...POSTER_ALLOWED_FORMATS]).toEqual(["jpeg", "png", "webp"]);
    expect([...POSTER_ALLOWED_MIME_TYPES]).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(POSTER_ACCEPT_ATTRIBUTE).toBe("image/jpeg,image/png,image/webp");
  });
});

describe("PosterUploadError", () => {
  const codes: PosterUploadErrorCode[] = [
    "TOO_LARGE",
    "UNSUPPORTED_TYPE",
    "UNREADABLE",
    "TOO_SMALL",
    "DIMENSIONS_TOO_LARGE",
    "BUSY",
    "PROCESSING_FAILED",
  ];

  it.each(codes)("%s carries its code, uses it as the message, and attaches nothing else", (code) => {
    const error = new PosterUploadError(code);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("PosterUploadError");
    expect(error.code).toBe(code);
    expect(error.message).toBe(code);
    expect(error.cause).toBeUndefined();
    expect(isPosterUploadError(error)).toBe(true);
  });

  it("isPosterUploadError is false for anything else", () => {
    expect(isPosterUploadError(new Error("TOO_LARGE"))).toBe(false);
    expect(isPosterUploadError({ code: "TOO_LARGE" })).toBe(false);
    expect(isPosterUploadError(null)).toBe(false);
  });
});
