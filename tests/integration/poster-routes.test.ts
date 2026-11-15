import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCourse, updateCourse } from "@/features/catalog/courses";
import type { ConcurrencyGate } from "@/features/catalog/poster-upload/concurrency-gate";
import { isUuid } from "@/features/catalog/poster-upload/http";
import { POSTER_MAX_UPLOAD_BYTES } from "@/features/catalog/poster-upload/limits";
import { createPosterUpload } from "@/features/catalog/poster-upload/posters";
import { processPosterImage } from "@/features/catalog/poster-upload/process-image";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validCourse } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  FAKE_JPEG,
  SVG_FILE,
  makeAnimatedWebp,
  makeGif,
  makeJpeg,
  makeNoisyJpeg,
  makePng,
  makeTiff,
  makeWebp,
  metadataOf,
} from "../support/poster-fixtures";

// The two poster routes, called as functions with real Request objects, against the real eduschedule_test database.
// Only the session lookup is replaced (a real sign-in cookie needs a browser): the routes, the authorization checks,
// the image converter, the data layer, Prisma and PostgreSQL below them are all real.

const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const { POST } = await import("@/app/api/admin/course-posters/route");
const { GET } = await import("@/app/api/course-posters/[id]/[variant]/route");

const BASE = "http://localhost:3000";
const MIB = 1024 * 1024;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables(); // also empties the uploads table
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
  await createAdminUser("admin-pending", { mustChangePassword: true });
  await createExternalStudent("student-1");
  await createExternalStudent("student-pending");
  await prisma.user.update({ where: { id: "student-pending" }, data: { mustChangePassword: true } });
  signIn("admin-1");
});

// --- helpers -------------------------------------------------------------------------------------------------------

function signIn(id: string | null, mustChangePassword = false) {
  session.current = id ? { id, mustChangePassword } : null;
}

/** A request body from bytes. (A copy, so its type is the plain one a Request accepts.) */
const bodyOf = (bytes: Uint8Array) => new Uint8Array(bytes);

function uploadRequest(body: BodyInit | null, headers: Record<string, string> = {}, url = `${BASE}/api/admin/course-posters`) {
  return new Request(url, { method: "POST", body, headers: { origin: BASE, "content-type": "image/png", ...headers } });
}

interface Reply {
  res: Response;
  json: { ok: boolean; data?: Record<string, unknown>; error?: { code: string } };
}

async function upload(body: BodyInit | null, headers: Record<string, string> = {}, url?: string): Promise<Reply> {
  const res = await POST(uploadRequest(body, headers, url));
  return { res, json: (await res.json()) as Reply["json"] };
}

const download = (id: string, variant: string) =>
  GET(new Request(`${BASE}/api/course-posters/${id}/${variant}`), { params: Promise.resolve({ id, variant }) });

const uploadCount = () => prisma.coursePosterUpload.count();

/** The reply was a refusal that says a code and nothing else, and nothing was stored. */
async function expectRefused(reply: Reply, status: number, code: string) {
  expect(reply.res.status).toBe(status);
  expect(reply.json).toEqual({ ok: false, error: { code } });
  expect(reply.res.headers.get("cache-control")).toBe("no-store");
  expect(await uploadCount()).toBe(0);
}

/** A real converted upload, stored directly through the data layer. */
async function seedUpload(admin = "admin-1") {
  const processed = await processPosterImage(await makePng(1600, 900));
  const { id } = await createPosterUpload(admin, processed);
  return { id, processed };
}

const course = (code: string, extra: Record<string, unknown> = {}) => ({ ...validCourse, code, ...extra });

// =====================================================================================================================
// POST /api/admin/course-posters
// =====================================================================================================================

