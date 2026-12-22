import "server-only";
import type { SectionStatus } from "@/domain/catalog";
import {
  adminRegistrationTargetEligibility,
  cancelReasonFor,
  evaluateCancellation,
  registrationWindowState,
  seatsRemaining,
  systemClock,
  type CancelReason,
  type Clock,
  type RegistrationActor,
  type RegistrationStatus,
  type RegistrationWindowState,
} from "@/domain/registration";
import type { Prisma } from "@/generated/prisma/client";
import { assertAdmin } from "@/features/catalog/authorization";
import { CatalogError } from "@/features/catalog/errors";
import { fieldErrorsOf } from "@/lib/action-errors";
import { sectionChangeSchema } from "@/features/students/schemas";
import { instructorNameSelect, shownInstructorName } from "@/features/catalog/instructor-name";
import { prisma } from "@/server/db";
import { parseAdminRegisterInput, parseEntityId, parseStudentQuery } from "./admin-schemas";
import { RegistrationError } from "./errors";
import { recordRegistrationAdded, recordRegistrationCancelled, recordSectionChanged, type RegistrationFacts } from "./events";
import { withSectionLock, withSectionsLock, type LockOptions } from "./locking";
import { factsOf, registerLocked } from "./registrations";

// Everything here is ADMIN only. Each function re-checks the actor in the database before doing anything
// else, so a server action reached by a direct request, or a future caller that forgets to check, cannot
// bypass it. The details of students (name, email, student type, BBU ID) leave the server only through
// these functions.

export interface AdminOptions extends LockOptions {
  /** Where "now" comes from. Production uses the system clock; tests pass a fixed moment. */
  clock?: Clock;
}

/**
 * The catalog's administrator rule (an ADMIN who has replaced any temporary password), re-checked against the
 * database. Reused, not copied, so there is one definition; its error is translated into this feature's.
 */
async function requireAdmin(actorId: string): Promise<void> {
  try {
    await assertAdmin(actorId);
  } catch (error) {
    if (error instanceof CatalogError) throw new RegistrationError("FORBIDDEN");
    throw error;
  }
}

// --- What leaves the server -----------------------------------------------------------------------------

export interface StudentSummaryDto {
  id: string;
  name: string;
  email: string;
  studentType: "BBU" | "EXTERNAL" | null;
  /** The EduSchedule student ID. */
  systemStudentId: string | null;
  /** The official university ID of a BBU student, when they have one. */
  universityStudentId: string | null;
}

export interface AdminRegistrationDto {
  id: string;
  status: RegistrationStatus;
  source: RegistrationActor;
  /** ISO text. */
  registeredAt: string;
  registeredBy: { id: string; name: string };
  cancelledAt: string | null;
  cancelledBy: { id: string; name: string } | null;
  cancelReason: CancelReason | null;
  student: StudentSummaryDto;
  section: {
    id: string;
    sectionCode: string;
    status: SectionStatus;
    course: { code: string; titleEn: string; titleKm: string | null };
    term: { code: string; nameEn: string; nameKm: string | null };
  };
}

export interface SectionRosterDto {
  section: {
    id: string;
    sectionCode: string;
    status: SectionStatus;
    capacity: number;
    /** Counted from the very rows listed below, so the number and the list can never disagree. */
    activeRegistrations: number;
    seatsRemaining: number;
    course: { code: string; titleEn: string; titleKm: string | null };
    term: { code: string; nameEn: string; nameKm: string | null };
    registrationOpensAt: string;
    registrationClosesAt: string;
    windowState: RegistrationWindowState;
  };
  /** Active registrations first, then the history, each newest first. */
  registrations: AdminRegistrationDto[];
}

/**
 * One line of the roster page. Only what the page shows: no email, no authentication field, no who-registered detail.
 * `studentId` is the account id, used only to link to the student's profile; it is never displayed.
 */
export interface RosterRowDto {
  registrationId: string;
  studentId: string;
  /** The EduSchedule student ID (EDU-BBU-YYYY-NNNNNN or EDU-EXT-YYYY-NNNNNN). */
  systemStudentId: string | null;
  name: string;
  /** The profile photo's file name (the cache key of the picture; never a path), or null when there is none. */
  photoFile: string | null;
  studentType: "BBU" | "EXTERNAL" | null;
  /** The student's current department, if they have one. */
  department: string | null;
  status: RegistrationStatus;
  source: RegistrationActor;
  /** ISO text. */
  registeredAt: string;
  cancelledAt: string | null;
  cancelReason: CancelReason | null;
}

