import "server-only";
import type { SectionStatus } from "@/domain/catalog";
import {
  evaluateCancellation,
  evaluateRegistration,
  registrationWindowState,
  seatsRemaining,
  systemClock,
  type CancelReason,
  type Clock,
  type RegistrationActor,
  type RegistrationStatus,
  type RegistrationWindowState,
} from "@/domain/registration";
import { findFirstConflict, type Meeting } from "@/domain/schedule";
import { formatDateOnly } from "@/domain/timezone";
import { instructorNameSelect, shownInstructorName } from "@/features/catalog/instructor-name";
import { meetingOrder, meetingSelect, toMeeting } from "@/features/catalog/meetings";
import { toPosterKey, type CoursePosterKey } from "@/features/catalog/course-poster-keys";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { assertStudent } from "./authorization";
import { RegistrationError, type ScheduleConflictInfo } from "./errors";
import { recordRegistrationAdded, recordRegistrationCancelled, type RegistrationFacts } from "./events";
import { withSectionLock, type LockOptions } from "./locking";
import { parseRegisterInput, parseRegistrationId } from "./schemas";

export interface RegistrationOptions extends LockOptions {
  /** Where "now" comes from. Production uses the system clock; tests pass a fixed moment. */
  clock?: Clock;
}

// --- What leaves the server -----------------------------------------------------------------------------

/**
 * One registration, as a student sees it: the registration itself plus a short summary of its section,
 * course and term. No internal columns, no other person's data.
 */
export interface RegistrationDto {
  id: string;
  status: RegistrationStatus;
  source: RegistrationActor;
  /** ISO text. */
  registeredAt: string;
  cancelledAt: string | null;
  cancelReason: CancelReason | null;
  /** True when the registration was cancelled because the section itself was cancelled. */
  sectionCancelled: boolean;
  /** A hint for the screen only: whether the student could cancel it now. The server rechecks on cancel. */
  canCancel: boolean;
  section: {
    id: string;
    sectionCode: string;
    status: SectionStatus;
    course: { code: string; titleEn: string; titleKm: string | null; imageKey: CoursePosterKey | null; posterUploadId: string | null };
    term: { code: string; nameEn: string; nameKm: string | null };
    /** ISO text of the instants the term's registration window opens and closes. */
    registrationOpensAt: string;
    registrationClosesAt: string;
  };
}

const registrationSelect = {
  id: true,
  status: true,
  source: true,
  registeredAt: true,
  cancelledAt: true,
  cancelReason: true,
  section: {
    select: {
      id: true,
      sectionCode: true,
      status: true,
      course: { select: { code: true, titleEn: true, titleKm: true, imageKey: true, posterUploadId: true } },
      term: { select: { code: true, nameEn: true, nameKm: true, registrationOpensAt: true, registrationClosesAt: true } },
    },
  },
} as const;

type RegistrationRow = Prisma.RegistrationGetPayload<{ select: typeof registrationSelect }>;

function toRegistrationDto(row: RegistrationRow, now: Date): RegistrationDto {
  const { section } = row;
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    registeredAt: row.registeredAt.toISOString(),
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelReason: row.cancelReason,
    sectionCancelled: row.cancelReason === "SECTION_CANCELLED",
    canCancel: evaluateCancellation({
      by: "STUDENT",
      status: row.status,
      closesAt: section.term.registrationClosesAt,
      now,
    }).allowed,
    section: {
      id: section.id,
      sectionCode: section.sectionCode,
      status: section.status,
      // A stored poster key that is not one of the 12 reads as null here, so only a known key ever leaves the server.
      course: { ...section.course, imageKey: toPosterKey(section.course.imageKey) },
      term: { code: section.term.code, nameEn: section.term.nameEn, nameKm: section.term.nameKm },
      registrationOpensAt: section.term.registrationOpensAt.toISOString(),
      registrationClosesAt: section.term.registrationClosesAt.toISOString(),
    },
  };
}

