import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogError } from "@/features/catalog/errors";
import { PosterUploadError, type PosterUploadErrorCode } from "@/features/catalog/poster-upload/errors";
import {
  POSTER_IMAGE_CACHE_CONTROL,
  errorCodeOf,
  errorResponse,
  isPosterVariant,
  isSameOriginRequest,
  isUuid,
  jsonError,
  jsonOk,
  posterImageResponse,
  posterUrl,
  statusForCode,
} from "@/features/catalog/poster-upload/http";

const URL_BASE = "http://localhost:3000/api/admin/course-posters";
const request = (headers: Record<string, string> = {}) => new Request(URL_BASE, { method: "POST", headers });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isSameOriginRequest", () => {
  it("accepts an Origin that is exactly this server's origin", () => {
    expect(isSameOriginRequest(request({ origin: "http://localhost:3000" }))).toBe(true);
  });

  it.each([
    ["another host", "http://evil.example"],
    ["another port", "http://localhost:3001"],
    ["another scheme", "https://localhost:3000"],
    ["a look-alike host", "http://localhost:3000.evil.example"],
    ["a sub-domain", "http://a.localhost:3000"],
    ["the opaque origin 'null'", "null"],
    ["something that is not a URL", "not a url"],
    ["an empty value", ""],
  ])("refuses an Origin of %s", (_label, origin) => {
    expect(isSameOriginRequest(request({ origin }))).toBe(false);
  });

  it("accepts an Origin with a path or trailing slash if its origin matches (only the origin counts)", () => {
    expect(isSameOriginRequest(request({ origin: "http://localhost:3000/" }))).toBe(true);
  });

  it("refuses Sec-Fetch-Site: cross-site, even with a matching Origin", () => {
    expect(isSameOriginRequest(request({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOriginRequest(request({ "sec-fetch-site": "Cross-Site", origin: "http://localhost:3000" }))).toBe(false);
  });

  it.each(["same-origin", "same-site", "none"])("does not refuse Sec-Fetch-Site: %s on its own", (value) => {
    expect(isSameOriginRequest(request({ "sec-fetch-site": value }))).toBe(true);
  });

  it("a request with no Origin and no Fetch Metadata is accepted (it is not a cross-site browser request)", () => {
    expect(isSameOriginRequest(request())).toBe(true);
  });

  it("a mismatching Origin is refused even when Sec-Fetch-Site says same-origin", () => {
    expect(isSameOriginRequest(request({ origin: "http://evil.example", "sec-fetch-site": "same-origin" }))).toBe(false);
  });
});

describe("error codes and statuses", () => {
  const upload: [PosterUploadErrorCode, number][] = [
    ["TOO_LARGE", 413],
    ["UNSUPPORTED_TYPE", 415],
    ["UNREADABLE", 422],
    ["TOO_SMALL", 422],
    ["DIMENSIONS_TOO_LARGE", 422],
    ["BUSY", 503],
  ];

  it.each(upload)("a PosterUploadError %s becomes status %i and keeps its code", (code, status) => {
    expect(errorCodeOf(new PosterUploadError(code))).toBe(code);
    expect(errorResponse(new PosterUploadError(code), "label").status).toBe(status);
  });

  it("PROCESSING_FAILED is reported as UNKNOWN with status 500 (its detail is internal)", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(errorCodeOf(new PosterUploadError("PROCESSING_FAILED"))).toBe("UNKNOWN");
    expect(errorResponse(new PosterUploadError("PROCESSING_FAILED"), "label").status).toBe(500);
  });

  it("the sign-in and permission errors map to 401 and 403", () => {
    expect(errorCodeOf(new CatalogError("FORBIDDEN"))).toBe("FORBIDDEN");
    expect(errorCodeOf(new CatalogError("UNAUTHENTICATED"))).toBe("UNAUTHENTICATED");
    expect(errorResponse(new CatalogError("FORBIDDEN"), "label").status).toBe(403);
    expect(errorResponse(new CatalogError("UNAUTHENTICATED"), "label").status).toBe(401);
  });

  it("every documented code has its documented status", () => {
    expect(statusForCode("UNAUTHENTICATED")).toBe(401);
    expect(statusForCode("FORBIDDEN")).toBe(403);
    expect(statusForCode("NOT_FOUND")).toBe(404);
    expect(statusForCode("TOO_LARGE")).toBe(413);
    expect(statusForCode("UNSUPPORTED_TYPE")).toBe(415);
    expect(statusForCode("UNREADABLE")).toBe(422);
    expect(statusForCode("TOO_SMALL")).toBe(422);
    expect(statusForCode("DIMENSIONS_TOO_LARGE")).toBe(422);
    expect(statusForCode("BUSY")).toBe(503);
    expect(statusForCode("UNKNOWN")).toBe(500);
  });

  it("other catalog errors, ordinary errors and non-errors are all UNKNOWN", () => {
    for (const thing of [new CatalogError("COURSE_CODE_TAKEN"), new CatalogError("POSTER_UPLOAD_NOT_FOUND"), new Error("boom"), "text", null, undefined, 42, {}]) {
      expect(errorCodeOf(thing)).toBe("UNKNOWN");
    }
  });
});