export interface SectionRosterViewDto {
  section: {
    id: string;
    sectionCode: string;
    status: SectionStatus;
    instructorName: string | null;
    capacity: number;
    /** Counted from the very rows in `students`, so the number and the list can never disagree. */
    activeRegistrations: number;
    seatsRemaining: number;
    course: { code: string; titleEn: string; titleKm: string | null };
    term: { code: string; nameEn: string; nameKm: string | null };
  };
  /** The ACTIVE registrations, by student name. These are the only ones that count towards the seats. */
  students: RosterRowDto[];
  /** The cancelled registrations (kept as history), the most recently cancelled first. Never counted as active. */
  history: RosterRowDto[];
}

export interface EnrollmentRowDto {
  sectionId: string;
  sectionCode: string;
  status: SectionStatus;
  capacity: number;
  activeRegistrations: number;
  cancelledRegistrations: number;
  seatsRemaining: number;
  course: { code: string; titleEn: string; titleKm: string | null };
  term: { code: string; nameEn: string; nameKm: string | null };
}

const studentSelect = { id: true, name: true, email: true, studentType: true, systemStudentId: true, universityStudentId: true } as const;

const adminRegistrationSelect = {
  id: true,
  status: true,
  source: true,
  registeredAt: true,
  cancelledAt: true,
  cancelReason: true,
  student: { select: studentSelect },
  registeredBy: { select: { id: true, name: true } },
  cancelledBy: { select: { id: true, name: true } },
  section: {
    select: {
      id: true,
      sectionCode: true,
      status: true,
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, nameEn: true, nameKm: true } },
    },
  },
} as const;

type AdminRegistrationRow = Prisma.RegistrationGetPayload<{ select: typeof adminRegistrationSelect }>;

function toAdminRegistrationDto(row: AdminRegistrationRow): AdminRegistrationDto {
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    registeredAt: row.registeredAt.toISOString(),
    registeredBy: row.registeredBy,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelledBy: row.cancelledBy,
    cancelReason: row.cancelReason,
    student: row.student,
    section: row.section,
  };
}

// --- Registering and cancelling -------------------------------------------------------------------------

/**
 * An administrator registers a student into a section. The student must exist and be a STUDENT; a student who
 * still has a temporary password is fine (admin-provisioned students start that way). The registration window is
 * not checked, but nothing else is relaxed: the section must be PUBLISHED, and neither capacity nor either
 * duplicate rule can be bypassed. The administrator is recorded as the registrar (source ADMIN).
 *
 * The rules and the write are the same `registerLocked` the student path uses, inside the same section lock.
 */
export async function adminRegisterStudent(
  actorId: string,
  rawInput: unknown,
  options: AdminOptions = {},
): Promise<AdminRegistrationDto> {
  await requireAdmin(actorId);
  const { studentId, sectionId } = parseAdminRegisterInput(rawInput);

  // An unknown account and an account that is not a student look the same, so this reveals nothing about accounts.
  const student = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true } });
  if (!student || !adminRegistrationTargetEligibility(student).eligible) {
    throw new RegistrationError("VALIDATION", { fieldErrors: { studentId: "invalidChoice" } });
  }

  const clock = options.clock ?? systemClock;
  return withSectionLock(sectionId, options, async (tx) => {
    const created = await registerLocked(tx, { by: "ADMIN", studentId, registeredById: actorId, sectionId, clock });
    await recordRegistrationAdded(tx, { actorId, studentId, facts: factsOf(created), by: "ADMIN", at: new Date(created.registeredAt) });
    const row = await tx.registration.findUniqueOrThrow({ where: { id: created.id }, select: adminRegistrationSelect });
    return toAdminRegistrationDto(row);
  });
}

/**
 * An administrator cancels a registration, at any time (also after the registration window has closed). The
 * registration is kept as history: its status becomes CANCELLED with the reason ADMIN and this administrator as
 * the canceller. It is never deleted and never reactivated.
 */
