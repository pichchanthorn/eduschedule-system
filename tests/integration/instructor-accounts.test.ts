import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInstructorAccount, findInstructorAccount, resetInstructorPassword, setInstructorSignIn } from "@/features/catalog/instructor-accounts";
import { updateInstructor } from "@/features/catalog/instructors";
import { assertStudent } from "@/features/registration/authorization";
import { getSectionRosterView } from "@/features/registration/admin";
import { setOwnPhoto } from "@/features/students/photos";
import { listStudents } from "@/features/students/students";
import { getMyClassList, getMyTeaching } from "@/features/teaching/teaching";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { createAdminUser, createCourseRow, createExternalStudent, createInstructorRow, createTermRow, resetCatalogTables } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL and the real Better Auth sign-in. An instructor's account: who can manage it, and exactly what it can see.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

let admin: string;
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "user", "department" RESTART IDENTITY CASCADE');
  await resetCatalogTables();
  admin = (await createAdminUser()).id;
});

const codeOf = (work: Promise<unknown>) => work.then(() => "OK", (e: unknown) => (e as { code?: string }).code ?? String(e));
const signIn = (email: string, password: string) => auth.api.signInEmail({ body: { email, password } }).then(() => "OK", (e: unknown) => (e as { body?: { code?: string } }).body?.code ?? String(e));

/** An instructor with an account who has replaced the temporary password. */
async function instructorWithAccount(name = "Dr. Sok Vanna", email = "vanna@example.com") {
  const instructor = await createInstructorRow(name, { email });
  await createInstructorAccount(admin, instructor.id);
  const { userId } = await prisma.instructor.update({ where: { id: instructor.id }, data: { user: { update: { mustChangePassword: false } } } });
  return { id: instructor.id, userId: userId! };
}

describe("creating an account", () => {
  it("lets the instructor sign in with a temporary password that must be changed", async () => {
    const { id } = await createInstructorRow("Dr. Sok Vanna", { email: "vanna@example.com" });
    expect(await findInstructorAccount(admin, id)).toBeNull();
    const { temporaryPassword } = await createInstructorAccount(admin, id);
    expect(await findInstructorAccount(admin, id)).toEqual({ email: "vanna@example.com", canSignIn: true, mustChangePassword: true });
    expect(await prisma.user.findUniqueOrThrow({ where: { email: "vanna@example.com" } })).toMatchObject({ name: "Dr. Sok Vanna", role: "INSTRUCTOR", studentType: null, systemStudentId: null });
    expect(await signIn("vanna@example.com", temporaryPassword)).toBe("OK");
    const { password } = await prisma.account.findFirstOrThrow({ where: { user: { email: "vanna@example.com" } } });
    expect(password).not.toContain(temporaryPassword);
  });

  it("needs an email address that no other account uses, and happens once", async () => {
    const nameless = await createInstructorRow("Mr. No Address");
    expect(await codeOf(createInstructorAccount(admin, nameless.id))).toBe("INSTRUCTOR_EMAIL_REQUIRED");
    const student = await createExternalStudent();
    const same = await createInstructorRow("Ms. Same Address", { email: student.email });
    expect(await codeOf(createInstructorAccount(admin, same.id))).toBe("ACCOUNT_EMAIL_TAKEN");
    const { id } = await instructorWithAccount();
    expect(await codeOf(createInstructorAccount(admin, id))).toBe("INSTRUCTOR_HAS_ACCOUNT");
    expect(await codeOf(createInstructorAccount(admin, "missing"))).toBe("NOT_FOUND");
    expect(await prisma.user.count({ where: { role: "INSTRUCTOR" } })).toBe(1);
  });

  it("creates one account when two administrators press the button together", async () => {
    const { id } = await createInstructorRow("Dr. Sok Vanna", { email: "vanna@example.com" });
    const results = await Promise.all([codeOf(createInstructorAccount(admin, id)), codeOf(createInstructorAccount(admin, id))]);
    expect(results.sort()).toEqual(["INSTRUCTOR_HAS_ACCOUNT", "OK"]);
  });
});

