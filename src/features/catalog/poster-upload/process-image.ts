import "server-only";
import sharp, { type SharpOptions } from "sharp";
import { createConcurrencyGate, type ConcurrencyGate } from "./concurrency-gate";
import { PosterUploadError } from "./errors";
import {
  POSTER_ALLOWED_FORMATS,
  POSTER_ASPECT_HEIGHT,
  POSTER_ASPECT_WIDTH,
  POSTER_LARGE_WIDTH,
  POSTER_MAX_PIXELS,
  POSTER_MAX_SIDE,
  POSTER_MAX_UPLOAD_BYTES,
  POSTER_MIN_HEIGHT,
  POSTER_MIN_WIDTH,
  POSTER_SMALL_HEIGHT,
  POSTER_SMALL_WIDTH,
  type PosterSourceFormat,
} from "./limits";

// --- Server settings (not shared with the browser) ------------------------------------------------------------

/** How many images are converted at once, and how many more may wait. One more than that is refused as BUSY. */
export const POSTER_MAX_CONCURRENT_PROCESSING = 2;
export const POSTER_MAX_QUEUED_PROCESSING = 4;
/** A single conversion step that runs longer than this is stopped. */
export const POSTER_PROCESSING_TIMEOUT_SECONDS = 20;
export const POSTER_WEBP_QUALITY_LARGE = 82;
export const POSTER_WEBP_QUALITY_SMALL = 80;
export const POSTER_WEBP_EFFORT = 4;

const WHITE = "#ffffff";

export interface PosterVariant {
  bytes: Buffer;
  width: number;
  height: number;
}

export interface ProcessedPoster {
  /** At most 1280 x 720; smaller when the picture itself is smaller (never enlarged). */
  large: PosterVariant;
  /** Exactly 640 x 360. */
  small: PosterVariant;
  /** What the upload was, after rotation: kept for diagnostics only. */
  source: { format: PosterSourceFormat; width: number; height: number };
}

// --- What the file really is, from its first bytes (the declared type is never trusted) -----------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function hasBytes(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  return expected.every((value, i) => bytes[offset + i] === value);
}

function fourcc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

