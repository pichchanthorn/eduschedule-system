import "server-only";
import { PosterUploadError } from "./errors";

export interface ReadLimitedBodyOptions {
  /** The most bytes that will be accepted (a whole number, at least 1). */
  maxBytes: number;
  /**
   * The request's Content-Length header, if there was one. It is only ever used to say "no" sooner: a value over
   * the limit refuses the upload before any of it is read. A missing, unreadable or understated value changes
   * nothing, because the bytes that actually arrive are counted either way.
   */
  contentLength?: string | number | null | undefined;
}

/** The length a Content-Length header declares, or null when it is missing or not a plain non-negative number. */
function declaredLength(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value === "string" && /^\d{1,15}$/.test(value.trim())) return Number(value.trim());
  return null;
}

/**
 * Reads a request body into memory, but never more than `maxBytes`.
 *
 * The count is of the bytes that really arrive, chunk by chunk, so a body that is bigger than its Content-Length
 * says (or has no Content-Length at all, as with chunked uploads) is still stopped. The moment the total goes over
 * the limit the stream is cancelled and nothing more is read, so at most the limit plus the chunk in hand is ever
 * held, and the over-size chunk itself is dropped, not stored.
 *
 * Errors carry a code only: TOO_LARGE for too many bytes, UNREADABLE for an empty body, a broken stream or a chunk
 * that is not bytes.
 */
export async function readLimitedBody(
  body: ReadableStream<Uint8Array> | null | undefined,
  { maxBytes, contentLength }: ReadLimitedBodyOptions,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError("maxBytes must be a whole number of at least 1");

  const declared = declaredLength(contentLength);
  if (declared !== null && declared > maxBytes) {
    await body?.cancel().catch(() => undefined);
    throw new PosterUploadError("TOO_LARGE");
  }
  if (!body) throw new PosterUploadError("UNREADABLE");

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new PosterUploadError("UNREADABLE");
      total += value.byteLength;
      if (total > maxBytes) throw new PosterUploadError("TOO_LARGE");
      chunks.push(value);
    }
  } catch (error) {
    // Stop the sender and free the stream. Whatever went wrong is reduced to a code: the original error is not kept.
    await reader.cancel().catch(() => undefined);
    throw error instanceof PosterUploadError ? error : new PosterUploadError("UNREADABLE");
  }

  if (total === 0) throw new PosterUploadError("UNREADABLE");

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