describe("managing an account", () => {
  it("a reset replaces the password and signs every device out", async () => {
    const { id } = await createInstructorRow("Dr. Sok Vanna", { email: "vanna@example.com" });
    const first = await createInstructorAccount(admin, id);
    await signIn("vanna@example.com", first.temporaryPassword);
    const second = await resetInstructorPassword(admin, id);
    expect(await prisma.session.count()).toBe(0);
    expect(await signIn("vanna@example.com", first.temporaryPassword)).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(await signIn("vanna@example.com", second.temporaryPassword)).toBe("OK");
    expect(await findInstructorAccount(admin, id)).toMatchObject({ mustChangePassword: true });
  });

  it("turning sign-in off signs out, refuses sign-in and every read, and can be undone", async () => {
    const { id } = await createInstructorRow("Dr. Sok Vanna", { email: "vanna@example.com" });
    const { temporaryPassword } = await createInstructorAccount(admin, id);
    const user = await prisma.user.update({ where: { email: "vanna@example.com" }, data: { mustChangePassword: false } });
    await signIn(user.email, temporaryPassword);

    await setInstructorSignIn(admin, id, false);
    await setInstructorSignIn(admin, id, false); // already off: nothing to do
    expect(await findInstructorAccount(admin, id)).toMatchObject({ canSignIn: false });
    expect(await prisma.session.count()).toBe(0);
    expect(await signIn(user.email, temporaryPassword)).toBe("ACCOUNT_SUSPENDED");
    expect(await codeOf(getMyTeaching(user.id))).toBe("FORBIDDEN");

    await setInstructorSignIn(admin, id, true);
    expect(await signIn(user.email, temporaryPassword)).toBe("OK");
    expect(await codeOf(getMyTeaching(user.id))).toBe("OK");
  });

  it("the account follows the instructor's name and email address", async () => {
    const { id, userId } = await instructorWithAccount();
    await updateInstructor(admin, id, { name: "Prof. Sok Vanna", email: "prof@example.com" });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ name: "Prof. Sok Vanna", email: "prof@example.com" });

    await expect(updateInstructor(admin, id, { name: "Prof. Sok Vanna", email: "" })).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { email: "emailNeededToSignIn" } });
    const student = await createExternalStudent();
    expect(await codeOf(updateInstructor(admin, id, { name: "Changed", email: student.email }))).toBe("ACCOUNT_EMAIL_TAKEN");
    expect(await prisma.instructor.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Prof. Sok Vanna", email: "prof@example.com" });
  });

  it("is for administrators only, and only for an instructor who has an account", async () => {
    const { id, userId } = await instructorWithAccount();
    const student = (await createExternalStudent()).id;
    for (const actor of [student, userId, "nobody"]) {
      expect(await codeOf(findInstructorAccount(actor, id))).toBe("FORBIDDEN");
      expect(await codeOf(createInstructorAccount(actor, id))).toBe("FORBIDDEN");
      expect(await codeOf(resetInstructorPassword(actor, id))).toBe("FORBIDDEN");
      expect(await codeOf(setInstructorSignIn(actor, id, false))).toBe("FORBIDDEN");
    }
    const other = await createInstructorRow("Mr. No Account", { email: "none@example.com" });
    expect(await codeOf(resetInstructorPassword(admin, other.id))).toBe("NOT_FOUND");
    expect(await codeOf(setInstructorSignIn(admin, other.id, false))).toBe("NOT_FOUND");
  });
});

