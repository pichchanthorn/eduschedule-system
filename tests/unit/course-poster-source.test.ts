import { describe, expect, it } from "vitest";
import { choosePosterSource } from "@/features/catalog/course-poster-source";

const ID = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11";

describe("choosePosterSource", () => {
  it("uses the uploaded poster when the course has one, with the small picture by default", () => {
    expect(choosePosterSource({ posterUploadId: ID })).toEqual({ kind: "upload", uploadId: ID, src: `/api/course-posters/${ID}/small` });
  });

  it("asks for the large picture only when told to (the detail page)", () => {
    expect(choosePosterSource({ posterUploadId: ID, uploadSize: "large" })).toEqual({
      kind: "upload",
      uploadId: ID,
      src: `/api/course-posters/${ID}/large`,
    });
    expect(choosePosterSource({ posterUploadId: ID, uploadSize: "small" })).toMatchObject({ src: `/api/course-posters/${ID}/small` });
  });

  it("an uploaded poster wins over a built-in key", () => {
    expect(choosePosterSource({ posterUploadId: ID, posterKey: "networking" }).kind).toBe("upload");
  });

  it("uses the built-in poster when there is no upload", () => {
    expect(choosePosterSource({ posterKey: "networking" })).toEqual({ kind: "builtin", key: "networking" });
    expect(choosePosterSource({ posterUploadId: null, posterKey: "accounting" })).toEqual({ kind: "builtin", key: "accounting" });
  });

  it("falls back when there is neither", () => {
    expect(choosePosterSource({})).toEqual({ kind: "fallback" });
    expect(choosePosterSource({ posterUploadId: null, posterKey: null })).toEqual({ kind: "fallback" });
    expect(choosePosterSource({ posterUploadId: undefined, posterKey: undefined })).toEqual({ kind: "fallback" });
  });

  it("ignores an upload id that is not a uuid, and an unknown key, and never builds a path from them", () => {
    for (const bad of ["", "not-a-uuid", "../etc/passwd", `${ID}/large`, `${ID}\n`, 5, {}]) {
      expect(choosePosterSource({ posterUploadId: bad })).toEqual({ kind: "fallback" });
    }
    // A bad upload id lets the built-in poster through, and a bad key lets the fallback through.
    expect(choosePosterSource({ posterUploadId: "nope", posterKey: "networking" })).toEqual({ kind: "builtin", key: "networking" });
    expect(choosePosterSource({ posterKey: "chemistry" })).toEqual({ kind: "fallback" });
    expect(choosePosterSource({ posterKey: "Networking" })).toEqual({ kind: "fallback" });
  });

  it("the address holds nothing but the id and the size", () => {
    const source = choosePosterSource({ posterUploadId: ID, uploadSize: "large" });
    expect(source.kind === "upload" && source.src).toBe(`/api/course-posters/${ID}/large`);
  });
});
