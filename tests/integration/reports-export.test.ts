import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, insertActiveRegistration, resetRegistrationData, type World } from "../support/registration-fixtures";

// The CSV export route, with only the session lookup replaced (a real sign-in cookie needs a request context). The route, the
// authorization checks, the report queries, Prisma and PostgreSQL below it are real.
const session = vi.hoisted(() => ({ current: null as { id: string; role: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const { GET } = await import("@/app/api/admin/reports/export/route");

let w: World;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
  // s1 and s2 are registered in secA (course C-1), s2 also in secC (course C-2); s3 has a cancelled registration.
  await insertActiveRegistration({ studentId: w.s1, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
  await insertActiveRegistration({ studentId: w.s2, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
  await insertActiveRegistration({ studentId: w.s2, sectionId: w.secC, courseId: w.c2, termId: w.t1 });
  await insertActiveRegistration({ studentId: w.bbu, sectionId: w.secB, courseId: w.c1, termId: w.t1 });
  session.current = { id: w.admin, role: "ADMIN", mustChangePassword: false };
});

const call = (search: string) => GET(new Request(`http://localhost/api/admin/reports/export?${search}`));
const lines = async (response: Response) => (await response.text()).replace(/^﻿/, "").split("\r\n").filter(Boolean);

describe("who may download", () => {
  it("a signed-out visitor gets 401 and no file", async () => {
    session.current = null;
    const res = await call(`report=sections&term=${w.t1}`);
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("");
  });

  it("a student gets 403, whatever they ask for", async () => {
    session.current = { id: w.s1, role: "STUDENT", mustChangePassword: false };
    for (const report of ["sections", "courses", "trend"]) expect((await call(`report=${report}&term=all`)).status).toBe(403);
  });

  it("an administrator with a temporary password gets 403", async () => {
    session.current = { id: w.admin, role: "ADMIN", mustChangePassword: true };
    expect((await call("report=sections")).status).toBe(403);
  });

  it("a session that still says ADMIN, but whose account is no longer an administrator in the database, gets 403 (the data layer checks again)", async () => {
    session.current = { id: w.s1, role: "ADMIN", mustChangePassword: false };
    const res = await call(`report=courses&term=${w.t1}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toBe("");
  });

  it("an unknown or missing report name is a 400", async () => {
    expect((await call("report=students")).status).toBe(400);
    expect((await call("report=")).status).toBe(400);
    expect((await call("term=all")).status).toBe(400);
    expect((await call("report=sections%3B%20DROP%20TABLE%20section")).status).toBe(400);
  });
});

describe("the files", () => {
  it("are UTF-8 CSV attachments that are never cached, with a Cambodia-dated name", async () => {
    for (const report of ["sections", "courses", "trend"]) {
      const res = await call(`report=${report}&term=${w.t1}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
      expect(res.headers.get("Content-Disposition")).toMatch(new RegExp(`^attachment; filename="report-${report}-\\d{4}-\\d{2}-\\d{2}\\.csv"$`));
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      // Response.text() strips the byte order mark, so look at the raw bytes: EF BB BF.
      expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    }
  });

  it("sections: one line per published section of the term, with seats and registered counts", async () => {
    const rows = await lines(await call(`report=sections&term=${w.t1}`));
    expect(rows[0]).toBe("Term,Course code,Course title,Section,Seats,Registered,Registered (selected students),Seats left,Seats used (%),Status,Has weekly schedule");
    // T-1 has secA (cap 2, 2 registered: full), secB (cap 30, 1), secC (cap 30, 1): a draft and a cancelled section are not listed.
    expect(rows.slice(1)).toEqual([
      "T-1,C-1,Course C-1,A,2,2,2,0,100,FULL,no",
      "T-1,C-1,Course C-1,B,30,1,1,29,3.3,AVAILABLE,no",
      "T-1,C-2,Course C-2,A,30,1,1,29,3.3,AVAILABLE,no",
    ]);
  });

  it("sections: the student-type filter narrows 'selected students' but not the seats taken, and the flag filter applies", async () => {
    const rows = (await lines(await call(`report=sections&term=${w.t1}&type=BBU`))).slice(1);
    expect(rows[0]).toBe("T-1,C-1,Course C-1,A,2,2,0,0,100,FULL,no"); // secA: two registered, none of them BBU
    expect(rows[1]).toBe("T-1,C-1,Course C-1,B,30,1,1,29,3.3,AVAILABLE,no"); // secB: the one registered is the BBU student
    const full = (await lines(await call(`report=sections&term=${w.t1}&flag=FULL`))).slice(1);
    expect(full).toEqual(["T-1,C-1,Course C-1,A,2,2,2,0,100,FULL,no"]);
  });

  it("courses: seats, registrations and the BBU / External split", async () => {
    const rows = await lines(await call(`report=courses&term=${w.t1}`));
    expect(rows[0]).toBe("Course code,Course title,Sections,Seats,Registered,Seats used (%),Cancelled,BBU,External");
    expect(rows.slice(1)).toEqual(["C-1,Course C-1,2,32,3,9.3,0,1,2", "C-2,Course C-2,1,30,1,3.3,0,0,1"]);
  });

  it("trend: a point per day, running total last", async () => {
    const rows = await lines(await call(`report=trend&term=${w.t1}`));
    expect(rows[0]).toBe("Period start,Period,New registrations,Cancellations,Active in total");
    const last = rows.at(-1)!.split(",");
    expect(last[1]).toBe("day");
    expect(last[4]).toBe("4"); // four active registrations in total
    expect(rows.slice(1).reduce((sum, r) => sum + Number(r.split(",")[2]), 0)).toBe(4);
  });

  it("all terms includes every term's sections", async () => {
    const rows = (await lines(await call("report=sections&term=all"))).slice(1);
    expect(rows.length).toBe(5); // 3 in T-1, plus the published sections of the future and closed terms
    expect(rows.some((r) => r.startsWith("T-FUTURE,"))).toBe(true);
    expect(rows.some((r) => r.startsWith("T-CLOSED,"))).toBe(true);
  });
});

describe("privacy and safety", () => {
  it("no file contains a student's name, email or ID", async () => {
    for (const report of ["sections", "courses", "trend"]) {
      const text = await (await call(`report=${report}&term=all`)).text();
      expect(text).not.toMatch(/@example\.com/);
      expect(text).not.toMatch(/Student s\d|BBU bbu1|pending1|s1@|s2@/);
    }
  });

  it("filter values that look like SQL are plain text: they change nothing and match nothing", async () => {
    const evil = encodeURIComponent("'; DROP TABLE registration; --");
    const res = await call(`report=sections&term=${w.t1}&department=${evil}&course=${evil}`);
    expect(res.status).toBe(200);
    expect(await lines(res)).toHaveLength(1); // the header only
    expect(await prisma.registration.count()).toBe(4);
  });

  it("an export never changes any data", async () => {
    const before = { r: await prisma.registration.count(), s: await prisma.section.count(), u: await prisma.user.count() };
    for (const report of ["sections", "courses", "trend"]) await call(`report=${report}&term=all`);
    expect({ r: await prisma.registration.count(), s: await prisma.section.count(), u: await prisma.user.count() }).toEqual(before);
  });
});
