import { describe, expect, it } from "vitest";
import { PosterUploadError, type PosterUploadErrorCode } from "@/features/catalog/poster-upload/errors";
import { POSTER_MAX_UPLOAD_BYTES } from "@/features/catalog/poster-upload/limits";
import {
  createPosterGate,
  createPosterImageProcessor,
  processPosterImage,
  type PosterVariant,
} from "@/features/catalog/poster-upload/process-image";
import {
  BLUE,
  BMP_FILE,
  FAKE_JPEG,
  RED,
  SVG_FILE,
  makeAnimatedWebp,
  makeAvif,
  makeBandedPng,
  makeCmykJpeg,
  makeGif,
  makeJpeg,
  makeJpegWithExifText,
  makeJpegWithOrientation,
  makeNoisyJpeg,
  makePng,
  makePngWithAlpha,
  makeSplitPng,
  makeTiff,
  makeWebp,
  metadataOf,
  pixelAt,
  toApng,
} from "../support/poster-fixtures";

/** The error code a conversion fails with, or "no error". */
async function codeOf(input: Uint8Array): Promise<PosterUploadErrorCode | "no error"> {
  try {
    await processPosterImage(input);
  } catch (error) {
    if (error instanceof PosterUploadError) return error.code;
    throw error;
  }
  return "no error";
}

/** The variant is a real, single-frame WebP of exactly the size it reports. */
async function expectWebp(variant: PosterVariant, width: number, height: number) {
  const meta = await metadataOf(variant.bytes);
  expect(meta.format).toBe("webp");
  expect([meta.width, meta.height]).toEqual([width, height]);
  expect([variant.width, variant.height]).toEqual([width, height]);
  expect(meta.pages ?? 1).toBe(1);
  expect(meta.hasAlpha).toBe(false);
  expect(Math.abs(variant.height - (variant.width * 9) / 16)).toBeLessThanOrEqual(1); // 16:9 to within a pixel
  expect(variant.bytes.byteLength).toBeGreaterThan(0);
}

describe("accepted formats", () => {
  it.each([
    ["JPEG", () => makeJpeg(1600, 900)],
    ["PNG", () => makePng(1600, 900)],
    ["WebP", () => makeWebp(1600, 900)],
  ])("%s becomes a large and a small WebP", async (_name, make) => {
    const result = await processPosterImage(await make());
    await expectWebp(result.large, 1280, 720);
    await expectWebp(result.small, 640, 360);
    expect(result.source.width).toBe(1600);
    expect(result.source.height).toBe(900);
  });

  it("reports the real format as the source format", async () => {
    expect((await processPosterImage(await makeJpeg(800, 450))).source.format).toBe("jpeg");
    expect((await processPosterImage(await makePng(800, 450))).source.format).toBe("png");
    expect((await processPosterImage(await makeWebp(800, 450))).source.format).toBe("webp");
  });
});

describe("the 16:9 crop, and never enlarging the large image", () => {
  // [source width, source height, expected large width, expected large height]
  it.each([
    [1600, 900, 1280, 720], // already 16:9, larger than 1280: scaled down
    [2000, 1000, 1280, 720], // 2:1, wider than 16:9: sides cropped
    [1000, 1000, 1000, 563], // square: top and bottom cropped; not enlarged to 1280
    [900, 1600, 900, 506], // portrait
    [3000, 600, 1067, 600], // ultra-wide
    [700, 400, 700, 394],
    [641, 360, 640, 360], // one pixel wider than 16:9 allows
    [640, 360, 640, 360], // the smallest accepted size: large equals small, nothing enlarged
    [1280, 720, 1280, 720], // exactly the large size
    [1281, 720, 1280, 720],
    [4000, 3000, 1280, 720], // a typical camera photo
  ])("a %i x %i picture gives a %i x %i large image and a 640 x 360 small image", async (w, h, largeW, largeH) => {
    const result = await processPosterImage(await makePng(w, h));
    await expectWebp(result.large, largeW, largeH);
    await expectWebp(result.small, 640, 360);
    expect(result.large.width).toBeLessThanOrEqual(w); // never enlarged
    expect(result.large.height).toBeLessThanOrEqual(h);
  });

  it("crops from the centre: red margins narrower than the crop leaves behind are gone", async () => {
    // 2000 x 1000: the 16:9 crop is 1778 wide, so 111 pixels go from each side. The red margins are 105 wide.
    const source = await makeSplitPng(2000, 1000, 105);
    expect((await pixelAt(source, 0, 500)).r).toBeGreaterThan(200); // the fixture really has red at its edge...
    expect((await pixelAt(source, 1000, 500)).b).toBeGreaterThan(200); // ...and blue in the middle
    const result = await processPosterImage(source);
    for (const variant of [result.large, result.small]) {
      for (const x of [0, 1, variant.width - 2, variant.width - 1]) {
        const px = await pixelAt(variant.bytes, x, Math.floor(variant.height / 2));
        expect(px.b, `blue at x=${x}`).toBeGreaterThan(150);
        expect(px.r, `no red at x=${x}`).toBeLessThan(90);
      }
    }
  });

  it("crops the top and bottom of a tall picture from the centre too", async () => {
    // 900 x 1600: the 16:9 crop is 506 tall, so 547 rows go from the top and from the bottom. The red bands are 540 tall.
    const source = await makeBandedPng(900, 1600, 540);
    expect((await pixelAt(source, 450, 0)).r).toBeGreaterThan(200); // the fixture really has red at its top edge
    expect((await pixelAt(source, 450, 800)).b).toBeGreaterThan(200);
    const result = await processPosterImage(source);
    for (const variant of [result.large, result.small]) {
      for (const y of [0, 1, variant.height - 2, variant.height - 1]) {
        const px = await pixelAt(variant.bytes, Math.floor(variant.width / 2), y);
        expect(px.b, `blue at y=${y}`).toBeGreaterThan(150);
        expect(px.r, `no red at y=${y}`).toBeLessThan(90);
      }
    }
  });
});

