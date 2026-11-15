import { describe, expect, it, vi } from "vitest";
import {
  POSTER_UPLOAD_ENDPOINT,
  POSTER_UPLOAD_FAILURES,
  checkPosterFile,
  uploadPosterFile,
} from "@/features/catalog/poster-upload/client";
import { POSTER_MAX_UPLOAD_BYTES } from "@/features/catalog/poster-upload/limits";

const ID = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11";
const MIB = 1024 * 1024;

const picture = (type = "image/png", size = 1000, name = "poster.png") => new File([new Uint8Array(size)], name, { type });
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const okReply = () => reply(201, { ok: true, data: { uploadId: ID, largeUrl: "x", smallUrl: "y", width: 1280, height: 720 } });
const fakeFetch = (answer: () => Response | Promise<Response>) => vi.fn<typeof fetch>(() => Promise.resolve(answer()));

describe("checkPosterFile (the quick check before anything is sent)", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])("accepts %s", (type) => {
    expect(checkPosterFile({ type, size: 1000 })).toBeNull();
  });

  it.each(["image/gif", "image/svg+xml", "image/avif", "image/heic", "application/pdf", "text/plain", "video/mp4"])("refuses %s", (type) => {
    expect(checkPosterFile({ type, size: 1000 })).toBe("UNSUPPORTED_TYPE");
  });

  it("accepts exactly 3 MiB and refuses one byte more", () => {
    expect(POSTER_MAX_UPLOAD_BYTES).toBe(3 * MIB);
    expect(checkPosterFile({ type: "image/png", size: 3 * MIB })).toBeNull();
    expect(checkPosterFile({ type: "image/png", size: 3 * MIB + 1 })).toBe("TOO_LARGE");
  });

  it("refuses an empty file", () => {
    expect(checkPosterFile({ type: "image/png", size: 0 })).toBe("UNREADABLE");
  });

  it("falls back to the file name's ending only when the browser gives no type", () => {
    expect(checkPosterFile({ type: "", size: 10, name: "Photo.JPG" })).toBeNull();
    expect(checkPosterFile({ type: "", size: 10, name: "a.webp" })).toBeNull();
    expect(checkPosterFile({ type: "", size: 10, name: "a.gif" })).toBe("UNSUPPORTED_TYPE");
    expect(checkPosterFile({ type: "", size: 10 })).toBe("UNSUPPORTED_TYPE");
    // A real type wins over a misleading name.
    expect(checkPosterFile({ type: "image/gif", size: 10, name: "a.png" })).toBe("UNSUPPORTED_TYPE");
  });

  it("the type is judged before the size", () => {
    expect(checkPosterFile({ type: "image/gif", size: 10 * MIB })).toBe("UNSUPPORTED_TYPE");
  });
});

describe("uploadPosterFile", () => {
  it("sends the original file to the upload route, and nothing else about it", async () => {
    const file = picture("image/jpeg", 2048, "holiday.jpg");
    const fetchImpl = fakeFetch(okReply);
    await uploadPosterFile(file, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(POSTER_UPLOAD_ENDPOINT);
    expect(POSTER_UPLOAD_ENDPOINT).toBe("/api/admin/course-posters");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(file); // the original bytes: no resizing, no re-encoding in the browser
    // Only the type travels as a header: no owner, no size or dimensions of the image, no name.
    expect(init?.headers).toEqual({ "content-type": "image/jpeg" });
    expect(init?.credentials).toBe("same-origin");
  });

  it("a successful upload returns the upload id", async () => {
    expect(await uploadPosterFile(picture(), fakeFetch(okReply))).toEqual({ ok: true, uploadId: ID });
  });

  it("an unsupported type or a too-large file is refused without sending anything", async () => {
    const fetchImpl = fakeFetch(okReply);
    expect(await uploadPosterFile(picture("image/gif"), fetchImpl)).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
    expect(await uploadPosterFile(picture("image/png", 3 * MIB + 1), fetchImpl)).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [413, "TOO_LARGE"],
    [415, "UNSUPPORTED_TYPE"],
    [422, "UNREADABLE"],
    [422, "TOO_SMALL"],
    [422, "DIMENSIONS_TOO_LARGE"],
    [503, "BUSY"],
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [500, "UNKNOWN"],
  ])("the server's answer %i %s comes back as that code", async (status, code) => {
    expect(await uploadPosterFile(picture(), fakeFetch(() => reply(status, { ok: false, error: { code } })))).toEqual({ ok: false, code });
  });

  it("a code this screen does not know becomes UNKNOWN (and is never shown as it is)", async () => {
    expect(await uploadPosterFile(picture(), fakeFetch(() => reply(400, { ok: false, error: { code: "SOMETHING_NEW" } })))).toEqual({ ok: false, code: "UNKNOWN" });
  });

  it("no answer at all is NETWORK", async () => {
    const down = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await uploadPosterFile(picture(), down)).toEqual({ ok: false, code: "NETWORK" });
  });

  it("an answer that is not JSON is UNKNOWN", async () => {
    expect(await uploadPosterFile(picture(), fakeFetch(() => new Response("<html>oops</html>", { status: 502 })))).toEqual({ ok: false, code: "UNKNOWN" });
  });

  it("a 'success' without a real upload id is not trusted", async () => {
    for (const body of [{ ok: true, data: {} }, { ok: true, data: { uploadId: "not-a-uuid" } }, { ok: true }, null, []]) {
      expect(await uploadPosterFile(picture(), fakeFetch(() => reply(201, body)))).toEqual({ ok: false, code: "UNKNOWN" });
    }
  });

  it("an error status is never a success, even if the body says ok", async () => {
    expect(await uploadPosterFile(picture(), fakeFetch(() => reply(500, { ok: true, data: { uploadId: ID } })))).toEqual({ ok: false, code: "UNKNOWN" });
  });

  it("every failure code is one the screen can explain", () => {
    expect([...POSTER_UPLOAD_FAILURES].sort()).toEqual(
      ["BUSY", "DIMENSIONS_TOO_LARGE", "FORBIDDEN", "NETWORK", "TOO_LARGE", "TOO_SMALL", "UNAUTHENTICATED", "UNKNOWN", "UNREADABLE", "UNSUPPORTED_TYPE"].sort(),
    );
  });
});
