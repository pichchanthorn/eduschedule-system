/**
 * Limits and allowed file types for custom course posters. Plain constants with no dependencies, so the browser
 * (for quick checks before an upload) and the server (the authoritative check) read exactly the same numbers.
 *
 * Every limit is inclusive: a file of exactly 3 MiB, an image of exactly 640 x 360 or exactly 25 megapixels is accepted.
 */

/** The largest upload accepted, in bytes (3 MiB). */
export const POSTER_MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

/** The smallest image accepted, measured after the photo's own rotation (EXIF orientation) is applied. */
export const POSTER_MIN_WIDTH = 640;
export const POSTER_MIN_HEIGHT = 360;

/** The largest image accepted: this many pixels on either side, and this many pixels in total. */
export const POSTER_MAX_SIDE = 8000;
export const POSTER_MAX_PIXELS = 25_000_000;

/** Posters are always 16:9. */
export const POSTER_ASPECT_WIDTH = 16;
export const POSTER_ASPECT_HEIGHT = 9;

/** The large variant (detail page, admin preview) is at most this size; it is never enlarged. */
export const POSTER_LARGE_WIDTH = 1280;
export const POSTER_LARGE_HEIGHT = 720;

/** The small variant (cards and thumbnails) is exactly this size. */
export const POSTER_SMALL_WIDTH = 640;
export const POSTER_SMALL_HEIGHT = 360;

/** The only image formats that are accepted. Anything else (SVG, GIF, AVIF, HEIC, TIFF, BMP ...) is refused. */
export const POSTER_ALLOWED_FORMATS = ["jpeg", "png", "webp"] as const;
export type PosterSourceFormat = (typeof POSTER_ALLOWED_FORMATS)[number];

export const POSTER_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** The value for a file input's `accept` attribute. A hint for the file picker only; the server checks the real bytes. */
export const POSTER_ACCEPT_ATTRIBUTE = POSTER_ALLOWED_MIME_TYPES.join(",");