describe("size limits (all inclusive)", () => {
  it("accepts exactly 640 x 360", async () => {
    expect(await codeOf(await makePng(640, 360))).toBe("no error");
  });

  it.each([
    [639, 360],
    [640, 359],
    [639, 359],
    [100, 100],
    [1, 1],
    [1000, 300],
  ])("refuses %i x %i as too small", async (w, h) => {
    expect(await codeOf(await makePng(w, h))).toBe("TOO_SMALL");
  });

  it("accepts 8000 pixels on the long side", async () => {
    expect(await codeOf(await makePng(8000, 2000))).toBe("no error"); // 16 megapixels
  });

  it.each([
    [8001, 1000],
    [1000, 8001],
    [8001, 8001],
  ])("refuses %i x %i: more than 8000 pixels on a side", async (w, h) => {
    expect(await codeOf(await makePng(w, h))).toBe("DIMENSIONS_TOO_LARGE");
  });

  it("accepts exactly 25 megapixels (5000 x 5000)", { timeout: 90_000 }, async () => {
    const result = await processPosterImage(await makePng(5000, 5000));
    await expectWebp(result.large, 1280, 720);
    expect(result.source.width * result.source.height).toBe(25_000_000);
  });

  it.each([
    [5001, 5000], // 25,005,000
    [8000, 3126], // 25,008,000: within 8000 on each side but over 25 MP
    [7000, 4000], // 28 MP
  ])("refuses %i x %i: more than 25 megapixels", async (w, h) => {
    expect(await codeOf(await makePng(w, h))).toBe("DIMENSIONS_TOO_LARGE");
  });

  it("refuses an upload of one byte over 3 MiB, before looking inside it", async () => {
    expect(await codeOf(Buffer.alloc(POSTER_MAX_UPLOAD_BYTES + 1))).toBe("TOO_LARGE");
  });

  it("does not refuse for size alone at exactly 3 MiB (it is then judged as a file)", async () => {
    // 3 MiB of zeros is not an image: it is refused for its type, not for its size.
    expect(await codeOf(Buffer.alloc(POSTER_MAX_UPLOAD_BYTES))).toBe("UNSUPPORTED_TYPE");
  });
});

describe("the photo's own rotation (EXIF orientation) is applied before the size is judged", () => {
  it("a 360 x 640 picture marked 'turn a quarter' is 640 x 360 once turned, and is accepted", async () => {
    const result = await processPosterImage(await makeJpegWithOrientation(360, 640, 6));
    expect([result.source.width, result.source.height]).toEqual([640, 360]);
    await expectWebp(result.large, 640, 360);
    await expectWebp(result.small, 640, 360);
  });

  it("a 640 x 360 picture marked 'turn a quarter' is 360 x 640 once turned, and is too small", async () => {
    expect(await codeOf(await makeJpegWithOrientation(640, 360, 6))).toBe("TOO_SMALL");
  });

  it.each([5, 6, 7, 8])("orientation %i swaps width and height", async (orientation) => {
    const result = await processPosterImage(await makeJpegWithOrientation(900, 1600, orientation));
    expect([result.source.width, result.source.height]).toEqual([1600, 900]);
  });

  it.each([1, 2, 3, 4])("orientation %i keeps width and height", async (orientation) => {
    const result = await processPosterImage(await makeJpegWithOrientation(1600, 900, orientation));
    expect([result.source.width, result.source.height]).toEqual([1600, 900]);
  });
});

