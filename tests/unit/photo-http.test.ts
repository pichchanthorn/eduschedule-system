import { describe, expect, it, vi } from "vitest";
import { PosterUploadError } from "@/features/catalog/poster-upload/errors";
import { StudentError } from "@/features/students/errors";
import { photoUploadError } from "@/features/students/photo-http";

// What a failed photo upload says to the browser: a typed code and a status, never a message, a path or a stack.

const reply = async (error: unknown) => {
  const response = photoUploadError(error);
  return { status: response.status, body: (await response.json()) as { ok: boolean; error: { code: string } } };
};

describe("photo upload errors", () => {
  it.each([
    ["photoTooLarge", 413, "TOO_LARGE"],
    ["photoUnsupported", 415, "UNSUPPORTED_TYPE"],
    ["photoUnreadable", 422, "UNREADABLE"],
  ])("%s -> %i %s", async (key, status, code) => {
    expect(await reply(new StudentError("VALIDATION", { fieldErrors: { photo: key } }))).toEqual({ status, body: { ok: false, error: { code } } });
  });

  it("maps a refused or missing account to 403 and 404", async () => {
    expect((await reply(new StudentError("FORBIDDEN"))).status).toBe(403);
    expect((await reply(new StudentError("NOT_FOUND"))).status).toBe(404);
  });

  it("maps a too-large or empty body (from the limited reader) to its own code", async () => {
    expect((await reply(new PosterUploadError("TOO_LARGE"))).body.error.code).toBe("TOO_LARGE");
    expect((await reply(new PosterUploadError("UNREADABLE"))).body.error.code).toBe("UNREADABLE");
  });

  it("hides anything unexpected: a 500 with a bare code, and only the error's type is logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = new Error("ENOENT: C:\\secret\\storage\\student-photos\\x.webp");
    const { status, body } = await reply(secret);
    expect(status).toBe(500);
    expect(JSON.stringify(body)).toBe('{"ok":false,"error":{"code":"UNKNOWN"}}');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|storage|ENOENT/);
    log.mockRestore();
  });
});