export async function adminCancelRegistration(
  actorId: string,
  registrationId: unknown,
  options: AdminOptions = {},
): Promise<AdminRegistrationDto> {
  await requireAdmin(actorId);
  const id = parseEntityId(registrationId);

  // Only to learn which section to lock. The section of a registration never changes; everything is decided again under the lock.
  const found = await prisma.registration.findUnique({ where: { id }, select: { sectionId: true } });
  if (!found) throw new RegistrationError("NOT_FOUND");

  const clock = options.clock ?? systemClock;
  return withSectionLock(found.sectionId, options, async (tx) => {
    const now = clock();
    const current = await tx.registration.findUnique({
      where: { id },
      select: { status: true, section: { select: { term: { select: { registrationClosesAt: true } } } } },
    });
    if (!current) throw new RegistrationError("NOT_FOUND");

    const decision = evaluateCancellation({
      by: "ADMIN",
      status: current.status,
      closesAt: current.section.term.registrationClosesAt,
      now,
    });
    if (!decision.allowed) throw new RegistrationError(decision.refusal);

    // Guarded by the status that was checked. Under the lock it always matches; if it ever does not, nothing is written.
    const result = await tx.registration.updateMany({
      where: { id, status: "ACTIVE" },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelReason: cancelReasonFor("ADMIN") },
    });
    if (result.count !== 1) throw new RegistrationError("REGISTRATION_NOT_ACTIVE");

    const row = await tx.registration.findUniqueOrThrow({ where: { id }, select: adminRegistrationSelect });
    await recordRegistrationCancelled(tx, { actorId, studentId: row.student.id, facts: factsOfAdminRow(row), by: "ADMIN", at: now });
    return toAdminRegistrationDto(row);
  });
}

function factsOfAdminRow(row: AdminRegistrationRow): RegistrationFacts {
  return {
    registrationId: row.id,
    sectionId: row.section.id,
    courseCode: row.section.course.code,
    courseTitleEn: row.section.course.titleEn,
    courseTitleKm: row.section.course.titleKm,
    sectionCode: row.section.sectionCode,
    termCode: row.section.term.code,
  };
}

/**
 * An administrator moves a student from the section of one of their ACTIVE registrations to another section of the
 * SAME course and term, in ONE transaction that holds both section locks:
 *  - the old registration is cancelled (kept as history, reason ADMIN) and a new ACTIVE one is created in the target
 *    and linked to it (previous_registration_id), so the history shows the move;
 *  - the new registration goes through the same rules as any registration: the target must be PUBLISHED, must have a
 *    free seat, the student must not already be in it, and the student must not be suspended. The registration
 *    window is not checked (an administrator may change a section after it closed), nothing else is relaxed;
 *  - if any rule fails, nothing is written: the student keeps the original registration and its seat;
 *  - the reason and an optional note are recorded in the activity log, and the student gets an in-app notification.
 */
