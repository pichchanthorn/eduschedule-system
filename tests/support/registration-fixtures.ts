import type { Clock } from "@/domain/registration";
import { prisma } from "@/server/db";

// Rows are created directly with Prisma (not through the app's own registration functions), so the
// registration tests do not depend on the code they are testing for their setup. Users are inserted
// without password hashing: these tests are about authorization and data, not sign-in.

/** A moment inside term T1's registration window (Cambodia: 10:00 on 5 Jan 2027). */
export const NOW = new Date("2027-01-05T03:00:00.000Z");
/** T1's window: 08:00 on 1 Dec 2026 and 17:00 on 20 Jan 2027 in Phnom Penh. */
export const T1_OPENS = new Date("2026-12-01T01:00:00.000Z");
export const T1_CLOSES = new Date("2027-01-20T10:00:00.000Z");

export const plusMs = (date: Date, ms: number) => new Date(date.getTime() + ms);

/** A clock that always returns the same moment. */
export function fixedClock(moment: Date): Clock {
  return () => new Date(moment.getTime());
}

// --- users --------------------------------------------------------------------------------------------

export async function createAdmin(id = "adm1") {
  return prisma.user.create({
    data: { id, name: "Test Admin", email: `${id}@example.com`, role: "ADMIN", studentType: null },
  });
}

export async function createStudent(
  id: string,
  over: { mustChangePassword?: boolean; bbuVerifiedById?: string } = {},
) {
  if (over.bbuVerifiedById) {
    // A verified BBU student, as admin provisioning creates one.
    return prisma.user.create({
      data: {
        id,
        name: `BBU ${id}`,
        email: `${id}@example.com`,
        role: "STUDENT",
        studentType: "BBU",
        universityStudentId: `BBU-${id}`,
        bbuVerifiedAt: new Date("2026-11-01T00:00:00.000Z"),
        bbuVerifiedById: over.bbuVerifiedById,
        mustChangePassword: over.mustChangePassword ?? false,
      },
    });
  }
  return prisma.user.create({
    data: {
      id,
      name: `Student ${id}`,
      email: `${id}@example.com`,
      role: "STUDENT",
      studentType: "EXTERNAL",
      mustChangePassword: over.mustChangePassword ?? false,
    },
  });
}

/** Many external students at once, for the concurrency tests. */
export async function createStudents(ids: readonly string[]) {
  await prisma.user.createMany({
    data: ids.map((id) => ({
      id,
      name: `Student ${id}`,
      email: `${id}@example.com`,
      role: "STUDENT" as const,
      studentType: "EXTERNAL" as const,
    })),
  });
}

// --- catalog ------------------------------------------------------------------------------------------

export async function createCourse(code: string) {
  return prisma.course.create({ data: { code, titleEn: `Course ${code}`, titleKm: `វគ្គ ${code}`, credits: 3 } });
}

export async function createTerm(code: string, opensAt: Date, closesAt: Date, startDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  return prisma.term.create({
    data: {
      code,
      nameEn: `Term ${code}`,
      startDate: start,
      endDate: new Date(start.getTime() + 100 * 86_400_000),
      registrationOpensAt: opensAt,
      registrationClosesAt: closesAt,
    },
  });
}

export async function createSection(input: {
  courseId: string;
  termId: string;
  sectionCode: string;
  capacity?: number;
  status?: "DRAFT" | "PUBLISHED" | "CANCELLED";
}) {
  const status = input.status ?? "PUBLISHED";
  return prisma.section.create({
    data: {
      courseId: input.courseId,
      termId: input.termId,
      sectionCode: input.sectionCode,
      capacity: input.capacity ?? 30,
      status,
      // A draft has no publish time; a published or cancelled-after-publishing section keeps one.
      publishedAt: status === "DRAFT" ? null : new Date("2026-11-20T00:00:00.000Z"),
    },
  });
}