describe("colour: transparency, sRGB, metadata", () => {
  it("a fully transparent PNG becomes white", async () => {
    const result = await processPosterImage(await makePngWithAlpha(800, 450, { r: 0, g: 0, b: 0, alpha: 0 }));
    for (const variant of [result.large, result.small]) {
      const px = await pixelAt(variant.bytes, 10, 10);
      expect(Math.min(px.r, px.g, px.b)).toBeGreaterThanOrEqual(250);
    }
  });

  it("a half-transparent red PNG is blended with white (pink), not left dark", async () => {
    const result = await processPosterImage(await makePngWithAlpha(800, 450, { r: 255, g: 0, b: 0, alpha: 0.5 }));
    const px = await pixelAt(result.large.bytes, 400, 225);
    expect(px.r).toBeGreaterThan(240);
    expect(px.g).toBeGreaterThan(105);
    expect(px.g).toBeLessThan(150);
    expect(px.b).toBeGreaterThan(105);
    expect(px.b).toBeLessThan(150);
  });

  it("the output has no alpha channel", async () => {
    const result = await processPosterImage(await makePngWithAlpha(800, 450, { r: 10, g: 200, b: 10, alpha: 0.3 }));
    expect((await metadataOf(result.large.bytes)).hasAlpha).toBe(false);
    expect((await metadataOf(result.small.bytes)).hasAlpha).toBe(false);
  });

  it("a CMYK JPEG comes out as sRGB with three channels", async () => {
    const source = await makeCmykJpeg(800, 450);
    expect((await metadataOf(source)).space).toBe("cmyk");
    const result = await processPosterImage(source);
    for (const variant of [result.large, result.small]) {
      const meta = await metadataOf(variant.bytes);
      expect(meta.space).toBe("srgb");
      expect(meta.channels).toBe(3);
    }
  });

  it("EXIF text in the upload is not in the output, bytes or metadata", async () => {
    const marker = "TOPSECRET-COPYRIGHT-MARKER";
    const source = await makeJpegWithExifText(800, 450, marker);
    expect(source.includes(marker)).toBe(true); // the fixture really carries it
    const result = await processPosterImage(source);
    for (const variant of [result.large, result.small]) {
      expect(variant.bytes.includes(marker)).toBe(false);
      const meta = await metadataOf(variant.bytes);
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
    }
  });

  it("data appended after a valid JPEG (a 'polyglot') does not survive: the output is a clean WebP", async () => {
    const payload = "<script>alert('appended')</script>";
    const source = Buffer.concat([await makeJpeg(800, 450), Buffer.from(payload)]);
    const result = await processPosterImage(source);
    for (const variant of [result.large, result.small]) {
      expect(variant.bytes.includes("<script>")).toBe(false);
      expect(variant.bytes.includes("appended")).toBe(false);
      // A WebP file says how long it is (RIFF size + the 8 bytes of header): nothing follows.
      expect(variant.bytes.readUInt32LE(4) + 8).toBe(variant.bytes.length);
    }
  });
});

