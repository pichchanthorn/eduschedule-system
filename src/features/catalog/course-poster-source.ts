import { toPosterKey, type CoursePosterKey } from "./course-poster-keys";
import { isUuid, posterUrl, type PosterVariantName } from "./poster-upload/http";

/** What a poster shows. */
export type PosterSource =
  /** The administrator's own picture, served by the signed-in image route. `src` is that route's address. */
  | { kind: "upload"; uploadId: string; src: string }
  /** One of the 12 built-in posters. */
  | { kind: "builtin"; key: CoursePosterKey }
  /** The neutral design picked from the course code. */
  | { kind: "fallback" };

/**
 * Decides which poster to show. The order is fixed:
 *  1. an uploaded poster, when the course has one (`posterUploadId`);
 *  2. otherwise the built-in poster, when the course has a known key (`posterKey`);
 *  3. otherwise the neutral fallback.
 *
 * Both inputs are untrusted-looking on purpose (`unknown`): an upload id must be a real uuid, and a key must be one of
 * the 12, or it is ignored and the next choice is used. The address of an upload is built here, by the one existing
 * helper, from nothing but the validated id and the size: the small picture for cards and thumbnails (the default),
 * the large one for the detail page.
 */
export function choosePosterSource(input: {
  posterUploadId?: unknown;
  posterKey?: unknown;
  uploadSize?: PosterVariantName;
}): PosterSource {
  const { posterUploadId, posterKey, uploadSize = "small" } = input;
  if (isUuid(posterUploadId)) return { kind: "upload", uploadId: posterUploadId, src: posterUrl(posterUploadId, uploadSize) };
  const key = toPosterKey(posterKey);
  if (key) return { kind: "builtin", key };
  return { kind: "fallback" };
}