export async function adminChangeSection(
  actorId: string,
  registrationId: unknown,
  rawInput: unknown,
  options: AdminOptions = {},
): Promise<AdminRegistrationDto> {
  await requireAdmin(actorId);
  const oldId = parseEntityId(registrationId);
  const parsed = sectionChangeSchema.safeParse(rawInput);
  if (!parsed.success) throw new RegistrationError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const { newSectionId, reason, note } = parsed.data;

  // Only to learn which sections to lock. Everything is decided again under the locks.
  const found = await prisma.registration.findUnique({ where: { id: oldId }, select: { sectionId: true, studentId: true } });
  if (!found) throw new RegistrationError("NOT_FOUND");
  if (found.sectionId === newSectionId) throw new RegistrationError("SAME_SECTION");

  const clock = options.clock ?? systemClock;
  return withSectionsLock([found.sectionId, newSectionId], options, async (tx) => {
    const now = clock();
    const current = await tx.registration.findUnique({
      where: { id: oldId },
      select: { ...adminRegistrationSelect, courseId: true, termId: true },
    });
    if (!current) throw new RegistrationError("NOT_FOUND");
    if (current.status !== "ACTIVE") throw new RegistrationError("REGISTRATION_NOT_ACTIVE");
    if (current.section.id === newSectionId) throw new RegistrationError("SAME_SECTION");

    const target = await tx.section.findUnique({ where: { id: newSectionId }, select: { courseId: true, termId: true } });
    if (!target) throw new RegistrationError("NOT_FOUND");
    // A section change stays inside the same course and term; anything else is a different registration.
    if (target.courseId !== current.courseId || target.termId !== current.termId) {
      throw new RegistrationError("VALIDATION", { fieldErrors: { newSectionId: "invalidChoice" } });
    }

    const cancelled = await tx.registration.updateMany({
      where: { id: oldId, status: "ACTIVE" },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelReason: cancelReasonFor("ADMIN") },
    });
    if (cancelled.count !== 1) throw new RegistrationError("REGISTRATION_NOT_ACTIVE");

    const created = await registerLocked(tx, {
      by: "ADMIN",
      studentId: current.student.id,
      registeredById: actorId,
      sectionId: newSectionId,
      clock,
      previousRegistrationId: oldId,
    });
    await recordSectionChanged(tx, {
      actorId,
      studentId: current.student.id,
      from: factsOfAdminRow(current),
      to: factsOf(created),
      reason,
      note: note ?? null,
      at: now,
    });
    const row = await tx.registration.findUniqueOrThrow({ where: { id: created.id }, select: adminRegistrationSelect });
    return toAdminRegistrationDto(row);
  });
}

// --- Reading --------------------------------------------------------------------------------------------

/**
 * One section with every registration it has ever had: active ones first, then the history. The count of
 * active registrations is taken from the same rows that are returned. For display; it is not locked.
 */
export async function getSectionRoster(
  actorId: string,
  sectionId: unknown,
  options: { clock?: Clock } = {},
): Promise<SectionRosterDto> {
  await requireAdmin(actorId);
  const id = parseEntityId(sectionId);
  const now = (options.clock ?? systemClock)();

  const section = await prisma.section.findUnique({
    where: { id },
    select: {
      id: true,
      sectionCode: true,
      status: true,
      capacity: true,
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, nameEn: true, nameKm: true, registrationOpensAt: true, registrationClosesAt: true } },
      registrations: { select: adminRegistrationSelect, orderBy: [{ registeredAt: "desc" }, { id: "asc" }] },
    },
  });
  if (!section) throw new RegistrationError("NOT_FOUND");

  const active = section.registrations.filter((row) => row.status === "ACTIVE");
  const history = section.registrations.filter((row) => row.status !== "ACTIVE");
  const window = { opensAt: section.term.registrationOpensAt, closesAt: section.term.registrationClosesAt };

  return {
    section: {
      id: section.id,
      sectionCode: section.sectionCode,
      status: section.status,
      capacity: section.capacity,
      activeRegistrations: active.length,
      seatsRemaining: seatsRemaining(section.capacity, active.length),
      course: section.course,
      term: { code: section.term.code, nameEn: section.term.nameEn, nameKm: section.term.nameKm },
      registrationOpensAt: window.opensAt.toISOString(),
      registrationClosesAt: window.closesAt.toISOString(),
      windowState: registrationWindowState(window, now),
    },
    registrations: [...active, ...history].map(toAdminRegistrationDto),
  };
}

const rosterRowSelect = {
  id: true,
  status: true,
  source: true,
  registeredAt: true,
  cancelledAt: true,
  cancelReason: true,
  student: { select: { id: true, name: true, photoFile: true, systemStudentId: true, studentType: true, department: { select: { name: true } } } },
} as const;

type RosterRow = Prisma.RegistrationGetPayload<{ select: typeof rosterRowSelect }>;

function toRosterRowDto(row: RosterRow): RosterRowDto {
  return {
    registrationId: row.id,
    studentId: row.student.id,
    systemStudentId: row.student.systemStudentId,
    name: row.student.name,
    photoFile: row.student.photoFile,
    studentType: row.student.studentType,
    department: row.student.department?.name ?? null,
    status: row.status,
    source: row.source,
    registeredAt: row.registeredAt.toISOString(),
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelReason: row.cancelReason,
  };
}

