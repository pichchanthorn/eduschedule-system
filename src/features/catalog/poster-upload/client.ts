import { isUuid } from "./http";
import { POSTER_ALLOWED_MIME_TYPES, POSTER_MAX_UPLOAD_BYTES } from "./limits";

/**
 * The browser's side of a poster upload: a quick check of the chosen file, and the one request that sends it.
 * Plain functions with no React and no server-only code, so the picker uses them and the tests run them directly.
 *
 * The checks here are only for a quick, friendly answer. The server judges the real bytes (type, size, dimensions)
 * and does all the image processing; nothing here is trusted by it.
 */

/** Where the original file is sent. */
export const POSTER_UPLOAD_ENDPOINT = "/api/admin/course-posters";

/** Every way an upload can fail, as the screen explains it. The first six are also the server's own codes. */
export const POSTER_UPLOAD_FAILURES = [
  "UNSUPPORTED_TYPE",
  "TOO_LARGE",
  "UNREADABLE",
  "TOO_SMALL",
  "DIMENSIONS_TOO_LARGE",
  "BUSY",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  /** The request never got an answer (offline, server down). */
  "NETWORK",
  "UNKNOWN",
] as const;
export type PosterUploadFailure = (typeof POSTER_UPLOAD_FAILURES)[number];

const isFailure = (value: unknown): value is PosterUploadFailure => (POSTER_UPLOAD_FAILURES as readonly unknown[]).includes(value);

const EXTENSION_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** The file's type: what the browser says, or (when it says nothing) what the file name's ending suggests. */
function typeOf(file: { type: string; name?: string }): string {
  if (file.type) return file.type.toLowerCase();
  const ending = file.name?.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[ending] ?? "";
}

/**
 * A quick check before anything is sent: null when the file may be tried, otherwise why not.
 * An empty file is "unreadable" (the server says the same); a file of exactly 3 MiB is allowed.
 */
export function checkPosterFile(file: { type: string; size: number; name?: string }): PosterUploadFailure | null {
  if (!(POSTER_ALLOWED_MIME_TYPES as readonly string[]).includes(typeOf(file))) return "UNSUPPORTED_TYPE";
  if (file.size > POSTER_MAX_UPLOAD_BYTES) return "TOO_LARGE";
  if (file.size === 0) return "UNREADABLE";
  return null;
}

export type PosterUploadOutcome = { ok: true; uploadId: string } | { ok: false; code: PosterUploadFailure };

/**
 * Checks the file, then sends the original bytes to the upload route. Never throws: every problem comes back as a
 * code. On success only the upload's id is kept; the pictures are shown from the id (see `posterUrl`), and the owner
 * and the sizes are decided by the server, never by anything the browser sends.
 */
export async function uploadPosterFile(
  file: Blob & { name?: string },
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<PosterUploadOutcome> {
  const refused = checkPosterFile(file);
  if (refused) return { ok: false, code: refused };

  let response: Response;
  try {
    response = await fetchImpl(POSTER_UPLOAD_ENDPOINT, {
      method: "POST",
      headers: file.type ? { "content-type": file.type } : {},
      body: file,
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, code: "NETWORK" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, code: "UNKNOWN" };
  }

  const reply = (typeof body === "object" && body !== null ? body : {}) as {
    ok?: unknown;
    data?: { uploadId?: unknown } | null;
    error?: { code?: unknown } | null;
  };
  if (response.ok && reply.ok === true && isUuid(reply.data?.uploadId)) return { ok: true, uploadId: reply.data.uploadId };
  const code = reply.error?.code;
  return { ok: false, code: isFailure(code) ? code : "UNKNOWN" };
}
