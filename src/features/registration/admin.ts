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
import { prisma } from "@/server/db";
import { parseAdminRegisterInput, parseEntityId, parseStudentQuery } from "./admin-schemas";
import { RegistrationError } from "./errors";
import { withSectionLock, type LockOptions } from "./locking";
import { registerLocked } from "./registrations";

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
  bbuStudentId: string | null;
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

const studentSelect = { id: true, name: true, email: true, studentType: true, bbuStudentId: true } as const;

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
    where: { role: "STUDENT", OR: [{ email: query.toLowerCase() }, { bbuStudentId: query }] },
    select: studentSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: STUDENT_SEARCH_LIMIT,
  });
}