/**
 * A published section as the browse list shows it. `seatsRemaining` is exact but it is DISPLAY
 * INFORMATION ONLY: it can be out of date a moment later, and registering always rechecks capacity
 * under the section lock.
 */
export interface BrowsableSectionDto {
  id: string;
  sectionCode: string;
  capacity: number;
  seatsRemaining: number;
  /** Who teaches it, or null. */
  instructorName: string | null;
  /** When it meets each week, Monday first. Empty means "no fixed time". */
  meetings: Meeting[];
  course: {
    code: string;
    titleEn: string;
    titleKm: string | null;
    credits: number;
    description: string | null;
    imageKey: CoursePosterKey | null;
    /** The id of the course's uploaded poster, or null. The picture itself is fetched from the signed-in image route. */
    posterUploadId: string | null;
  };
  /** `startDate` and `endDate` are date-only text ("YYYY-MM-DD"): a day, with no time and no time zone. */
  term: { id: string; code: string; nameEn: string; nameKm: string | null; startDate: string; endDate: string };
  registrationOpensAt: string;
  registrationClosesAt: string;
  windowState: RegistrationWindowState;
  /** The student's own ACTIVE registration in this very section, if any. */
  myRegistrationId: string | null;
  /** The student already holds an ACTIVE registration for this course in this term, in ANOTHER section. */
  sameCourseRegisteredElsewhere: boolean;
}

const browsableSelect = {
  id: true,
  sectionCode: true,
  capacity: true,
  ...instructorNameSelect,
  meetings: { select: meetingSelect, orderBy: meetingOrder },
  courseId: true,
  termId: true,
  course: { select: { code: true, titleEn: true, titleKm: true, credits: true, description: true, imageKey: true, posterUploadId: true } },
  term: {
    select: {
      id: true,
      code: true,
      nameEn: true,
      nameKm: true,
      startDate: true,
      endDate: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
    },
  },
  _count: { select: { registrations: { where: { status: "ACTIVE" } } } },
} as const;

type BrowsableRow = Prisma.SectionGetPayload<{ select: typeof browsableSelect }>;

interface MyActive {
  id: string;
  sectionId: string;
  courseId: string;
  termId: string;
}

function toBrowsableDto(row: BrowsableRow, mine: readonly MyActive[], now: Date): BrowsableSectionDto {
  const window = { opensAt: row.term.registrationOpensAt, closesAt: row.term.registrationClosesAt };
  const inThisSection = mine.find((r) => r.sectionId === row.id);
  return {
    id: row.id,
    sectionCode: row.sectionCode,
    capacity: row.capacity,
    seatsRemaining: seatsRemaining(row.capacity, row._count.registrations),
    instructorName: shownInstructorName(row),
    meetings: row.meetings.map(toMeeting),
    // A stored poster key that is not one of the 12 reads as null here, so only a known key ever leaves the server.
    course: { ...row.course, imageKey: toPosterKey(row.course.imageKey) },
    term: {
      id: row.term.id,
      code: row.term.code,
      nameEn: row.term.nameEn,
      nameKm: row.term.nameKm,
      // Date-only values are stored as a day at 00:00 UTC; formatDateOnly reads them in UTC, so no zone can shift the day.
      startDate: formatDateOnly(row.term.startDate),
      endDate: formatDateOnly(row.term.endDate),
    },
    registrationOpensAt: window.opensAt.toISOString(),
    registrationClosesAt: window.closesAt.toISOString(),
    windowState: registrationWindowState(window, now),
    myRegistrationId: inThisSection ? inThisSection.id : null,
    sameCourseRegisteredElsewhere:
      !inThisSection && mine.some((r) => r.courseId === row.courseId && r.termId === row.termId),
  };
}

// --- Registering ----------------------------------------------------------------------------------------

/**
 * Who is registering. The two variants make a mismatched pair impossible to express:
 *  - STUDENT: the student registers themself. The student is BOTH the registrant and the registrar, so
 *    no separate registrar is passed; `registered_by_id` is written as the student's own id.
 *  - ADMIN: an administrator registers a student. `studentId` is the student (the target) and
 *    `registeredById` is the signed-in administrator, always a different user.
 * The database CHECK registration_source_registrar_chk enforces the same rule: the source is STUDENT
 * exactly when the registrar is the student.
 */