describe("what an instructor sees", () => {
  async function world() {
    const mine = await instructorWithAccount();
    const other = await instructorWithAccount("Mr. Keo Samnang", "samnang@example.com");
    const course = await createCourseRow("C-1");
    const term = await createTermRow("T-1");
    const later = await createTermRow("T-2", "2028-01-10");
    const section = (sectionCode: string, instructorId: string | null, status: "DRAFT" | "PUBLISHED" | "CANCELLED", termId = term.id, meetings: number[] = []) =>
      prisma.section.create({
        data: {
          courseId: course.id,
          termId,
          sectionCode,
          capacity: 30,
          instructorId,
          status,
          publishedAt: status === "DRAFT" ? null : new Date(),
          meetings: { create: meetings.map((dayOfWeek) => ({ dayOfWeek, startTime: new Date("1970-01-01T08:00:00Z"), endTime: new Date("1970-01-01T09:30:00Z") })) },
        },
      });
    const sections = {
      mine: await section("A", mine.id, "PUBLISHED", term.id, [1, 4]),
      untimed: await section("B", mine.id, "PUBLISHED"),
      draft: await section("C", mine.id, "DRAFT"),
      cancelled: await section("D", mine.id, "CANCELLED"),
      theirs: await section("E", other.id, "PUBLISHED", term.id, [2]),
      later: await section("A", mine.id, "PUBLISHED", later.id),
    };
    const student = async (id: string, name: string) => prisma.user.update({ where: { id: (await createExternalStudent(id)).id }, data: { name, phone: "012345678" } });
    const bopha = await student("s-1", "Lim Bopha");
    const dara = await student("s-2", "Kong Dara");
    const register = (studentId: string, status: "ACTIVE" | "CANCELLED") =>
      prisma.registration.create({
        data: {
          studentId,
          sectionId: sections.mine.id,
          courseId: course.id,
          termId: term.id,
          registeredById: studentId,
          source: "STUDENT",
          status,
          ...(status === "CANCELLED" ? { cancelledAt: new Date(), cancelledById: studentId, cancelReason: "STUDENT" as const } : {}),
        },
      });
    await register(bopha.id, "ACTIVE");
    await register(dara.id, "CANCELLED");
    await register(dara.id, "ACTIVE");
    return { mine, other, term, later, sections, student: bopha };
  }

  it("their own published sections, with a timetable for one term at a time", async () => {
    const w = await world();
    const clock = () => new Date("2027-02-01T03:00:00Z");
    const now = await getMyTeaching(w.mine.userId, {}, { clock });
    expect(now.timetable.term?.code).toBe("T-1");
    expect(now.timetable.terms.map((t) => t.code)).toEqual(["T-2", "T-1"]);
    expect(now.timetable.entries.map((e) => [e.day, e.startTime, e.sectionCode])).toEqual([
      [1, "08:00", "A"],
      [4, "08:00", "A"],
    ]);
    expect(now.timetable.unscheduled.map((s) => s.sectionCode)).toEqual(["B"]);
    expect(now.sections.map((s) => [s.sectionCode, s.studentCount, s.capacity])).toEqual([
      ["A", 2, 30],
      ["B", 0, 30],
    ]);
    expect((await getMyTeaching(w.mine.userId, { termId: w.later.id }, { clock })).sections.map((s) => s.id)).toEqual([w.sections.later.id]);
    expect((await getMyTeaching(w.other.userId, {}, { clock })).sections.map((s) => s.id)).toEqual([w.sections.theirs.id]);
  });

  it("the students registered in those sections now, and no contact or account detail", async () => {
    const w = await world();
    const { section, students } = await getMyClassList(w.mine.userId, w.sections.mine.id);
    expect(section).toMatchObject({ sectionCode: "A", studentCount: 2, course: { code: "C-1" }, term: { code: "T-1" } });
    expect(students.map((s) => s.name)).toEqual(["Kong Dara", "Lim Bopha"]);
    for (const row of students) expect(Object.keys(row).sort()).toEqual(["department", "name", "registrationId", "systemStudentId"]);
    expect(JSON.stringify(students)).not.toMatch(/@example\.com|012345678/);
  });

  it("nothing of a section that is someone else's, a draft or cancelled: it does not exist for them", async () => {
    const w = await world();
    for (const id of [w.sections.theirs.id, w.sections.draft.id, w.sections.cancelled.id, "missing"]) expect(await codeOf(getMyClassList(w.mine.userId, id)), id).toBe("NOT_FOUND");
  });

  it("a section stops being theirs as soon as another instructor has it", async () => {
    const w = await world();
    await prisma.section.update({ where: { id: w.sections.mine.id }, data: { instructorId: w.other.id } });
    expect(await codeOf(getMyClassList(w.mine.userId, w.sections.mine.id))).toBe("NOT_FOUND");
    expect(await codeOf(getMyClassList(w.other.userId, w.sections.mine.id))).toBe("OK");
  });

  it("is closed to students, administrators and an instructor with a temporary password", async () => {
    const w = await world();
    await prisma.user.update({ where: { id: w.other.userId }, data: { mustChangePassword: true } });
    for (const actor of [w.student.id, admin, w.other.userId, "nobody"]) {
      expect(await codeOf(getMyTeaching(actor))).toBe("FORBIDDEN");
      expect(await codeOf(getMyClassList(actor, w.sections.mine.id))).toBe("FORBIDDEN");
    }
  });

  it("opens nothing that belongs to administrators or students", async () => {
    const w = await world();
    expect(await codeOf(getSectionRosterView(w.mine.userId, w.sections.mine.id))).toBe("FORBIDDEN");
    expect(await codeOf(listStudents(w.mine.userId, {} as never))).toBe("FORBIDDEN");
    expect(await codeOf(assertStudent(w.mine.userId))).toBe("FORBIDDEN");
    // Their own photo is theirs to set (students.test.ts); this is not a photo, so it is refused for that and not for who sent it.
    expect(await codeOf(setOwnPhoto(w.mine.userId, new Uint8Array([1])))).toBe("VALIDATION");
  });
});

describe("the database rules", () => {
  const failure = (work: Promise<unknown>) => work.then(() => "saved", (e: unknown) => String(e));

  it("only a student has a student type", async () => {
    const user = { id: "x", name: "X", email: "x@example.com" };
    expect(await failure(prisma.user.create({ data: { ...user, role: "INSTRUCTOR", studentType: "EXTERNAL" } }))).toMatch(/user_role_student_type_chk/);
    expect(await failure(prisma.user.create({ data: { ...user, role: "STUDENT", studentType: null } }))).toMatch(/user_role_student_type_chk|system_student_id/);
  });

  it("sign-in that is off says since when; an administrator's is never off", async () => {
    const { userId } = await instructorWithAccount();
    expect(await failure(prisma.user.update({ where: { id: userId }, data: { accountStatus: "SUSPENDED" } }))).toMatch(/user_account_status_chk/);
    expect(await failure(prisma.user.update({ where: { id: admin }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } }))).toMatch(/user_account_status_chk/);
  });

  it("an instructor with an account keeps an email address, and the account cannot be deleted under them", async () => {
    const { id, userId } = await instructorWithAccount();
    expect(await failure(prisma.instructor.update({ where: { id }, data: { email: null } }))).toMatch(/instructor_account_email_chk/);
    expect(await failure(prisma.user.delete({ where: { id: userId } }))).not.toBe("saved");
  });
});