export async function resetRegistrationData() {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "registration", "section", "term", "course" RESTART IDENTITY CASCADE');
}

// --- a standard world --------------------------------------------------------------------------------

export interface World {
  admin: string;
  /** External students with a normal password. */
  s1: string;
  s2: string;
  s3: string;
  /** A verified BBU student. */
  bbu: string;
  /** A student who still has a temporary password. */
  pending: string;
  c1: string;
  c2: string;
  /** Registration window open at NOW. */
  t1: string;
  /** Registration opens in the future (after NOW). */
  tFuture: string;
  /** Registration closed before NOW. */
  tClosed: string;
  /** c1 in t1, capacity 2. */
  secA: string;
  /** c1 in t1, capacity 30: the same course and term as secA. */
  secB: string;
  /** c2 in t1, capacity 30. */
  secC: string;
  /** c1 in t1, a DRAFT. */
  secDraft: string;
  /** c2 in t1, CANCELLED. */
  secCancelled: string;
  /** c1 in tFuture. */
  secFuture: string;
  /** c1 in tClosed. */
  secClosed: string;
}

export async function buildWorld(): Promise<World> {
  const admin = await createAdmin("adm1");
  await createStudent("s1");
  await createStudent("s2");
  await createStudent("s3");
  await createStudent("bbu1", { bbuVerifiedById: admin.id });
  await createStudent("pending1", { mustChangePassword: true });

  const c1 = await createCourse("C-1");
  const c2 = await createCourse("C-2");
  const t1 = await createTerm("T-1", T1_OPENS, T1_CLOSES, "2027-01-10");
  const tFuture = await createTerm("T-FUTURE", new Date("2027-03-01T01:00:00.000Z"), new Date("2027-04-01T10:00:00.000Z"), "2027-05-01");
  const tClosed = await createTerm("T-CLOSED", new Date("2026-01-01T01:00:00.000Z"), new Date("2026-02-01T10:00:00.000Z"), "2026-03-01");

  const secA = await createSection({ courseId: c1.id, termId: t1.id, sectionCode: "A", capacity: 2 });
  const secB = await createSection({ courseId: c1.id, termId: t1.id, sectionCode: "B" });
  const secC = await createSection({ courseId: c2.id, termId: t1.id, sectionCode: "A" });
  const secDraft = await createSection({ courseId: c1.id, termId: t1.id, sectionCode: "D", status: "DRAFT" });
  const secCancelled = await createSection({ courseId: c2.id, termId: t1.id, sectionCode: "X", status: "CANCELLED" });
  const secFuture = await createSection({ courseId: c1.id, termId: tFuture.id, sectionCode: "A" });
  const secClosed = await createSection({ courseId: c1.id, termId: tClosed.id, sectionCode: "A" });

  return {
    admin: admin.id,
    s1: "s1",
    s2: "s2",
    s3: "s3",
    bbu: "bbu1",
    pending: "pending1",
    c1: c1.id,
    c2: c2.id,
    t1: t1.id,
    tFuture: tFuture.id,
    tClosed: tClosed.id,
    secA: secA.id,
    secB: secB.id,
    secC: secC.id,
    secDraft: secDraft.id,
    secCancelled: secCancelled.id,
    secFuture: secFuture.id,
    secClosed: secClosed.id,
  };
}

/** An ACTIVE registration written straight to the database (not through the code under test). */
export async function insertActiveRegistration(input: {
  studentId: string;
  sectionId: string;
  courseId: string;
  termId: string;
  source?: "STUDENT" | "ADMIN";
  registeredById?: string;
}) {
  const source = input.source ?? "STUDENT";
  return prisma.registration.create({
    data: {
      studentId: input.studentId,
      sectionId: input.sectionId,
      courseId: input.courseId,
      termId: input.termId,
      status: "ACTIVE",
      source,
      registeredById: input.registeredById ?? input.studentId,
      registeredAt: NOW,
    },
  });
}