describe("what is refused", () => {
  it.each<[string, () => Promise<Uint8Array> | Uint8Array]>([
    ["an SVG", () => SVG_FILE],
    ["a GIF", () => makeGif(800, 450)],
    ["a TIFF", () => makeTiff(800, 450)],
    ["an AVIF", () => makeAvif(800, 450)],
    ["a BMP", () => BMP_FILE],
    ["plain text", () => Buffer.from("this is not an image at all, just words")],
    ["HTML", () => Buffer.from("<html><body><script>alert(1)</script></body></html>")],
    ["a PDF header", () => Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")],
    ["a Windows program", () => Buffer.concat([Buffer.from("MZ"), Buffer.alloc(1000)])],
  ])("%s is UNSUPPORTED_TYPE", async (_name, make) => {
    expect(await codeOf(await make())).toBe("UNSUPPORTED_TYPE");
  });

  it("a file with a few bytes only is refused, not a crash", async () => {
    expect(await codeOf(Buffer.from([0xff]))).toBe("UNSUPPORTED_TYPE");
    expect(await codeOf(Buffer.from([0xff, 0xd8, 0xff]))).toBe("UNREADABLE");
  });

  it("an empty file is UNREADABLE", async () => {
    expect(await codeOf(new Uint8Array(0))).toBe("UNREADABLE");
  });

  it("an animated WebP is refused", async () => {
    const animated = await makeAnimatedWebp();
    expect((await metadataOf(animated)).pages).toBeGreaterThan(1); // the fixture really is animated
    expect(await codeOf(animated)).toBe("UNSUPPORTED_TYPE");
  });

  it("an animated PNG (APNG) is refused", async () => {
    const still = await makePng(800, 450);
    expect(await codeOf(still)).toBe("no error");
    expect(await codeOf(toApng(still))).toBe("UNSUPPORTED_TYPE");
  });

  it("a JPEG cut off partway through is UNREADABLE", async () => {
    const whole = await makeNoisyJpeg(1200, 700);
    expect(await codeOf(whole)).toBe("no error");
    expect(await codeOf(whole.subarray(0, Math.floor(whole.length / 2)))).toBe("UNREADABLE");
  });

  it("a PNG cut off partway through is UNREADABLE", async () => {
    const whole = await makePng(1000, 600, BLUE);
    expect(await codeOf(whole.subarray(0, 60))).toBe("UNREADABLE");
  });

  it("noise behind a JPEG header is UNREADABLE", async () => {
    expect(await codeOf(FAKE_JPEG)).toBe("UNREADABLE");
  });

  it("the file's declared type is irrelevant: an SVG is refused even though it is only ever judged by its bytes", async () => {
    // Nothing here passes a type: only bytes are accepted by the converter.
    expect(await codeOf(SVG_FILE)).toBe("UNSUPPORTED_TYPE");
  });
});

describe("errors say as little as possible", () => {
  it("a damaged file produces a code only: no library text, no paths", async () => {
    const whole = await makeNoisyJpeg(1200, 700);
    const error = await processPosterImage(whole.subarray(0, 4000)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PosterUploadError);
    const text = String(error);
    expect(text).toBe("PosterUploadError: UNREADABLE");
    expect(text).not.toMatch(/vips|sharp|jpeg|premature|buffer|node_modules|\\|\//i);
    expect((error as PosterUploadError).cause).toBeUndefined();
    // Only the code and the class name are on the error: no detail, no cause, nothing from the library.
    expect(Object.keys(error as object).sort()).toEqual(["code", "name"]);
  });
});

describe("converting at most two at a time", () => {
  it("with two slots and a line of one, a fourth simultaneous upload is refused as BUSY; the other three succeed", async () => {
    const processor = createPosterImageProcessor({ gate: createPosterGate({ limit: 2, maxQueue: 1 }) });
    const image = await makePng(800, 450);
    // The cheap checks run without awaiting, so all four calls reach the gate in this order, at once.
    const results = await Promise.allSettled([processor(image), processor(image), processor(image), processor(image)]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected"]);
    const refused = results[3] as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(PosterUploadError);
    expect((refused.reason as PosterUploadError).code).toBe("BUSY");
  });

  it("the production gate allows two at a time and a line of four: the seventh simultaneous upload is BUSY", async () => {
    const image = await makePng(700, 400);
    const results = await Promise.allSettled(Array.from({ length: 7 }, () => processPosterImage(image)));
    expect(results.slice(0, 6).every((r) => r.status === "fulfilled")).toBe(true);
    const seventh = results[6] as PromiseRejectedResult;
    expect(seventh.status).toBe("rejected");
    expect((seventh.reason as PosterUploadError).code).toBe("BUSY");
  });

  it("junk is refused at once and never takes a slot or a place in the line", async () => {
    const gate = createPosterGate({ limit: 1, maxQueue: 0 });
    const processor = createPosterImageProcessor({ gate });
    const image = await makePng(800, 450);
    const busy = processor(image); // takes the only slot
    // A text file would be BUSY if it waited for the gate; instead it is judged on the spot.
    await expect(processor(Buffer.from("not an image"))).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
    await expect(busy).resolves.toBeDefined();
    expect(gate.active).toBe(0);
  });

  it("a conversion that fails frees its slot for the next one", async () => {
    const gate = createPosterGate({ limit: 1, maxQueue: 0 });
    const processor = createPosterImageProcessor({ gate });
    await expect(processor(await makePng(300, 200))).rejects.toMatchObject({ code: "TOO_SMALL" });
    expect(gate.active).toBe(0);
    await expect(processor(await makePng(800, 450))).resolves.toBeDefined();
  });
});

describe("the two variants", () => {
  it("the small one is smaller in bytes than the large one for a detailed picture", async () => {
    const result = await processPosterImage(await makeNoisyJpeg(2000, 1200));
    expect(result.small.bytes.byteLength).toBeLessThan(result.large.bytes.byteLength);
  });

  it("two different red and blue sources give visibly different outputs (the pixels really come from the source)", async () => {
    const red = await processPosterImage(await makePng(800, 450, RED));
    const blue = await processPosterImage(await makePng(800, 450, BLUE));
    const r = await pixelAt(red.large.bytes, 100, 100);
    const b = await pixelAt(blue.large.bytes, 100, 100);
    expect(r.r).toBeGreaterThan(150);
    expect(b.b).toBeGreaterThan(150);
  });
});