function sniffFormat(bytes: Uint8Array): PosterSourceFormat | null {
  if (hasBytes(bytes, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (hasBytes(bytes, 0, PNG_SIGNATURE)) return "png";
  // "RIFF" <size> "WEBP"
  if (hasBytes(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && hasBytes(bytes, 8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  return null;
}

/** An animated PNG has an acTL chunk before its image data. Looked for in the file itself, before any decoding. */
function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = fourcc(bytes, offset + 4);
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    offset += 12 + length; // length, type, data, checksum
  }
  return false;
}

/** An animated WebP says so in its VP8X header flags and has ANIM / ANMF chunks. Both are checked. */
function isAnimatedWebp(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  for (let chunks = 0; offset + 8 <= bytes.length && chunks < 64; chunks++) {
    const type = fourcc(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    if (type === "ANIM" || type === "ANMF") return true;
    if (type === "VP8X" && ((bytes[offset + 8] ?? 0) & 0x02) !== 0) return true;
    if (type === "VP8 " || type === "VP8L") return false; // the picture data of a still image
    offset += 8 + size + (size & 1);
  }
  return false;
}

// --- The conversion ---------------------------------------------------------------------------------------------

const INPUT_OPTIONS = { failOn: "error", limitInputPixels: POSTER_MAX_PIXELS } as const satisfies SharpOptions;

/** The sizes to produce for a picture of this size (already rotated the right way up). */
function variantSizes(width: number, height: number): { large: { width: number; height: number } } {
  // The widest 16:9 rectangle that fits in the picture, and how wide that is.
  const cropWidth =
    width * POSTER_ASPECT_HEIGHT > height * POSTER_ASPECT_WIDTH
      ? Math.round((height * POSTER_ASPECT_WIDTH) / POSTER_ASPECT_HEIGHT) // wider than 16:9: the height decides
      : width; // 16:9 or taller: the width decides
  // Never larger than the picture itself.
  const largeWidth = Math.min(POSTER_LARGE_WIDTH, cropWidth);
  return { large: { width: largeWidth, height: Math.round((largeWidth * POSTER_ASPECT_HEIGHT) / POSTER_ASPECT_WIDTH) } };
}

async function encode(input: Uint8Array, width: number, height: number, quality: number): Promise<PosterVariant> {
  const { data, info } = await sharp(input, INPUT_OPTIONS)
    .timeout({ seconds: POSTER_PROCESSING_TIMEOUT_SECONDS })
    .autoOrient() // the photo's own rotation (EXIF orientation)
    .resize({ width, height, fit: "cover", position: "centre" }) // centered 16:9 crop
    .flatten({ background: WHITE }) // transparency becomes white
    .toColourspace("srgb")
    .webp({ quality, effort: POSTER_WEBP_EFFORT }) // metadata is not carried over (the default)
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}

/** Anything that comes out of the image library becomes a code. Its own message never leaves this function. */
function toPosterError(error: unknown): PosterUploadError {
  if (error instanceof PosterUploadError) return error;
  const message = error instanceof Error ? error.message : "";
  if (/pixel limit/i.test(message)) return new PosterUploadError("DIMENSIONS_TOO_LARGE");
  if (/unsupported image format/i.test(message)) return new PosterUploadError("UNSUPPORTED_TYPE");
  if (/time ?out|timed out|memory/i.test(message)) return new PosterUploadError("PROCESSING_FAILED");
  // What is left is almost always a damaged or cut-off file.
  return new PosterUploadError("UNREADABLE");
}

async function convert(input: Uint8Array, format: PosterSourceFormat): Promise<ProcessedPoster> {
  try {
    const meta = await sharp(input, INPUT_OPTIONS).metadata();
    if (!meta.width || !meta.height) throw new PosterUploadError("UNREADABLE");
    // The library must agree with what the first bytes said.
    if (meta.format !== format || !(POSTER_ALLOWED_FORMATS as readonly string[]).includes(meta.format)) {
      throw new PosterUploadError("UNSUPPORTED_TYPE");
    }
    if ((meta.pages ?? 1) > 1) throw new PosterUploadError("UNSUPPORTED_TYPE"); // animated

    // Orientations 5 to 8 turn the picture on its side: the size that counts is the one people will see.
    const turned = (meta.orientation ?? 1) >= 5 && (meta.orientation ?? 1) <= 8;
    const width = turned ? meta.height : meta.width;
    const height = turned ? meta.width : meta.height;

    if (width > POSTER_MAX_SIDE || height > POSTER_MAX_SIDE || width * height > POSTER_MAX_PIXELS) {
      throw new PosterUploadError("DIMENSIONS_TOO_LARGE");
    }
    if (width < POSTER_MIN_WIDTH || height < POSTER_MIN_HEIGHT) throw new PosterUploadError("TOO_SMALL");

    const sizes = variantSizes(width, height);
    // One after the other (not together), so a single upload never holds two decoded pictures in memory at once.
    const large = await encode(input, sizes.large.width, sizes.large.height, POSTER_WEBP_QUALITY_LARGE);
    const small = await encode(input, POSTER_SMALL_WIDTH, POSTER_SMALL_HEIGHT, POSTER_WEBP_QUALITY_SMALL);
    return { large, small, source: { format, width, height } };
  } catch (error) {
    throw toPosterError(error);
  }
}

// --- The gate, and the public entry point -----------------------------------------------------------------------

/** A gate that refuses with BUSY when it is full. The defaults are the production settings; tests pass their own. */
export function createPosterGate(options: { limit?: number; maxQueue?: number } = {}): ConcurrencyGate {
  return createConcurrencyGate({
    limit: options.limit ?? POSTER_MAX_CONCURRENT_PROCESSING,
    maxQueue: options.maxQueue ?? POSTER_MAX_QUEUED_PROCESSING,
    onFull: () => new PosterUploadError("BUSY"),
  });
}

// One gate per server process (kept across hot reloads in development, like the database client).
const globalForGate = globalThis as unknown as { posterImageGate?: ConcurrencyGate };
const sharedGate = (globalForGate.posterImageGate ??= createPosterGate());

/**
 * Builds the converter around a gate. The cheap checks (size, real file type, animation) run first, without
 * taking a slot, so junk is refused at once and never waits in line behind real work.
 */
export function createPosterImageProcessor({ gate }: { gate: ConcurrencyGate }) {
  return async function processPosterImage(input: Uint8Array): Promise<ProcessedPoster> {
    if (input.byteLength === 0) throw new PosterUploadError("UNREADABLE");
    if (input.byteLength > POSTER_MAX_UPLOAD_BYTES) throw new PosterUploadError("TOO_LARGE");

    const format = sniffFormat(input);
    if (!format) throw new PosterUploadError("UNSUPPORTED_TYPE");
    if ((format === "png" && isAnimatedPng(input)) || (format === "webp" && isAnimatedWebp(input))) {
      throw new PosterUploadError("UNSUPPORTED_TYPE");
    }

    return gate.run(() => convert(input, format));
  };
}

/**
 * Turns an uploaded JPEG, PNG or WebP into the two WebP files a poster is made of. The result is always a
 * centered 16:9 crop, the right way up, in sRGB, with transparency flattened onto white and all metadata
 * (camera, location, copyright, embedded text) left out. Throws a PosterUploadError with a code, nothing more.
 */
export const processPosterImage = createPosterImageProcessor({ gate: sharedGate });