export type RegisterLockedArgs =
  | {
      by: "STUDENT";
      studentId: string;
      sectionId: string;
      clock: Clock;
      previousRegistrationId?: string;
    }
  | {
      by: "ADMIN";
      studentId: string;
      registeredById: string;
      sectionId: string;
      clock: Clock;
      /** Set when this registration replaces another one (a section change); the old row stays as history. */
      previousRegistrationId?: string;
    };

/** The few facts about a registration that its activity record and its notification keep. */
export function factsOf(dto: RegistrationDto): RegistrationFacts {
  return {
    registrationId: dto.id,
    sectionId: dto.section.id,
    courseCode: dto.section.course.code,
    courseTitleEn: dto.section.course.titleEn,
    courseTitleKm: dto.section.course.titleKm,
    sectionCode: dto.section.sectionCode,
    termCode: dto.section.term.code,
  };
}

/**
 * Refuses a registration whose meetings overlap a section the student already holds ACTIVE in the SAME term. The same rule for
 * every way in (the student, an administrator, a section change): this runs inside registerLocked, after the other rules, so
 * nobody can skip it. A section with no meetings never conflicts, and a cancelled registration does not count.
 *
 * The section lock does not cover this rule: the two sections that clash have two different locks, so two requests for the same
 * student could each look fine alone. A lock on the STUDENT (a transaction-level advisory lock, released with the transaction) makes
 * the second request wait and then see the first one's registration. It is always taken AFTER the section lock(s), never before,
 * so it can not deadlock with them. Taken only when the new section has meetings, so unscheduled sections cost nothing.
 */
async function assertNoScheduleConflict(tx: Prisma.TransactionClient, args: { studentId: string; sectionId: string; termId: string }): Promise<void> {
  const target = await tx.sectionMeeting.findMany({ where: { sectionId: args.sectionId }, select: meetingSelect, orderBy: meetingOrder });
  if (target.length === 0) return;

  await lockStudentSchedule(tx, args.studentId);

  const conflict = await firstClashOf(tx, target.map(toMeeting), args);
  if (conflict) throw new RegistrationError("SCHEDULE_CONFLICT", { conflict });
}

/** Takes the per-student schedule lock (see {@link assertNoScheduleConflict}). Held until the transaction ends. */
async function lockStudentSchedule(tx: Prisma.TransactionClient, studentId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-schedule:${studentId}`}, 0))`;
}

/** The first of the student's OTHER active classes in this term that overlaps `meetings`, described for a message; null if none. */
async function firstClashOf(
  tx: Prisma.TransactionClient,
  meetings: Meeting[],
  args: { studentId: string; sectionId: string; termId: string },
): Promise<ScheduleConflictInfo | null> {
  const others = await tx.sectionMeeting.findMany({
    where: { section: { id: { not: args.sectionId }, termId: args.termId, registrations: { some: { studentId: args.studentId, status: "ACTIVE" } } } },
    select: { ...meetingSelect, section: { select: { sectionCode: true, course: { select: { code: true, titleEn: true, titleKm: true } } } } },
    orderBy: meetingOrder,
  });
  const clash = findFirstConflict(
    meetings,
    others.map((row) => ({ ...toMeeting(row), section: row.section })),
  );
  if (!clash) return null;
  return {
    courseCode: clash.other.section.course.code,
    courseTitleEn: clash.other.section.course.titleEn,
    courseTitleKm: clash.other.section.course.titleKm,
    sectionCode: clash.other.section.sectionCode,
    day: clash.other.day,
    startTime: clash.other.startTime,
    endTime: clash.other.endTime,
  };
}

export interface SectionScheduleClashes {
  /** How many of the section's registered students would have two classes at once. */
  studentCount: number;
  /** The first of them by name, with the class they already have; null when nobody clashes. */
  first: { studentName: string; conflict: ScheduleConflictInfo } | null;
}