describe("POST: an administrator uploads a picture", () => {
  it("replies 201 with the id, both addresses and the converted size, and stores both WebP variants", async () => {
    const { res, json } = await upload(bodyOf(await makePng(1600, 900)));
    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(json.ok).toBe(true);
    expect(Object.keys(json.data ?? {}).sort()).toEqual(["height", "largeUrl", "smallUrl", "uploadId", "width"]);

    const id = json.data?.uploadId as string;
    expect(isUuid(id)).toBe(true);
    expect(json.data?.largeUrl).toBe(`/api/course-posters/${id}/large`);
    expect(json.data?.smallUrl).toBe(`/api/course-posters/${id}/small`);
    expect([json.data?.width, json.data?.height]).toEqual([1280, 720]);

    const row = await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id } });
    const large = await metadataOf(row.largeBytes);
    const small = await metadataOf(row.smallBytes);
    expect([large.format, large.width, large.height]).toEqual(["webp", 1280, 720]);
    expect([small.format, small.width, small.height]).toEqual(["webp", 640, 360]);
    expect(await uploadCount()).toBe(1);
  });

  it("reports the real converted size: a small picture is not enlarged", async () => {
    const { json } = await upload(bodyOf(await makePng(700, 400)));
    expect([json.data?.width, json.data?.height]).toEqual([700, 394]);
  });

  it("accepts a JPEG and a WebP as well as a PNG", async () => {
    expect((await upload(bodyOf(await makeJpeg(1280, 720)), { "content-type": "image/jpeg" })).res.status).toBe(201);
    expect((await upload(bodyOf(await makeWebp(1280, 720)), { "content-type": "image/webp" })).res.status).toBe(201);
    expect(await uploadCount()).toBe(2);
  });

  it("the owner is the signed-in administrator, whoever the request claims to be", async () => {
    signIn("admin-2");
    const { res, json } = await upload(
      bodyOf(await makePng(800, 450)),
      { "x-uploaded-by": "admin-1", "x-user-id": "admin-1", "x-role": "ADMIN" },
      `${BASE}/api/admin/course-posters?uploadedById=admin-1&userId=admin-1&role=ADMIN`,
    );
    expect(res.status).toBe(201);
    const row = await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id: json.data?.uploadId as string } });
    expect(row.uploadedById).toBe("admin-2");
  });

  it("judges the file by its bytes, not by the Content-Type it claims", async () => {
    expect((await upload(bodyOf(await makePng(800, 450)), { "content-type": "text/plain" })).res.status).toBe(201);
    expect((await upload(bodyOf(Buffer.from("just some words")), { "content-type": "image/png" })).res.status).toBe(415);
    expect(await uploadCount()).toBe(1);
  });

  it("a request with no Origin header is accepted when the user is signed in (it is not a cross-site browser request)", async () => {
    const req = new Request(`${BASE}/api/admin/course-posters`, { method: "POST", body: bodyOf(await makePng(800, 450)) });
    expect((await POST(req)).status).toBe(201);
  });

  it("the picture can be fetched at the address the reply gave", async () => {
    const { json } = await upload(bodyOf(await makePng(1600, 900)));
    const res = await GET(new Request(`${BASE}${json.data?.largeUrl as string}`), {
      params: Promise.resolve({ id: json.data?.uploadId as string, variant: "large" }),
    });
    expect(res.status).toBe(200);
    expect((await metadataOf(new Uint8Array(await res.arrayBuffer()))).format).toBe("webp");
  });
});

describe("POST: who may upload", () => {
  it("no session: 401", async () => {
    signIn(null);
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 401, "UNAUTHENTICATED");
  });

  it("a student: 403", async () => {
    signIn("student-1");
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 403, "FORBIDDEN");
  });

  it("an administrator who still has a temporary password: 403, whether the session says so or only the database does", async () => {
    signIn("admin-pending", true);
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 403, "FORBIDDEN");
    signIn("admin-pending", false); // the session object claims it is fine; the database knows better
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 403, "FORBIDDEN");
  });

  it("a session for a user who does not exist (any more): 403", async () => {
    signIn("ghost");
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 403, "FORBIDDEN");
  });

  it("the role is read from the database: a user who is no longer an administrator is refused", async () => {
    await prisma.user.update({ where: { id: "admin-2" }, data: { role: "STUDENT", studentType: "EXTERNAL" } });
    signIn("admin-2");
    await expectRefused(await upload(bodyOf(await makePng(800, 450))), 403, "FORBIDDEN");
  });
});

describe("POST: requests from another website", () => {
  it.each([
    ["another origin", { origin: "http://evil.example" }],
    ["another port", { origin: "http://localhost:3001" }],
    ["the opaque origin 'null'", { origin: "null" }],
    ["Fetch Metadata that says cross-site", { "sec-fetch-site": "cross-site" }],
    ["a matching Origin but cross-site Fetch Metadata", { origin: BASE, "sec-fetch-site": "cross-site" }],
  ])("are refused with 403: %s", async (_label, headers) => {
    await expectRefused(await upload(bodyOf(await makePng(800, 450)), headers), 403, "FORBIDDEN");
  });

  it("a same-origin request with Fetch Metadata 'same-origin' is fine", async () => {
    expect((await upload(bodyOf(await makePng(800, 450)), { "sec-fetch-site": "same-origin" })).res.status).toBe(201);
  });
});

