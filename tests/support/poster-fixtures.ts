import sharp, { type Color } from "sharp";

// Test images are generated in memory, so no binary files are committed. Solid colours compress to almost nothing,
// which keeps even the very large test pictures far below the 3 MiB upload limit.

export const RED = { r: 220, g: 30, b: 30 } as const;
export const BLUE = { r: 30, g: 60, b: 220 } as const;
export const GREEN = { r: 40, g: 170, b: 70 } as const;

function solid(width: number, height: number, background: Color = GREEN) {
  return sharp({ create: { width, height, channels: 3, background } });
}

export const makeJpeg = (width: number, height: number, background?: Color) =>
  solid(width, height, background).jpeg({ quality: 90 }).toBuffer();

/** Fast PNG settings: these are test fixtures, not output, and very large solid pictures should build quickly. */
export const makePng = (width: number, height: number, background?: Color) =>
  solid(width, height, background).png({ compressionLevel: 1 }).toBuffer();

export const makeWebp = (width: number, height: number, background?: Color) =>
  solid(width, height, background).webp({ quality: 90 }).toBuffer();

/** A PNG with transparency: the colour at the given opacity (0 = fully transparent, 1 = solid). */
export function makePngWithAlpha(width: number, height: number, color: { r: number; g: number; b: number; alpha: number }) {
  return sharp({ create: { width, height, channels: 4, background: color } })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** The stored picture is width x height; the EXIF orientation tag says how to turn it (6 = a quarter turn). */
export const makeJpegWithOrientation = (width: number, height: number, orientation: number) =>
  solid(width, height).jpeg({ quality: 90 }).withMetadata({ orientation }).toBuffer();

/** A JPEG that carries a recognisable piece of text in its EXIF data (to prove it is stripped). */
export const makeJpegWithExifText = (width: number, height: number, text: string) =>
  solid(width, height).jpeg({ quality: 90 }).withExif({ IFD0: { Copyright: text, ImageDescription: text } }).toBuffer();

/** A JPEG in the CMYK colour space (print colours). */
export const makeCmykJpeg = (width: number, height: number) =>
  solid(width, height, { r: 200, g: 60, b: 60 }).toColourspace("cmyk").jpeg({ quality: 90 }).toBuffer();

/**
 * A picture with red margins of `redMargin` pixels on the left and right and blue in the middle (a PNG, so
 * nothing blurs the edges). A centered crop that is narrower than the picture by less than that margin on each
 * side must contain no red at all.
 */
export async function makeSplitPng(width: number, height: number, redMargin: number) {
  const middle = await sharp({ create: { width: width - 2 * redMargin, height, channels: 3, background: BLUE } })
    .png({ compressionLevel: 1 })
    .toBuffer();
  return solid(width, height, RED)
    .composite([{ input: middle, left: redMargin, top: 0 }])
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** The same idea turned on its side: red bands of `redBand` pixels along the top and bottom, blue in between. */
export async function makeBandedPng(width: number, height: number, redBand: number) {
  const middle = await sharp({ create: { width, height: height - 2 * redBand, channels: 3, background: BLUE } })
    .png({ compressionLevel: 1 })
    .toBuffer();
  return solid(width, height, RED)
    .composite([{ input: middle, left: 0, top: redBand }])
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** A noisy JPEG: big enough, and without long runs, that cutting it short really loses picture data. */
export const makeNoisyJpeg = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: { r: 128, g: 128, b: 128 }, noise: { type: "gaussian", mean: 128, sigma: 60 } },
  })
    .jpeg({ quality: 90 })
    .toBuffer();

/** Two frames as one animated WebP. */
export async function makeAnimatedWebp(width = 320, height = 180) {
  const a = await makePng(width, height, RED);
  const b = await makePng(width, height, BLUE);
  return sharp([a, b], { join: { animated: true } })
    .webp({ delay: [100, 100], loop: 0 })
    .toBuffer();
}

// --- Handmade files ---------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Turns a still PNG into an animated one (APNG) by inserting an acTL chunk right after the header chunk. */
export function toApng(png: Uint8Array): Buffer {
  const type = Buffer.from("acTL", "ascii");
  const data = Buffer.alloc(8);
  data.writeUInt32BE(2, 0); // frames
  data.writeUInt32BE(0, 4); // plays: forever
  const chunk = Buffer.alloc(4 + 4 + 8 + 4);
  chunk.writeUInt32BE(8, 0);
  type.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 16);
  const afterHeader = 8 + 25; // signature + the 25 bytes of the IHDR chunk
  return Buffer.concat([Buffer.from(png.subarray(0, afterHeader)), chunk, Buffer.from(png.subarray(afterHeader))]);
}

export const makeGif = (width: number, height: number) => solid(width, height).gif().toBuffer();
export const makeTiff = (width: number, height: number) => solid(width, height).tiff().toBuffer();
export const makeAvif = (width: number, height: number) => solid(width, height).avif({ quality: 30, effort: 0 }).toBuffer();

export const SVG_FILE = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="red"/></svg>',
);

/** The start of a Windows bitmap: the right first bytes, followed by filler. */
export const BMP_FILE = Buffer.concat([Buffer.from("BM", "ascii"), Buffer.alloc(2000)]);

/** The same bytes every run, so a failure can be repeated. */
export function pseudoRandomBytes(length: number, seed = 12345): Buffer {
  const out = Buffer.alloc(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

/** The first bytes of a JPEG followed by noise: it says it is a JPEG, but it is not a picture. */
export const FAKE_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), pseudoRandomBytes(2000)]);

// --- Reading results ----------------------------------------------------------------------------------------------

export async function pixelAt(image: Uint8Array, x: number, y: number) {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return { r: data[i] ?? -1, g: data[i + 1] ?? -1, b: data[i + 2] ?? -1 };
}

export const metadataOf = (image: Uint8Array) => sharp(image).metadata();
