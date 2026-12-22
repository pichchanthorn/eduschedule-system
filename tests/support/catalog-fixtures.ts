import { prisma } from "@/server/db";

// Users are inserted directly (no password hashing): these tests are about authorization and data,
// not sign-in. The database CHECK constraints on "user" still apply to every row.

export async function createAdminUser(id = "admin-1", overrides: { mustChangePassword?: boolean } = {}) {
  return prisma.user.create({
    data: { id, name: "Test Admin", email: `${id}@example.com`, role: "ADMIN", studentType: null, ...overrides },
  });
}

export async function createExternalStudent(id = "student-1") {
  return prisma.user.create({
    data: { id, name: "Test Student", email: `${id}@example.com`, role: "STUDENT", studentType: "EXTERNAL" },
  });
}

export async function resetCatalogTables() {
  // Child tables first is not needed with CASCADE, but name them all so the intent is explicit.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "course_poster_upload", "section", "classroom", "instructor", "term", "course" RESTART IDENTITY CASCADE');
}

export const validCourse = {
  code: "SAD101",
  titleEn: "Systems Analysis and Design",
  titleKm: null,
  description: null,
  credits: 3,
} as const;

/**
 * A valid term as a form submits it: date-only text, and registration times as Cambodia wall-clock text.
 * 08:00 on 1 Dec 2026 in Phnom Penh is 01:00 UTC; 17:00 on 20 Jan 2027 is 10:00 UTC.
 */
export const validTerm = {
  code: "2027-T1",
  nameEn: "Term 1, 2027",
  nameKm: null,
  startDate: "2027-01-10",
  endDate: "2027-05-30",
  registrationOpensAt: "2026-12-01T08:00",
  registrationClosesAt: "2027-01-20T17:00",
} as const;

// --- Sections ----------------------------------------------------------------------------------
// Rows are created directly with Prisma (not through the app's own functions), so the section tests
// do not depend on the code they are testing for their setup.

export async function createCourseRow(code = "C-1") {
  return prisma.course.create({ data: { code, titleEn: `Course ${code}`, credits: 3 } });
}

export async function createTermRow(code = "T-1", startDate = "2027-01-10") {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  return prisma.term.create({
    data: {
      code,
      nameEn: `Term ${code}`,
      startDate: start,
      endDate: new Date(start.getTime() + 100 * 86_400_000),
      registrationOpensAt: new Date(start.getTime() - 40 * 86_400_000),
      registrationClosesAt: new Date(start.getTime() - 10 * 86_400_000),
    },
  });
}

export async function createClassroomRow(name = "101", over: { building?: string | null; capacity?: number | null; isActive?: boolean } = {}) {
  return prisma.classroom.create({ data: { name, building: "A", ...over } });
}

export async function createInstructorRow(name = "Dr. Sok Vanna", over: { email?: string | null; isActive?: boolean } = {}) {
  return prisma.instructor.create({ data: { name, ...over } });
}

/** A section as a form submits it, for an existing course and term. */
export function sectionInput(courseId: string, termId: string, over: { sectionCode?: string; capacity?: number } = {}) {
  return { courseId, termId, sectionCode: over.sectionCode ?? "A", capacity: over.capacity ?? 30 };
}
