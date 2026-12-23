import { codeFromSymbol, SCORE_COMPONENTS } from "@/domain/gradebook";
import { addDays, mondayOf } from "@/domain/schedule";
import { cambodiaToday, parseDateOnly, utcToCambodiaLocal } from "@/domain/timezone";
import { createAnnouncement, publishAnnouncement } from "@/features/announcements/announcements";
import { createAdminAccount } from "@/features/auth/bootstrap";
import { createClassroom } from "@/features/catalog/classrooms";
import { createCourse } from "@/features/catalog/courses";
import { createInstructorAccount } from "@/features/catalog/instructor-accounts";
import { createInstructor } from "@/features/catalog/instructors";
import { createSection, publishSection } from "@/features/catalog/sections";
import { createTerm } from "@/features/catalog/terms";
import { addSession, saveMarks, saveScores } from "@/features/gradebook/gradebook";
import { addMaterial } from "@/features/materials/materials";
import { adminCancelRegistration, adminRegisterStudent } from "@/features/registration/admin";
import { createDepartment } from "@/features/students/departments";
import { createStudent } from "@/features/students/students";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";

// The data behind `pnpm demo:seed` (see docs/demo.md). Everybody here is invented. It is all saved through the application's own
// functions, so every rule (capacity, schedule conflicts, classrooms) holds for the demo data too, and the dates are worked out
// from today, so the demo works on whatever day it is loaded.

export const DEMO_ADMIN_EMAIL = "admin@eduschedule.example";
/** The student the demo signs in as: two classes already, and one of everything left to try. */
export const DEMO_STUDENT_EMAIL = "sophea@eduschedule.example";
/** The instructor of SAD301, who can sign in. */
export const DEMO_INSTRUCTOR_EMAIL = "vanna@eduschedule.example";
/** A student who has never signed in, to show the forced change of a temporary password. */
export const DEMO_NEW_STUDENT_EMAIL = "visal@eduschedule.example";

export class DemoSeedRefused extends Error {}

const DAY_MS = 86_400_000;

const STUDENTS = [
  { key: "sophea", name: "Chea Sophea", type: "BBU", gender: "FEMALE", department: "it" },
  { key: "dara", name: "Kong Dara", type: "BBU", gender: "MALE", department: "it" },
  { key: "bopha", name: "Lim Bopha", type: "BBU", gender: "FEMALE", department: "it" },
  { key: "rithy", name: "Nuon Rithy", type: "BBU", gender: "MALE", department: "it" },
  { key: "kunthea", name: "Ouk Kunthea", type: "BBU", gender: "FEMALE", department: "business" },
  { key: "sovann", name: "Phan Sovann", type: "BBU", gender: "MALE", department: "business" },
  { key: "malis", name: "Tep Malis", type: "EXTERNAL", gender: "FEMALE", department: null },
  { key: "visal", name: "Yim Visal", type: "BBU", gender: "MALE", department: "it" },
] as const;
type StudentKey = (typeof STUDENTS)[number]["key"];

const COURSES = {
  sad: { code: "SAD301", titleEn: "Systems Analysis and Design", titleKm: "ការវិភាគ និងរចនាប្រព័ន្ធ", credits: 3, imageKey: "software-engineering" },
  database: { code: "DB201", titleEn: "Database Systems", titleKm: "ប្រព័ន្ធមូលដ្ឋានទិន្នន័យ", credits: 3, imageKey: "database-systems" },
  web: { code: "WEB202", titleEn: "Web Development", titleKm: "ការអភិវឌ្ឍគេហទំព័រ", credits: 3, imageKey: "web-development" },
  network: { code: "NET203", titleEn: "Computer Networks", titleKm: "បណ្តាញកុំព្យូទ័រ", credits: 3, imageKey: "networking" },
  english: { code: "ENG101", titleEn: "English for IT", titleKm: "ភាសាអង់គ្លេសសម្រាប់ព័ត៌មានវិទ្យា", credits: 2, imageKey: "english-language" },
  programming: { code: "PRG102", titleEn: "Programming Fundamentals", titleKm: "មូលដ្ឋានគ្រឹះនៃការសរសេរកម្មវិធី", credits: 4, imageKey: "programming" },
} as const;