/**
 * Before a PUBLISHED section is given its first schedule: checks `meetings` against every student with an ACTIVE registration in it,
 * using the same rule as registering (same term, only active registrations, touching ends do not overlap). MUST run inside
 * {@link withSectionLock} of that section: registering into it is held back by the section lock, and a student registering somewhere else
 * at the same time is held back by the per-student lock taken here (students are locked in id order; the section lock is always taken first
 * and the student locks after, so this cannot deadlock with registering or with a section change).
 */
export async function findSectionScheduleClashes(
  tx: Prisma.TransactionClient,
  args: { sectionId: string; termId: string; meetings: Meeting[] },
): Promise<SectionScheduleClashes> {
  if (args.meetings.length === 0) return { studentCount: 0, first: null };
  const registered = await tx.registration.findMany({
    where: { sectionId: args.sectionId, status: "ACTIVE" },
    select: { studentId: true, student: { select: { name: true } } },
    orderBy: { studentId: "asc" },
  });
  let studentCount = 0;
  let first: SectionScheduleClashes["first"] = null;
  for (const row of registered) {
    await lockStudentSchedule(tx, row.studentId);
    const conflict = await firstClashOf(tx, args.meetings, { studentId: row.studentId, sectionId: args.sectionId, termId: args.termId });
    if (!conflict) continue;
    studentCount += 1;
    if (!first || row.student.name.localeCompare(first.studentName) < 0) first = { studentName: row.student.name, conflict };
  }
  return { studentCount, first };
}

/**
 * Applies the registration rules (published, window, duplicates, seats) as they stand at `now`, and returns the section when all of them
 * allow it; the first one that does not is thrown. The schedule is a rule of its own, checked by the caller after this.
 */
async function assertRulesAllow(db: Prisma.TransactionClient, args: { by: RegistrationActor; studentId: string; sectionId: string }, now: Date) {
  const section = await db.section.findUnique({
    where: { id: args.sectionId },
    select: {
      id: true,
      status: true,
      capacity: true,
      courseId: true,
      termId: true,
      term: { select: { registrationOpensAt: true, registrationClosesAt: true } },
    },
  });
  if (!section) throw new RegistrationError("NOT_FOUND");

  const activeInSection = await db.registration.count({ where: { sectionId: section.id, status: "ACTIVE" } });
  // One query for both duplicate flags: this section, or any section of the same course in the same term.
  const mine = await db.registration.findMany({
    where: {
      studentId: args.studentId,
      status: "ACTIVE",
      OR: [{ sectionId: section.id }, { courseId: section.courseId, termId: section.termId }],
    },
    select: { sectionId: true },
  });

  const decision = evaluateRegistration({
    by: args.by,
    sectionStatus: section.status,
    window: { opensAt: section.term.registrationOpensAt, closesAt: section.term.registrationClosesAt },
    now,
    capacity: section.capacity,
    activeInSection,
    studentActiveInSection: mine.some((r) => r.sectionId === section.id),
    studentActiveInCourseTerm: mine.length > 0,
  });
  if (!decision.allowed) throw new RegistrationError(decision.refusal);
  return section;
}

/**
 * Applies the registration rules and writes the registration. MUST run inside {@link withSectionLock}
 * (it relies on the section row lock for capacity and for the same-section duplicate check), and only
 * with the `tx` of that transaction.
 *
 * "Now" is read here, after the lock was granted, so a request that waited for the lock is judged at the
 * moment it is actually decided. The cross-section duplicate (the same course and term in a DIFFERENT
 * section, which another lock does not cover) is decided by the partial unique index when two such
 * requests run at the same time; withSectionLock maps that violation to SAME_COURSE_REGISTERED.
 *
 * Who the actor is (a student, an administrator) is checked by the caller before the transaction.
 */