describe("POST: files that are refused", () => {
  const png = (w: number, h: number) => makePng(w, h);

  it.each<[string, () => Promise<Uint8Array> | Uint8Array, number, string]>([
    ["an SVG", () => SVG_FILE, 415, "UNSUPPORTED_TYPE"],
    ["a GIF", () => makeGif(800, 450), 415, "UNSUPPORTED_TYPE"],
    ["a TIFF", () => makeTiff(800, 450), 415, "UNSUPPORTED_TYPE"],
    ["an animated WebP", () => makeAnimatedWebp(), 415, "UNSUPPORTED_TYPE"],
    ["plain text", () => Buffer.from("this is not a picture"), 415, "UNSUPPORTED_TYPE"],
    ["HTML", () => Buffer.from("<html><script>alert(1)</script></html>"), 415, "UNSUPPORTED_TYPE"],
    ["a JPEG cut off partway", async () => (await makeNoisyJpeg(1200, 700)).subarray(0, 4000), 422, "UNREADABLE"],
    ["noise behind a JPEG header", () => FAKE_JPEG, 422, "UNREADABLE"],
    ["a picture one pixel too narrow (639 x 360)", () => png(639, 360), 422, "TOO_SMALL"],
    ["a picture one pixel too short (640 x 359)", () => png(640, 359), 422, "TOO_SMALL"],
    ["a picture over 8000 pixels wide (8001 x 1000)", () => png(8001, 1000), 422, "DIMENSIONS_TOO_LARGE"],
    ["a picture over 25 megapixels (5001 x 5000)", () => png(5001, 5000), 422, "DIMENSIONS_TOO_LARGE"],
  ])("%s", async (_label, make, status, code) => {
    await expectRefused(await upload(bodyOf(await make())), status, code);
  });

  it("an empty body, and no body at all: 422", async () => {
    await expectRefused(await upload(bodyOf(new Uint8Array(0))), 422, "UNREADABLE");
    await expectRefused(await upload(null), 422, "UNREADABLE");
  });

  it("a refusal is only ever a code: no message, no details", async () => {
    const res = await POST(uploadRequest(bodyOf(Buffer.from("nope")))); // called directly: the helper would already have read the body
    const text = await res.text();
    expect(text).toBe('{"ok":false,"error":{"code":"UNSUPPORTED_TYPE"}}');
  });
});

describe("POST: size limit (3 MiB)", () => {
  it("one byte over, with no Content-Length header at all: 413", async () => {
    const req = uploadRequest(bodyOf(Buffer.alloc(POSTER_MAX_UPLOAD_BYTES + 1)));
    expect(req.headers.get("content-length")).toBeNull();
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ ok: false, error: { code: "TOO_LARGE" } });
    expect(await uploadCount()).toBe(0);
  });

  it("a Content-Length that says the body is too big: 413 (even though the real body is small)", async () => {
    await expectRefused(
      await upload(bodyOf(await makePng(800, 450)), { "content-length": String(POSTER_MAX_UPLOAD_BYTES + 1) }),
      413,
      "TOO_LARGE",
    );
  });

  it("a Content-Length that is too small does not help: the bytes that really arrive are counted", async () => {
    await expectRefused(await upload(bodyOf(Buffer.alloc(POSTER_MAX_UPLOAD_BYTES + 1)), { "content-length": "10" }), 413, "TOO_LARGE");
  });

  it("exactly 3 MiB is not refused for its size (it is then judged as a file)", async () => {
    await expectRefused(await upload(bodyOf(Buffer.alloc(POSTER_MAX_UPLOAD_BYTES))), 415, "UNSUPPORTED_TYPE");
  });

  it("a big but valid picture under the limit is accepted", async () => {
    const big = await makeNoisyJpeg(2400, 1350);
    expect(big.length).toBeLessThan(POSTER_MAX_UPLOAD_BYTES);
    expect(big.length).toBeGreaterThan(MIB); // genuinely large, still allowed
    expect((await upload(bodyOf(big), { "content-type": "image/jpeg" })).res.status).toBe(201);
  });
});

describe("POST: when the converter is busy", () => {
  it("replies 503 and stores nothing, and works again once the converter is free", async () => {
    const gate = (globalThis as { posterImageGate?: ConcurrencyGate }).posterImageGate;
    expect(gate).toBeDefined();

    // Fill the real gate: 2 conversions running and 4 waiting is everything it takes.
    const releases: Array<() => void> = [];
    const blockers = Array.from({ length: 6 }, () => new Promise<void>((resolve) => releases.push(resolve)));
    const holders = blockers.map((blocker) => gate!.run(() => blocker));
    try {
      await expectRefused(await upload(bodyOf(await makePng(800, 450))), 503, "BUSY");
    } finally {
      releases.forEach((release) => release());
      await Promise.all(holders);
    }

    expect((await upload(bodyOf(await makePng(800, 450)))).res.status).toBe(201);
  });
});