/**
 * The roster page's data: one section and the students registered in it. ADMIN only, re-checked in the database like every function
 * here, and it returns only what the page shows (see {@link RosterRowDto}); the student's email and every other field stay on the server.
 * The numbers follow the same rules as {@link getSectionRoster}: only ACTIVE registrations count, and the seats left come from the domain's
 * `seatsRemaining`. Nothing is written.
 */
export async function getSectionRosterView(actorId: string, sectionId: unknown): Promise<SectionRosterViewDto> {
  await requireAdmin(actorId);
  const id = parseEntityId(sectionId);

  const section = await prisma.section.findUnique({
    where: { id },
    select: {
      id: true,
      sectionCode: true,
      status: true,
      ...instructorNameSelect,
      capacity: true,
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, nameEn: true, nameKm: true } },
      registrations: { select: rosterRowSelect, orderBy: [{ student: { name: "asc" } }, { id: "asc" }] },
    },
  });
  if (!section) throw new RegistrationError("NOT_FOUND");

  const students = section.registrations.filter((row) => row.status === "ACTIVE").map(toRosterRowDto);
  const history = section.registrations
    .filter((row) => row.status !== "ACTIVE")
    .map(toRosterRowDto)
    .sort((a, b) => (b.cancelledAt ?? "").localeCompare(a.cancelledAt ?? "") || a.name.localeCompare(b.name) || a.registrationId.localeCompare(b.registrationId));

  return {
    section: {
      id: section.id,
      sectionCode: section.sectionCode,
      status: section.status,
      instructorName: shownInstructorName(section),
      capacity: section.capacity,
      activeRegistrations: students.length,
      seatsRemaining: seatsRemaining(section.capacity, students.length),
      course: section.course,
      term: section.term,
    },
    students,
    history,
  };
}

/**
 * Every section (draft, published and cancelled), newest term first and then by course and section code, with
 * its enrollment against its capacity. For display; it is not locked.
 */
export async function listEnrollmentOverview(
  actorId: string,
  filter: { termId?: string | undefined } = {},
): Promise<EnrollmentRowDto[]> {
  await requireAdmin(actorId);
  const termWhere = filter.termId ? { termId: filter.termId } : {};
  // The relation filter exists only when a term was chosen: with no term there is no filter at all, not an empty one.
  const registrationWhere = filter.termId ? { section: { termId: filter.termId } } : {};

  const [sections, counts] = await Promise.all([
    prisma.section.findMany({
      where: termWhere,
      select: {
        id: true,
        sectionCode: true,
        status: true,
        capacity: true,
        course: { select: { code: true, titleEn: true, titleKm: true } },
        term: { select: { code: true, nameEn: true, nameKm: true } },
      },
      orderBy: [{ term: { startDate: "desc" } }, { course: { code: "asc" } }, { sectionCode: "asc" }],
    }),
    prisma.registration.groupBy({
      by: ["sectionId", "status"],
      where: registrationWhere,
      _count: { _all: true },
    }),
  ]);

  const countOf = (sectionId: string, status: RegistrationStatus) =>
    counts.find((row) => row.sectionId === sectionId && row.status === status)?._count._all ?? 0;

  return sections.map((section) => {
    const active = countOf(section.id, "ACTIVE");
    return {
      sectionId: section.id,
      sectionCode: section.sectionCode,
      status: section.status,
      capacity: section.capacity,
      activeRegistrations: active,
      cancelledRegistrations: countOf(section.id, "CANCELLED"),
      seatsRemaining: seatsRemaining(section.capacity, active),
      course: section.course,
      term: section.term,
    };
  });
}

/** The most students one search returns. */
export const STUDENT_SEARCH_LIMIT = 5;

/**
 * Finds students to register. The text must match EXACTLY, never partially: an email address (letter case does
 * not matter; emails are stored in lower case) or a BBU student ID (letter case matters, because IDs are stored
 * as entered). Only STUDENT accounts are returned, at most {@link STUDENT_SEARCH_LIMIT}, ordered by name.
 */
export async function findStudents(actorId: string, rawQuery: unknown): Promise<StudentSummaryDto[]> {
  await requireAdmin(actorId);
  const query = parseStudentQuery(rawQuery);

  return prisma.user.findMany({
    // An exact match on the email, the EduSchedule ID, the University ID or the legacy ID. The EduSchedule ID is always upper case, so
    // its letter case is ignored by upper-casing the text (a case-insensitive "equals" would be an ILIKE, where % and _ are wildcards).
    where: {
      role: "STUDENT",
      OR: [{ email: query.toLowerCase() }, { systemStudentId: query.toUpperCase() }, { universityStudentId: query }, { studentCode: query }],
    },
    select: studentSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: STUDENT_SEARCH_LIMIT,
  });
}