export async function registerLocked(tx: Prisma.TransactionClient, args: RegisterLockedArgs): Promise<RegistrationDto> {
  const registeredById = args.by === "STUDENT" ? args.studentId : args.registeredById;
  // An internal guard: an administrator is never the student, and the database would refuse the row anyway.
  if (args.by === "ADMIN" && args.registeredById === args.studentId) throw new RegistrationError("FORBIDDEN");

  const now = args.clock();

  // A suspended student gets no new registration (a section change is one). The user row is locked FOR SHARE, so a
  // suspension that is being saved at this very moment either finishes first (and is seen here) or waits for this
  // registration to finish.
  const account = await tx.$queryRaw<{ status: string }[]>`SELECT "account_status"::text AS status FROM "user" WHERE "id" = ${args.studentId} FOR SHARE`;
  if (account[0]?.status === "SUSPENDED") throw new RegistrationError("STUDENT_SUSPENDED");

  const section = await assertRulesAllow(tx, args, now);

  await assertNoScheduleConflict(tx, { studentId: args.studentId, sectionId: section.id, termId: section.termId });

  const created = await tx.registration.create({
    data: {
      studentId: args.studentId,
      sectionId: section.id,
      courseId: section.courseId,
      termId: section.termId,
      status: "ACTIVE",
      source: args.by,
      registeredById,
      registeredAt: now,
      ...(args.previousRegistrationId ? { previousRegistrationId: args.previousRegistrationId } : {}),
    },
    select: registrationSelect,
  });
  return toRegistrationDto(created, now);
}

/**
 * A signed-in student registers themself for a section. The client supplies only the section id; who is
 * registering comes from the session (`actorId`). Authorization runs before validation.
 */
export async function registerForSection(
  actorId: string,
  rawInput: unknown,
  options: RegistrationOptions = {},
): Promise<RegistrationDto> {
  await assertStudent(actorId);
  const { sectionId } = parseRegisterInput(rawInput);
  const clock = options.clock ?? systemClock;
  return withSectionLock(sectionId, options, async (tx) => {
    const dto = await registerLocked(tx, { by: "STUDENT", studentId: actorId, sectionId, clock });
    await recordRegistrationAdded(tx, { actorId, studentId: actorId, facts: factsOf(dto), by: "STUDENT", at: new Date(dto.registeredAt) });
    return dto;
  });
}

/**
 * What registering would answer right now, without registering: the same rules, in the same order, and the same schedule rule. It
 * resolves when nothing stands in the way and otherwise throws what {@link registerForSection} would. Read-only and without locks, so
 * it is a preview for the student's confirmation step and never a promise: registering checks everything again under the locks.
 */
export async function checkRegistration(actorId: string, rawInput: unknown, options: { clock?: Clock } = {}): Promise<{ sectionId: string }> {
  await assertStudent(actorId);
  const { sectionId } = parseRegisterInput(rawInput);
  const section = await assertRulesAllow(prisma, { by: "STUDENT", studentId: actorId, sectionId }, (options.clock ?? systemClock)());
  const meetings = await prisma.sectionMeeting.findMany({ where: { sectionId }, select: meetingSelect, orderBy: meetingOrder });
  const conflict = meetings.length > 0 ? await firstClashOf(prisma, meetings.map(toMeeting), { studentId: actorId, sectionId, termId: section.termId }) : null;
  if (conflict) throw new RegistrationError("SCHEDULE_CONFLICT", { conflict });
  return { sectionId };
}

// --- Cancelling -----------------------------------------------------------------------------------------

/**
 * A student cancels their own registration. The registration is kept as history: its status becomes
 * CANCELLED and the cancellation columns are filled (when, by whom, why). It is never deleted and never
 * reactivated; registering again creates a new row. A student may cancel until the registration window
 * closes. Someone else's registration, or an unknown id, is simply NOT_FOUND.
 */