describe("a failure reaches the client as a code and nothing else", () => {
  it("jsonError is { ok: false, error: { code } } with the status for the code and no caching", async () => {
    const res = jsonError("TOO_LARGE");
    expect(res.status).toBe(413);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: false, error: { code: "TOO_LARGE" } });
  });

  it("an unknown error is a safe 500: no message, no stack, no details in the reply", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = "connection string postgres://user:pa55word@db/prod and C:\\private\\path";
    const res = errorResponse(new Error(secret), "poster upload failed");
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(text).not.toContain("pa55word");
    expect(text).not.toContain("private");
    // It is logged, but only the label and the error's type: not the message that holds the secret.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("poster upload failed", "Error");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("pa55word");
  });

  it("a thing that is not an Error is logged as 'unknown'", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    errorResponse("just a string with secret", "label");
    expect(spy).toHaveBeenCalledWith("label", "unknown");
  });

  it("expected failures are not logged as errors", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    errorResponse(new PosterUploadError("TOO_SMALL"), "label");
    errorResponse(new CatalogError("FORBIDDEN"), "label");
    expect(spy).not.toHaveBeenCalled();
  });

  it("jsonOk is { ok: true, data } with the given status", async () => {
    const res = jsonOk({ uploadId: "x" }, 201);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, data: { uploadId: "x" } });
    expect(jsonOk({}).status).toBe(200);
  });
});

describe("the picture reply", () => {
  it("is WebP, as long as the bytes are, cached privately for an hour", async () => {
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5]);
    const res = posterImageResponse(bytes);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("content-length")).toBe("9");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600, immutable");
    expect(POSTER_IMAGE_CACHE_CONTROL).toBe("private, max-age=3600, immutable");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...bytes]);
  });

  it("Content-Length is the real size, also for a view onto part of a bigger buffer", async () => {
    const whole = new Uint8Array(100).fill(7);
    const part = whole.subarray(10, 30);
    const res = posterImageResponse(part);
    expect(res.headers.get("content-length")).toBe("20");
    expect((await res.arrayBuffer()).byteLength).toBe(20);
  });
});

describe("addresses and ids", () => {
  it("posterUrl holds the upload id and the variant, and nothing else", () => {
    expect(posterUrl("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "large")).toBe("/api/course-posters/3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11/large");
    expect(posterUrl("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "small")).toBe("/api/course-posters/3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11/small");
  });

  it("isUuid accepts a uuid in either case and nothing else", () => {
    expect(isUuid("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11")).toBe(true);
    expect(isUuid("3B1F8F9E-6D0A-4C5E-9D57-2F1F0C5A7B11")).toBe(true);
    for (const bad of ["", "not-a-uuid", "3b1f8f9e6d0a4c5e9d572f1f0c5a7b11", "../etc/passwd", " 3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11\n", 5, null, undefined, {}]) {
      expect(isUuid(bad)).toBe(false);
    }
  });

  it("isPosterVariant accepts large and small only", () => {
    expect(isPosterVariant("large")).toBe(true);
    expect(isPosterVariant("small")).toBe(true);
    for (const bad of ["medium", "Large", "SMALL", "", "large ", "../large", null, undefined, 1]) expect(isPosterVariant(bad)).toBe(false);
  });
});