// =====================================================================================================================
// GET /api/course-posters/[id]/[variant]
// =====================================================================================================================

describe("GET: serving a picture", () => {
  it("an administrator can read an upload that is not saved yet, both variants, as WebP", async () => {
    const { id, processed } = await seedUpload();
    for (const [variant, expected] of [
      ["large", processed.large],
      ["small", processed.small],
    ] as const) {
      const res = await download(id, variant);
      expect(res.status).toBe(200);
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.equals(expected.bytes)).toBe(true);
      const meta = await metadataOf(bytes);
      expect([meta.format, meta.width, meta.height]).toEqual(["webp", expected.width, expected.height]);
    }
  });

  it("an administrator can read an upload that a course uses", async () => {
    const { id } = await seedUpload();
    await createCourse("admin-1", course("A-1", { posterUploadId: id }));
    expect((await download(id, "large")).status).toBe(200);
    // Any administrator, not only the one who uploaded it.
    signIn("admin-2");
    expect((await download(id, "small")).status).toBe(200);
  });

  it("a student can read an upload that a course uses", async () => {
    const { id } = await seedUpload();
    await createCourse("admin-1", course("A-1", { posterUploadId: id }));
    signIn("student-1");
    for (const variant of ["large", "small"]) {
      const res = await download(id, variant);
      expect(res.status).toBe(200);
      expect((await metadataOf(new Uint8Array(await res.arrayBuffer()))).format).toBe("webp");
    }
  });

  it("a student cannot read an upload that no course uses: 404, and no hint that it exists", async () => {
    const { id } = await seedUpload();
    signIn("student-1");
    for (const variant of ["large", "small"]) {
      const res = await download(id, variant);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
    }
    // The reply is the same as for an id that does not exist at all.
    const missing = await download("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "large");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("the headers: image/webp, the real Content-Length, and private one-hour caching", async () => {
    const { id } = await seedUpload();
    const res = await download(id, "large");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600, immutable");
    const bytes = await res.arrayBuffer();
    expect(res.headers.get("content-length")).toBe(String(bytes.byteLength));
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  it("the small variant has its own, smaller Content-Length", async () => {
    const { id } = await seedUpload();
    const large = Number((await download(id, "large")).headers.get("content-length"));
    const small = Number((await download(id, "small")).headers.get("content-length"));
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThanOrEqual(large);
  });

  it("an upload that was replaced or removed is gone: 404 for everyone", async () => {
    const { id } = await seedUpload();
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: id }));
    await updateCourse("admin-1", created.id, course("A-1", { imageKey: "networking" }));
    expect((await download(id, "large")).status).toBe(404);
    signIn("student-1");
    expect((await download(id, "large")).status).toBe(404);
  });
});

describe("GET: who may read", () => {
  it("no session: 401, as JSON, never the picture", async () => {
    const { id } = await seedUpload();
    signIn(null);
    const res = await download(id, "large");
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("no session: 401 even for an id that is not valid (nothing is revealed before signing in)", async () => {
    signIn(null);
    expect((await download("not-a-uuid", "large")).status).toBe(401);
    expect((await download("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "medium")).status).toBe(401);
  });

  it("a user who still has a temporary password: 403, whether the session says so or only the database does", async () => {
    const { id } = await seedUpload();
    await createCourse("admin-1", course("A-1", { posterUploadId: id })); // so even a claimed picture is refused
    signIn("student-pending", true);
    expect((await download(id, "large")).status).toBe(403);
    signIn("student-pending", false);
    expect((await download(id, "large")).status).toBe(403);
    signIn("admin-pending", false);
    expect((await download(id, "large")).status).toBe(403);
  });

  it("a session for a user who does not exist: 403", async () => {
    const { id } = await seedUpload();
    signIn("ghost");
    expect((await download(id, "large")).status).toBe(403);
  });
});

describe("GET: ids and variants that make no sense", () => {
  it.each([
    ["text", "not-a-uuid"],
    ["a path", "../../etc/passwd"],
    ["an almost-uuid", "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b1"],
    ["a uuid with an extra character", "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b111"],
    ["a very long string", "x".repeat(5000)],
    ["a number", "12345"],
  ])("an id that is %s: 404", async (_label, id) => {
    const res = await download(id, "large");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it.each(["medium", "Large", "SMALL", "full", "thumb", "large/..", ""])("a variant of %j: 404, even for a real upload", async (variant) => {
    const { id } = await seedUpload();
    expect((await download(id, variant)).status).toBe(404);
  });

  it("an id that is well formed but unknown: 404", async () => {
    expect((await download("3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "small")).status).toBe(404);
  });
});