export async function cancelMyRegistration(
  actorId: string,
  registrationId: unknown,
  options: RegistrationOptions = {},
): Promise<RegistrationDto> {
  await assertStudent(actorId);
  const id = parseRegistrationId(registrationId);

  // Only to learn which section to lock. The section of a registration never changes. The row is read
  // again, and everything is decided, under the lock.
  const found = await prisma.registration.findFirst({ where: { id, studentId: actorId }, select: { sectionId: true } });
  if (!found) throw new RegistrationError("NOT_FOUND");

  const clock = options.clock ?? systemClock;
  return withSectionLock(found.sectionId, options, async (tx) => {
    const now = clock();
    const current = await tx.registration.findFirst({
      where: { id, studentId: actorId },
      select: { status: true, section: { select: { term: { select: { registrationClosesAt: true } } } } },
    });
    if (!current) throw new RegistrationError("NOT_FOUND");

    const decision = evaluateCancellation({
      by: "STUDENT",
      status: current.status,
      closesAt: current.section.term.registrationClosesAt,
      now,
    });
    if (!decision.allowed) throw new RegistrationError(decision.refusal);

    // Guarded by the status that was checked. Under the lock it always matches; if it ever does not,
    // nothing is written.
    const result = await tx.registration.updateMany({
      where: { id, studentId: actorId, status: "ACTIVE" },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelReason: "STUDENT" },
    });
    if (result.count !== 1) throw new RegistrationError("REGISTRATION_NOT_ACTIVE");

    const row = await tx.registration.findUniqueOrThrow({ where: { id }, select: registrationSelect });
    const dto = toRegistrationDto(row, now);
    await recordRegistrationCancelled(tx, { actorId, studentId: actorId, facts: factsOf(dto), by: "STUDENT", at: now });
    return dto;
  });
}

// --- Reading --------------------------------------------------------------------------------------------

/** The student's own registrations: active ones first, then cancelled ones as history, newest first. */
export async function listMyRegistrations(actorId: string, options: { clock?: Clock } = {}): Promise<RegistrationDto[]> {
  await assertStudent(actorId);
  const now = (options.clock ?? systemClock)();
  const rows = await prisma.registration.findMany({
    where: { studentId: actorId },
    select: registrationSelect,
    orderBy: [{ registeredAt: "desc" }, { id: "asc" }],
  });
  const active = rows.filter((row) => row.status === "ACTIVE");
  const history = rows.filter((row) => row.status !== "ACTIVE");
  return [...active, ...history].map((row) => toRegistrationDto(row, now));
}

async function myActiveRegistrations(studentId: string): Promise<MyActive[]> {
  return prisma.registration.findMany({
    where: { studentId, status: "ACTIVE" },
    select: { id: true, sectionId: true, courseId: true, termId: true },
  });
}

/**
 * Every PUBLISHED section, newest term first, optionally for one term (decision Q9: all published
 * sections, with the state of their registration window). Draft and cancelled sections are not shown.
 * Seat counts are for display only; registering rechecks capacity under the section lock.
 */
export async function listBrowsableSections(
  actorId: string,
  filter: { termId?: string | undefined } = {},
  options: { clock?: Clock } = {},
): Promise<BrowsableSectionDto[]> {
  await assertStudent(actorId);
  const now = (options.clock ?? systemClock)();
  const [rows, mine] = await Promise.all([
    prisma.section.findMany({
      where: { status: "PUBLISHED", ...(filter.termId ? { termId: filter.termId } : {}) },
      select: browsableSelect,
      orderBy: [{ term: { startDate: "desc" } }, { course: { code: "asc" } }, { sectionCode: "asc" }],
    }),
    myActiveRegistrations(actorId),
  ]);
  return rows.map((row) => toBrowsableDto(row, mine, now));
}

/** One published section, or null when no PUBLISHED section has this id. */
export async function findBrowsableSection(
  actorId: string,
  sectionId: string,
  options: { clock?: Clock } = {},
): Promise<BrowsableSectionDto | null> {
  await assertStudent(actorId);
  const now = (options.clock ?? systemClock)();
  const [row, mine] = await Promise.all([
    prisma.section.findFirst({ where: { id: sectionId, status: "PUBLISHED" }, select: browsableSelect }),
    myActiveRegistrations(actorId),
  ]);
  return row ? toBrowsableDto(row, mine, now) : null;
}
