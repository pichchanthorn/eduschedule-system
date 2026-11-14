import { describe, expect, it } from "vitest";
import { PosterUploadError } from "@/features/catalog/poster-upload/errors";
import { POSTER_MAX_UPLOAD_BYTES } from "@/features/catalog/poster-upload/limits";
import { readLimitedBody } from "@/features/catalog/poster-upload/read-limited-body";

const MAX = POSTER_MAX_UPLOAD_BYTES;
const MIB = 1024 * 1024;

/** A stream that delivers these chunks, and records whether it was cancelled. */
function streamOf(chunks: Uint8Array[]) {
  const state = { pulls: 0, cancelled: false };
  let next = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulls++;
      const chunk = chunks[next++];
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { stream, state };
}

/** A stream that produces 1 MiB chunks forever (to show that reading stops by itself). */
function endlessStream() {
  const state = { pulls: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulls++;
      controller.enqueue(new Uint8Array(MIB));
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { stream, state };
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PosterUploadError) return error.code;
    throw error;
  }
  return "no error";
};

describe("readLimitedBody: the limit is enforced on the bytes that arrive", () => {
  it("returns the bytes of a small body, in order", async () => {
    const { stream } = streamOf([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]);
    expect([...(await readLimitedBody(stream, { maxBytes: MAX }))]).toEqual([1, 2, 3, 4, 5]);
  });

  it("accepts a body of exactly the limit", async () => {
    const { stream } = streamOf([new Uint8Array(MAX)]);
    expect((await readLimitedBody(stream, { maxBytes: MAX })).byteLength).toBe(MAX);
  });

  it("accepts exactly the limit even when it arrives in many small chunks", async () => {
    const chunks = Array.from({ length: 3 * 1024 }, () => new Uint8Array(1024));
    const { stream } = streamOf(chunks);
    expect((await readLimitedBody(stream, { maxBytes: MAX })).byteLength).toBe(MAX);
  });

  it("refuses one byte over the limit", async () => {
    const { stream } = streamOf([new Uint8Array(MAX + 1)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("TOO_LARGE");
  });

  it("refuses one byte over the limit when it is the last byte of a later chunk", async () => {
    const { stream } = streamOf([new Uint8Array(MAX), new Uint8Array(1)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("TOO_LARGE");
  });

  it("works with no Content-Length at all (a chunked upload): an endless body is stopped and the stream cancelled", async () => {
    const { stream, state } = endlessStream();
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("TOO_LARGE");
    expect(state.cancelled).toBe(true);
    // 3 MiB is three chunks, the fourth tips it over; the stream may be one chunk ahead. Nowhere near "endless".
    expect(state.pulls).toBeLessThanOrEqual(6);
  });

  it("is not fooled by a Content-Length that is too small (says 10, sends 4 MiB)", async () => {
    const { stream, state } = streamOf([new Uint8Array(4 * MIB)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX, contentLength: "10" }))).toBe("TOO_LARGE");
    expect(state.cancelled).toBe(true);
  });

  it("is not fooled by a numeric Content-Length that is too small", async () => {
    const { stream } = streamOf([new Uint8Array(MAX + 1)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX, contentLength: 5 }))).toBe("TOO_LARGE");
  });

  it("an honest Content-Length over the limit refuses before anything is read, and cancels the stream", async () => {
    const { stream, state } = streamOf([new Uint8Array(10)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX, contentLength: String(MAX + 1) }))).toBe("TOO_LARGE");
    expect(state.pulls).toBe(0);
    expect(state.cancelled).toBe(true);
  });

  it("a Content-Length of exactly the limit is not refused up front", async () => {
    const { stream } = streamOf([new Uint8Array(MAX)]);
    expect((await readLimitedBody(stream, { maxBytes: MAX, contentLength: String(MAX) })).byteLength).toBe(MAX);
  });

  it.each(["abc", "", "-5", "1.5", "1e9", "0x10", " ", "99999999999999999999"])(
    "a Content-Length that is not a plain number (%j) is ignored, and the body is judged by its real size",
    async (header) => {
      const small = streamOf([new Uint8Array([9, 9, 9])]);
      expect((await readLimitedBody(small.stream, { maxBytes: MAX, contentLength: header })).byteLength).toBe(3);
      const big = streamOf([new Uint8Array(MAX + 1)]);
      expect(await codeOf(readLimitedBody(big.stream, { maxBytes: MAX, contentLength: header }))).toBe("TOO_LARGE");
    },
  );

  it("a Content-Length that is null or undefined changes nothing", async () => {
    const a = streamOf([new Uint8Array(5)]);
    expect((await readLimitedBody(a.stream, { maxBytes: MAX, contentLength: null })).byteLength).toBe(5);
    const b = streamOf([new Uint8Array(5)]);
    expect((await readLimitedBody(b.stream, { maxBytes: MAX })).byteLength).toBe(5);
  });
});

describe("readLimitedBody: bodies that are not usable", () => {
  it("an empty body is UNREADABLE", async () => {
    const { stream } = streamOf([]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("UNREADABLE");
  });

  it("a body of empty chunks only is UNREADABLE", async () => {
    const { stream } = streamOf([new Uint8Array(0), new Uint8Array(0)]);
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("UNREADABLE");
  });

  it("no body at all (null or undefined) is UNREADABLE", async () => {
    expect(await codeOf(readLimitedBody(null, { maxBytes: MAX }))).toBe("UNREADABLE");
    expect(await codeOf(readLimitedBody(undefined, { maxBytes: MAX }))).toBe("UNREADABLE");
  });

  it("a stream that fails midway is UNREADABLE, and the original error is not passed on", async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("connection reset at C:\\secret\\path"));
      },
    });
    const error = await readLimitedBody(stream, { maxBytes: MAX }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PosterUploadError);
    expect((error as PosterUploadError).code).toBe("UNREADABLE");
    expect(String(error)).not.toContain("secret");
    expect((error as PosterUploadError).cause).toBeUndefined();
  });

  it("a chunk that is not bytes is UNREADABLE, and the stream is cancelled", async () => {
    const state = { cancelled: false };
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue("not bytes");
      },
      cancel() {
        state.cancelled = true;
      },
    }) as unknown as ReadableStream<Uint8Array>;
    expect(await codeOf(readLimitedBody(stream, { maxBytes: MAX }))).toBe("UNREADABLE");
    expect(state.cancelled).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects an invalid limit (%s) as a programming error", async (maxBytes) => {
    const { stream } = streamOf([new Uint8Array(1)]);
    await expect(readLimitedBody(stream, { maxBytes })).rejects.toBeInstanceOf(RangeError);
  });
});

describe("readLimitedBody: with a real Request", () => {
  it("reads a request body and reports its size", async () => {
    const request = new Request("http://localhost/upload", { method: "POST", body: new Uint8Array([7, 7, 7, 7]) });
    const bytes = await readLimitedBody(request.body, { maxBytes: MAX, contentLength: request.headers.get("content-length") });
    expect([...bytes]).toEqual([7, 7, 7, 7]);
  });

  it("refuses a real request body over the limit", async () => {
    const request = new Request("http://localhost/upload", { method: "POST", body: new Uint8Array(MAX + 1) });
    expect(await codeOf(readLimitedBody(request.body, { maxBytes: MAX, contentLength: request.headers.get("content-length") }))).toBe(
      "TOO_LARGE",
    );
  });
});
