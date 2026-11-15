import { CatalogError } from "../errors";
import { isPosterUploadError, type PosterUploadErrorCode } from "./errors";

// Small helpers for the two poster routes (upload and download): the same-origin check, the error-to-status table, JSON
// replies, and the image reply. Plain functions on the standard Request and Response, so they are easy to unit test.

/** Every poster image is private to signed-in users and never changes for a given upload id, so it may be cached for an hour. */
export const POSTER_IMAGE_CACHE_CONTROL = "private, max-age=3600, immutable";

/** The codes a client can see. Nothing else about an error ever leaves the server. */
export type PosterHttpErrorCode =
  | Exclude<PosterUploadErrorCode, "PROCESSING_FAILED">
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "UNKNOWN";

const STATUS: Record<PosterHttpErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_LARGE: 413,
  UNSUPPORTED_TYPE: 415,
  UNREADABLE: 422,
  TOO_SMALL: 422,
  DIMENSIONS_TOO_LARGE: 422,
  BUSY: 503,
  UNKNOWN: 500,
};

export function statusForCode(code: PosterHttpErrorCode): number {
  return STATUS[code];
}

// --- The URLs and ids ------------------------------------------------------------------------------------------

export type PosterVariantName = "large" | "small";

/** The address of one variant of an upload. The id is the only thing in it, and it never changes for that picture. */
export function posterUrl(uploadId: string, variant: PosterVariantName): string {
  return `/api/course-posters/${uploadId}/${variant}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isPosterVariant(value: unknown): value is PosterVariantName {
  return value === "large" || value === "small";
}

// --- Same origin -----------------------------------------------------------------------------------------------

/**
 * Is this request from our own pages? A route handler has no built-in protection against a form on another website
 * posting to it with the signed-in admin's cookies, so the upload route checks:
 *  - Sec-Fetch-Site "cross-site" (sent by modern browsers) is refused;
 *  - an Origin header must be exactly this server's origin ("null" and anything unparseable are refused);
 *  - no Origin at all is accepted: a browser always sends Origin on a cross-site POST, so a request without one is not
 *    a cross-site browser request (it is a same-origin page, a script, or a test), and it still needs the session.
 */
export function isSameOriginRequest(request: Request): boolean {
  if (request.headers.get("sec-fetch-site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

// --- Replies ---------------------------------------------------------------------------------------------------

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" } as const;

/** { ok: true, data } in the same shape the rest of the catalog uses. */
export function jsonOk<T>(data: T, status = 200): Response {
  return new Response(JSON.stringify({ ok: true, data }), { status, headers: JSON_HEADERS });
}

/** { ok: false, error: { code } }: a code and nothing else, with the status the code stands for. */
export function jsonError(code: PosterHttpErrorCode): Response {
  return new Response(JSON.stringify({ ok: false, error: { code } }), { status: STATUS[code], headers: JSON_HEADERS });
}

/** What a failure is called to the outside. Only the known codes pass; any other error is just UNKNOWN. */
export function errorCodeOf(error: unknown): PosterHttpErrorCode {
  if (isPosterUploadError(error)) return error.code === "PROCESSING_FAILED" ? "UNKNOWN" : error.code;
  if (error instanceof CatalogError && (error.code === "FORBIDDEN" || error.code === "UNAUTHENTICATED")) return error.code;
  return "UNKNOWN";
}

/**
 * The reply for a thrown error. The message and details never reach the client. An unexpected failure (500) is logged
 * with the error's type only: no message, no stack, and certainly no picture bytes or session data.
 */
export function errorResponse(error: unknown, label: string): Response {
  const code = errorCodeOf(error);
  if (code === "UNKNOWN") console.error(label, error instanceof Error ? error.name : "unknown");
  return jsonError(code);
}

/** The picture itself. Content-Length is the real size of the bytes. */
export function posterImageResponse(bytes: Uint8Array): Response {
  // A copy backed by a plain ArrayBuffer, which is what a Response body accepts.
  const body = new Uint8Array(bytes);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(body.byteLength),
      "Cache-Control": POSTER_IMAGE_CACHE_CONTROL,
    },
  });
}