/**
 * Fills an EMPTY database with the demo data. Refuses when there is any account or course: it never deletes or changes anything.
 * `onStage` is told what is about to be saved: on a database far away the whole load takes minutes.
 */
export async function seedDemoData(options: { password: string; now?: Date; onStage?: (stage: string) => void }): Promise<void> {
  const [users, courses] = await Promise.all([prisma.user.count(), prisma.course.count()]);
  if (users > 0 || courses > 0) throw new DemoSeedRefused("This database already holds data. Demo data is only ever loaded into an empty database.");

  const stage = options.onStage ?? (() => {});
  const now = options.now ?? new Date();
  const today = cambodiaToday(now);
  const day = (offset: number) => addDays(today, offset);
  const moment = (offset: number) => utcToCambodiaLocal(new Date(now.getTime() + offset * DAY_MS));
  const at = (offset: number) => ({ clock: () => new Date(now.getTime() + offset * DAY_MS) });

  // --- People ---
  stage("accounts");
  const { userId: admin } = await createAdminAccount({ name: "Demo Administrator", email: DEMO_ADMIN_EMAIL, password: options.password, mustChangePassword: false });
  const departments = {
    it: (await createDepartment(admin, { name: "Information Technology" })).id,
    business: (await createDepartment(admin, { name: "Business Administration" })).id,
  };
  const passwordHash = await (await auth.$context).password.hash(options.password);
  const students = {} as Record<StudentKey, string>;
  for (const { key, name, type, gender, department } of STUDENTS) {
    const email = `${key}@eduschedule.example`;
    const created = await createStudent(admin, { type, name, email, gender, departmentId: department ? departments[department] : null }, at(-170));
    students[key] = created.id;
    // One known password for the whole demo instead of a random temporary one each. The new student must still replace it.
    await prisma.account.updateMany({ where: { userId: created.id, providerId: "credential" }, data: { password: passwordHash } });
    if (email !== DEMO_NEW_STUDENT_EMAIL) await prisma.user.update({ where: { id: created.id }, data: { mustChangePassword: false } });
  }

  // --- Catalog ---
  stage("courses, classrooms and instructors");
  const course = {} as Record<keyof typeof COURSES, string>;
  for (const key of Object.keys(COURSES) as (keyof typeof COURSES)[]) course[key] = (await createCourse(admin, COURSES[key])).id;

  const room = {
    a101: (await createClassroom(admin, { name: "101", building: "A", capacity: 40 })).id,
    a102: (await createClassroom(admin, { name: "102", building: "A", capacity: 40 })).id,
    lab: (await createClassroom(admin, { name: "Lab 1", building: "B", capacity: 25 })).id,
  };

  const instructor = async (name: string, email?: string) => (await createInstructor(admin, { name, email })).id;
  const teacher = {
    vanna: await instructor("Dr. Sok Vanna", DEMO_INSTRUCTOR_EMAIL),
    samnang: await instructor("Mr. Keo Samnang"),
    piseth: await instructor("Mr. Heng Piseth"),
    theary: await instructor("Ms. Ros Theary"),
    lina: await instructor("Ms. Chan Lina"),
  };
  await createInstructorAccount(admin, teacher.vanna);
  await prisma.account.updateMany({ where: { user: { email: DEMO_INSTRUCTOR_EMAIL }, providerId: "credential" }, data: { password: passwordHash } });
  await prisma.user.update({ where: { email: DEMO_INSTRUCTOR_EMAIL }, data: { mustChangePassword: false } });

  const term = {
    past: (await createTerm(admin, { code: "SEM-1", nameEn: "Previous semester", nameKm: "ឆមាសមុន", startDate: day(-150), endDate: day(-20), registrationOpensAt: moment(-165), registrationClosesAt: moment(-140) })).id,
    // The timetable opens on this one: it is running, and registration stays open for six more weeks.
    current: (await createTerm(admin, { code: "SEM-2", nameEn: "Current semester", nameKm: "ឆមាសបច្ចុប្បន្ន", startDate: mondayOf(day(-7)), endDate: day(110), registrationOpensAt: moment(-14), registrationClosesAt: moment(42) })).id,
    next: (await createTerm(admin, { code: "SEM-3", nameEn: "Next semester", nameKm: "ឆមាសបន្ទាប់", startDate: day(125), endDate: day(240), registrationOpensAt: moment(100), registrationClosesAt: moment(130) })).id,
  };

  stage("class sections");
  const meets = (weekday: number, startTime: string, endTime: string, classroomId: string) => ({ day: weekday, startTime, endTime, classroomId });
  const section = async (courseId: string, termId: string, sectionCode: string, capacity: number, instructorId: string | null, meetings: ReturnType<typeof meets>[], publish = true) => {
    const { id } = await createSection(admin, { courseId, termId, sectionCode, capacity, instructorId, meetings });
    if (publish) await publishSection(admin, id);
    return id;
  };

  const past = {
    english: await section(course.english, term.past, "A", 30, teacher.lina, [meets(2, "08:00", "09:30", room.a101)]),
    programming: await section(course.programming, term.past, "A", 6, teacher.samnang, [meets(4, "13:30", "16:30", room.lab)]),
  };
  const current = {
    sad: await section(course.sad, term.current, "A", 30, teacher.vanna, [meets(1, "08:00", "09:30", room.a101), meets(4, "08:00", "09:30", room.a101)]),
    database: await section(course.database, term.current, "A", 25, teacher.samnang, [meets(2, "08:00", "09:30", room.lab), meets(5, "08:00", "09:30", room.lab)]),
    web: await section(course.web, term.current, "A", 3, teacher.piseth, [meets(3, "08:00", "11:00", room.lab)]), // three seats, all taken below
    networkMonday: await section(course.network, term.current, "A", 30, teacher.theary, [meets(1, "09:00", "10:30", room.a102)]), // overlaps SAD301 on Monday
    networkSaturday: await section(course.network, term.current, "B", 30, teacher.theary, [meets(6, "08:00", "11:00", room.a102)]),
    english: await section(course.english, term.current, "A", 30, teacher.lina, []),
  };
  // Left as a draft with no schedule, for the administrator to complete in the demo.
  await section(course.programming, term.current, "A", 30, null, [], false);
  await section(course.web, term.next, "A", 25, teacher.piseth, [meets(3, "08:00", "11:00", room.lab)]);

  // Real pages, so the links open in the demo.
  stage("class materials");
  await addMaterial(admin, current.sad, { title: "Week 1: What is systems analysis?", url: "https://en.wikipedia.org/wiki/Systems_analysis", note: "Read before the first class.", kind: "READING" });
  await addMaterial(admin, current.sad, { title: "Week 2: UML diagrams", url: "https://en.wikipedia.org/wiki/Unified_Modeling_Language", kind: "READING" });
  await addMaterial(admin, current.networkSaturday, { title: "Week 1: The OSI model", url: "https://en.wikipedia.org/wiki/OSI_model", kind: "READING" });

  // --- Registrations: spread over days, so the trend in the reports has a shape ---
  stage("registrations");
  const register = (who: StudentKey, sectionId: string, offset: number) => adminRegisterStudent(admin, { studentId: students[who], sectionId }, at(offset));
  for (const [i, who] of (["sophea", "dara", "bopha", "rithy", "kunthea"] as const).entries()) await register(who, past.english, -160 + i * 2);
  for (const [i, who] of (["sophea", "dara", "rithy", "malis"] as const).entries()) await register(who, past.programming, -158 + i * 3);

  await register("sophea", current.sad, -12);
  await register("dara", current.sad, -12);
  await register("bopha", current.sad, -11);
  await register("rithy", current.sad, -9);
  await register("sophea", current.database, -9);
  await register("dara", current.database, -8);
  await register("kunthea", current.database, -6);
  await register("bopha", current.web, -6);
  await register("rithy", current.web, -5);
  await register("malis", current.web, -5);
  await register("dara", current.networkSaturday, -4);
  await register("sovann", current.english, -3);
  await register("kunthea", current.english, -2);
  const changedMind = await register("sovann", current.networkMonday, -3);
  await adminCancelRegistration(admin, changedMind.id, at(-1));

  // --- Attendance and scores: a finished class with every kind of mark, and the first days of SAD301 ---
  stage("attendance and scores");
  /** One letter for each class session, as on the attendance sheet. */
  const attendance = async (sectionId: string, dates: readonly string[], marks: Partial<Record<StudentKey, string>>) => {
    const sessions: string[] = [];
    for (const date of dates) sessions.push((await addSession(admin, { sectionId, date }, at(0))).id);
    const changes = Object.entries(marks).flatMap(([who, letters]) => sessions.map((sessionId, i) => ({ sessionId, studentId: students[who as StudentKey], code: codeFromSymbol(letters[i] ?? "") })).filter((cell) => cell.code !== null));
    if (changes.length > 0) await saveMarks(admin, { sectionId, changes });
  };
  /** The scores in the order of SCORE_COMPONENTS: participation, quiz, lab, mini project, mid-term, final. */
  const scores = (sectionId: string, rows: Partial<Record<StudentKey, readonly number[]>>) =>
    saveScores(admin, { sectionId, changes: Object.entries(rows).flatMap(([who, points]) => points.map((value, i) => ({ studentId: students[who as StudentKey], component: SCORE_COMPONENTS[i], points: value }))) });
  const datesOn = (weekdays: readonly number[], from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => day(from + i)).filter((date) => weekdays.includes(parseDateOnly(date)!.getUTCDay() || 7));

  // Two sessions on each of 15 class days, as on the BBU sheet: 30 in all.
  await attendance(past.english, datesOn([2], -148, -22).slice(0, 15).flatMap((date) => [date, date]), {
    sophea: "111111111L11111111PP1111111111",
    dara: "1111AA1111L11111AA111111L11111",
    bopha: "111111111111111111111111111111",
    rithy: "11L1L1L111L1L11111L1L1L111L1L1",
    kunthea: "11AA1111AAAA1111111111AA11D111",
  });
  await scores(past.english, {
    sophea: [5, 9, 8.5, 9, 17, 34],
    dara: [4, 7.5, 7, 8, 14, 27.5],
    bopha: [5, 9.5, 10, 9, 18.5, 37],
    rithy: [3, 6, 7, 6.5, 12],
    kunthea: [3, 5, 6, 6, 9.5, 21],
  });

  await attendance(current.sad, datesOn([1, 4], -7, 0).filter((date) => date >= mondayOf(day(-7))), { sophea: "1111", dara: "1L11", bopha: "A111", rithy: "1111" });

  stage("announcement");
  const { id: announcement } = await createAnnouncement(admin, {
    title: "Registration is open for the current semester",
    content: "ការចុះឈ្មោះសម្រាប់ឆមាសបច្ចុប្បន្នបានបើកហើយ។ សូមពិនិត្យកាលវិភាគរបស់អ្នកមុនពេលជ្រើសរើសថ្នាក់។\n\nRegistration for the current semester is open. Please check your timetable before you choose a section.",
    priority: "HIGH",
    audiences: [{ kind: "ALL" }],
  });
  await publishAnnouncement(admin, announcement);
}