// --- One student's registrations -----------------------------------------------------------------------

export interface StudentRegistrationDto extends AdminRegistrationDto {
  /** The registration this one replaced in a section change, or null. */
  replacesRegistrationId: string | null;
  /** The registration that replaced this one in a section change, or null. */
  replacedByRegistrationId: string | null;
}

const studentRegistrationSelect = {
  ...adminRegistrationSelect,
  previousRegistrationId: true,
  replacedBy: { select: { id: true } },
} as const;

/** Every registration a student has ever had: active ones first, then the history, each newest first. */
export async function listStudentRegistrations(actorId: string, studentId: unknown): Promise<StudentRegistrationDto[]> {
  await requireAdmin(actorId);
  const id = parseEntityId(studentId);
  const rows = await prisma.registration.findMany({
    where: { studentId: id },
    select: studentRegistrationSelect,
    orderBy: [{ registeredAt: "desc" }, { id: "asc" }],
  });
  const ordered = [...rows.filter((r) => r.status === "ACTIVE"), ...rows.filter((r) => r.status !== "ACTIVE")];
  return ordered.map((row) => ({
    ...toAdminRegistrationDto(row),
    replacesRegistrationId: row.previousRegistrationId,
    replacedByRegistrationId: row.replacedBy?.id ?? null,
  }));
}

export interface SectionChoiceDto {
  id: string;
  sectionCode: string;
  capacity: number;
  seatsRemaining: number;
  course: { id: string; code: string; titleEn: string; titleKm: string | null };
  term: { id: string; code: string; nameEn: string; nameKm: string | null };
  windowState: RegistrationWindowState;
  /** The student already has an ACTIVE registration in this very section. */
  studentInSection: boolean;
  /** The student has an ACTIVE registration for this course and term (in this or another section). */
  studentInCourseTerm: boolean;
}

/**
 * The PUBLISHED sections an administrator can choose from for a student, with what already blocks each one. Only
 * published sections are returned (draft and cancelled ones can never be chosen). Display information: the real
 * decision is made again, under the lock, when the change is saved.
 */
export async function listSectionChoices(
  actorId: string,
  studentId: unknown,
  options: { clock?: Clock } = {},
): Promise<SectionChoiceDto[]> {
  await requireAdmin(actorId);
  const id = parseEntityId(studentId);
  const now = (options.clock ?? systemClock)();
  const [sections, mine] = await Promise.all([
    prisma.section.findMany({
      where: { status: "PUBLISHED" },
      select: {
        id: true,
        sectionCode: true,
        capacity: true,
        courseId: true,
        termId: true,
        course: { select: { id: true, code: true, titleEn: true, titleKm: true } },
        term: { select: { id: true, code: true, nameEn: true, nameKm: true, registrationOpensAt: true, registrationClosesAt: true } },
        _count: { select: { registrations: { where: { status: "ACTIVE" } } } },
      },
      orderBy: [{ term: { startDate: "desc" } }, { course: { code: "asc" } }, { sectionCode: "asc" }],
    }),
    prisma.registration.findMany({ where: { studentId: id, status: "ACTIVE" }, select: { sectionId: true, courseId: true, termId: true } }),
  ]);
  return sections.map((section) => ({
    id: section.id,
    sectionCode: section.sectionCode,
    capacity: section.capacity,
    seatsRemaining: seatsRemaining(section.capacity, section._count.registrations),
    course: section.course,
    term: { id: section.term.id, code: section.term.code, nameEn: section.term.nameEn, nameKm: section.term.nameKm },
    windowState: registrationWindowState(
      { opensAt: section.term.registrationOpensAt, closesAt: section.term.registrationClosesAt },
      now,
    ),
    studentInSection: mine.some((r) => r.sectionId === section.id),
    studentInCourseTerm: mine.some((r) => r.courseId === section.courseId && r.termId === section.termId),
  }));
}
