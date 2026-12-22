import "server-only";
import { canTransition, editableSectionFields, scheduleEditable, sourcesFor, type SectionField, type SectionStatus } from "@/domain/catalog";
import { sameSchedule } from "@/domain/schedule";
import { isCapacityChangeAllowed, systemClock, type Clock } from "@/domain/registration";
import { Prisma } from "@/generated/prisma/client";
import { RegistrationError } from "@/features/registration/errors";
import { findSectionScheduleClashes } from "@/features/registration/registrations";
import { recordSectionCancelled } from "@/features/registration/events";
import { withBoundedLocks, withSectionLock, type LockOptions } from "@/features/registration/locking";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { reserveClassrooms } from "./classroom-booking";
import { catalogCodeFor, CatalogError } from "./errors";
import { reserveInstructor } from "./instructor-booking";
import { instructorNameSelect, shownInstructorName } from "./instructor-name";
import { meetingOrder, sectionMeetingSelect, toMeetingData, toPlaceData, toSectionMeeting, type SectionMeetingDto } from "./meetings";
import { sectionInputSchema, type SectionInput } from "./schemas";

/**
 * The only section fields that ever leave the server: the section itself plus a short summary of its
 * course and term (enough to display it). No timestamps other than the publish time, no internal columns.
 */
export interface SectionDto {
  id: string;
  courseId: string;
  termId: string;
  sectionCode: string;
  capacity: number;
  /** Which instructor from the list teaches it (null: nobody yet, or a name typed by hand). */
  instructorId: string | null;
  /** Who teaches it, as shown: that instructor's current name, or the typed name, or null. */
  instructorName: string | null;
  status: SectionStatus;
  /** ISO text of when it was published. Kept after cancellation; null if it was never published. */
  publishedAt: string | null;
  /** When it meets each week, Monday first. Empty means "no fixed time". */
  meetings: SectionMeetingDto[];
  course: { code: string; titleEn: string; titleKm: string | null };
  term: { code: string; nameEn: string; nameKm: string | null };
}

const sectionSelect = {
  id: true,
  courseId: true,
  termId: true,
  sectionCode: true,
  capacity: true,
  instructorId: true,
  ...instructorNameSelect,
  status: true,
  publishedAt: true,
  meetings: { select: sectionMeetingSelect, orderBy: meetingOrder },
  course: { select: { code: true, titleEn: true, titleKm: true } },
  term: { select: { code: true, nameEn: true, nameKm: true } },
} as const;

type SectionRow = Prisma.SectionGetPayload<{ select: typeof sectionSelect }>;

function toDto(row: SectionRow): SectionDto {
  return {
    id: row.id,
    courseId: row.courseId,
    termId: row.termId,
    sectionCode: row.sectionCode,
    capacity: row.capacity,
    instructorId: row.instructorId,
    instructorName: shownInstructorName(row),
    status: row.status,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    meetings: row.meetings.map(toSectionMeeting),
    course: row.course,
    term: row.term,
  };
}

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseSectionInput(raw: unknown): SectionInput {
  const parsed = sectionInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  }
  // An instructor from the list OR a typed name, never both (the database refuses both).
  return parsed.data.instructorId === null ? parsed.data : { ...parsed.data, instructorName: null };
}

/** The chosen course, term or instructor does not exist. Say which, so the form can point at the right field. */
async function missingReferenceError(input: SectionInput): Promise<CatalogError> {
  const [course, term, instructor] = await Promise.all([
    prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } }),
    prisma.term.findUnique({ where: { id: input.termId }, select: { id: true } }),
    input.instructorId === null ? null : prisma.instructor.findUnique({ where: { id: input.instructorId }, select: { id: true } }),
  ]);
  const fieldErrors: Record<string, string> = {};
  if (!course) fieldErrors.courseId = "invalidChoice";
  if (!term) fieldErrors.termId = "invalidChoice";
  if (input.instructorId !== null && !instructor) fieldErrors.instructorId = "invalidChoice";
  return new CatalogError("VALIDATION", { fieldErrors });
}

async function translateWriteError(error: unknown, input: SectionInput): Promise<never> {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Unique (course, term, section code): the same code twice for one course in one term.
    if (error.code === "P2002") throw new CatalogError("SECTION_CODE_TAKEN");
    // Foreign key: the course, the term or the instructor does not exist.
    if (error.code === "P2003") throw await missingReferenceError(input);
  }
  throw error;
}

function isNoMatchingRecord(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

/** All sections, optionally for one term. Newest term first, then course code, then section code. ADMIN only. */
export async function listSections(actorId: string, filter: { termId?: string | undefined } = {}): Promise<SectionDto[]> {
  await assertAdmin(actorId);
  const rows = await prisma.section.findMany({
    where: filter.termId ? { termId: filter.termId } : {},
    select: sectionSelect,
    orderBy: [{ term: { startDate: "desc" } }, { course: { code: "asc" } }, { sectionCode: "asc" }],
  });
  return rows.map(toDto);
}

/** One section, or null when no section has this id. ADMIN only. */
export async function findSection(actorId: string, id: string): Promise<SectionDto | null> {
  await assertAdmin(actorId);
  const row = await prisma.section.findUnique({ where: { id }, select: sectionSelect });
  return row ? toDto(row) : null;
}

/**
 * Create a section. ADMIN only. It always starts as a DRAFT with no publish time: status and
 * publish time are not part of the input, so a client cannot choose them. Its classrooms and its instructor must be
 * free (CLASSROOM_CONFLICT or INSTRUCTOR_CONFLICT otherwise), and are held from now on, even while the section is a draft.
 */
export async function createSection(actorId: string, rawInput: unknown, options: LockOptions = {}): Promise<SectionDto> {
  await assertAdmin(actorId);
  const data = parseSectionInput(rawInput);
  const { meetings, ...fields } = data;
  try {
    return await translatingLockErrors(() =>
      withBoundedLocks(options, async (tx) => {
        await reserveClassrooms(tx, { sectionId: null, termId: data.termId, meetings });
        await reserveInstructor(tx, { sectionId: null, termId: data.termId, instructorId: data.instructorId, keptInstructorId: null, meetings });
        return toDto(await tx.section.create({ data: { ...fields, meetings: { create: meetings.map(toMeetingData) } }, select: sectionSelect }));
      }),
    );
  } catch (error) {
    return translateWriteError(error, data);
  }
}

const SECTION_FIELDS: readonly SectionField[] = ["courseId", "termId", "sectionCode", "capacity", "instructorId", "instructorName"];

/** What an update compares the request with: the section's own fields and its current meetings. */
const currentSelect = {
  status: true,
  courseId: true,
  termId: true,
  sectionCode: true,
  capacity: true,
  instructorId: true,
  instructorName: true,
  meetings: { select: sectionMeetingSelect, orderBy: meetingOrder },
} as const;

/** The section's own fields an update may write (the meetings are written separately). */
type SectionScalarChanges = Partial<Omit<SectionInput, "meetings">>;

/** The meetings the request holds, as the domain's type. */
const requested = (data: SectionInput): SectionMeetingDto[] =>
  data.meetings.map((m) => ({ day: m.day, startTime: m.startTime, endTime: m.endTime, classroomId: m.classroomId, room: m.room, building: m.building }));

/**
 * Translates the errors of the locks themselves into catalog codes: a missing section stays NOT_FOUND and a lock
 * timeout is BUSY. Anything else (a CatalogError, a database error) passes through unchanged.
 */
async function translatingLockErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof RegistrationError) throw new CatalogError(catalogCodeFor(error.code));
    throw error;
  }
}

/** Runs `work` under the section row lock (the same lock every registration change takes). */
async function runLocked<T>(
  sectionId: string,
  options: LockOptions,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return translatingLockErrors(() => withSectionLock(sectionId, options, work));
}

/**
 * The write of a PUBLISHED section's capacity, instructor and rooms, under the section lock. Registering takes the same lock, so
 * whichever of the two runs second sees the other's committed result: capacity is never set below the number
 * of ACTIVE registrations, and a registration never lands in a section that no longer has room. The meeting DAYS and TIMES
 * cannot change here (see scheduleEditable): only the place of each existing meeting can, to a classroom that is free then.
 *
 * The one exception is the FIRST schedule of a section that has no meetings at all. Everything is then decided under the lock, in this
 * one transaction: the new meetings are checked against every registered student's other classes in the term, and if any student would
 * be in two places at once nothing is written (STUDENT_SCHEDULE_CONFLICT). Once saved, the days and times are locked like any other.
 */
async function updatePublishedCapacity(id: string, data: SectionInput, changes: SectionScalarChanges, options: LockOptions): Promise<SectionDto> {
  try {
    return await runLocked(id, options, async (tx) => {
      // Read again, now that nobody else can change the section: the first read was made without the lock.
      const now = await tx.section.findUnique({ where: { id }, select: currentSelect });
      if (!now) throw new CatalogError("NOT_FOUND");
      if (now.status === "CANCELLED") throw new CatalogError("SECTION_CANCELLED");
      if (now.status !== "PUBLISHED") throw new CatalogError("INVALID_TRANSITION");

      const editable = editableSectionFields(now.status);
      if (SECTION_FIELDS.some((field) => !editable.includes(field) && data[field] !== now[field])) {
        throw new CatalogError("PUBLISHED_LOCKED");
      }
      // The days and times must be exactly the ones it has (the form sends them back unchanged) -- unless it has none yet.
      const firstSchedule = scheduleEditable(now.status, now.meetings.length) && data.meetings.length > 0;
      if (!firstSchedule && !sameSchedule(requested(data), now.meetings.map(toSectionMeeting))) throw new CatalogError("PUBLISHED_LOCKED");
      if (firstSchedule) {
        const clashes = await findSectionScheduleClashes(tx, { sectionId: id, termId: now.termId, meetings: requested(data) });
        if (clashes.first) {
          const { studentName, conflict } = clashes.first;
          throw new CatalogError("STUDENT_SCHEDULE_CONFLICT", { clash: { studentCount: clashes.studentCount, studentName, ...conflict } });
        }
      }

      // Saving the capacity it already has is always fine; any other value must still hold every ACTIVE registration.
      if (data.capacity !== now.capacity) {
        const active = await tx.registration.count({ where: { sectionId: id, status: "ACTIVE" } });
        if (!isCapacityChangeAllowed(data.capacity, active)) throw new CatalogError("CAPACITY_BELOW_ENROLLMENT");
      }

      await reserveClassrooms(tx, { sectionId: id, termId: now.termId, meetings: requested(data) });
      await reserveInstructor(tx, { sectionId: id, termId: now.termId, instructorId: data.instructorId, keptInstructorId: now.instructorId, meetings: requested(data) });
      await tx.section.update({ where: { id, status: "PUBLISHED" }, data: changes });
      if (firstSchedule) {
        await tx.sectionMeeting.createMany({ data: data.meetings.map((m) => ({ sectionId: id, ...toMeetingData(m) })) });
      } else {
        // Each meeting is found by its day and start (unique within a section); only its place is written.
        for (const meeting of data.meetings) {
          await tx.sectionMeeting.updateMany({
            where: { sectionId: id, dayOfWeek: meeting.day, startTime: toMeetingData(meeting).startTime },
            data: toPlaceData(meeting),
          });
        }
      }
      return toDto(await tx.section.findUniqueOrThrow({ where: { id }, select: sectionSelect }));
    });
  } catch (error) {
    return translateWriteError(error, data);
  }
}

/**
 * Update a section. ADMIN only.
 *  - DRAFT: every field may change, and the meetings are replaced.
 *  - PUBLISHED: capacity, instructor and the room and building of each meeting. Any change to course, term, section code or
 *    to a meeting's day or times fails with PUBLISHED_LOCKED and nothing is written. The one exception: a published section with
 *    no meetings can be given its first schedule, if no registered student would then have two classes at once. Sending the unchanged values is fine
 *    (that is what the form does). The capacity can never be set below the number of ACTIVE registrations
 *    (CAPACITY_BELOW_ENROLLMENT).
 *  - CANCELLED: read-only.
 * In every status a classroom and an instructor from the list must be free at the meetings' times (CLASSROOM_CONFLICT and
 * INSTRUCTOR_CONFLICT; see booking.ts).
 * The write is guarded by the status that was checked ("... WHERE id = ? AND status = ?"), so if another
 * admin publishes or cancels in between, nothing is written and the right error is reported instead.
 * A PUBLISHED section is written under the section lock; a DRAFT cannot have registrations, so it is not.
 */
export async function updateSection(
  actorId: string,
  id: string,
  rawInput: unknown,
  options: LockOptions = {},
): Promise<SectionDto> {
  await assertAdmin(actorId);
  const data = parseSectionInput(rawInput);

  const current = await prisma.section.findUnique({ where: { id }, select: currentSelect });
  if (!current) throw new CatalogError("NOT_FOUND");
  if (current.status === "CANCELLED") throw new CatalogError("SECTION_CANCELLED");

  const editable = editableSectionFields(current.status);
  const lockedChanged = SECTION_FIELDS.some((field) => !editable.includes(field) && data[field] !== current[field]);
  if (lockedChanged) throw new CatalogError("PUBLISHED_LOCKED");
  // The days and times follow the same rule as the fields above: they can only change while it is a draft (or be set once in a published section that has none).
  if (!scheduleEditable(current.status, current.meetings.length) && !sameSchedule(requested(data), current.meetings.map(toSectionMeeting))) throw new CatalogError("PUBLISHED_LOCKED");

  const changes = Object.fromEntries(editable.map((field) => [field, data[field]])) as SectionScalarChanges;

  if (current.status === "PUBLISHED") return updatePublishedCapacity(id, data, changes, options);

  try {
    // A draft: its fields and its whole list of meetings are replaced together, or not at all. The write is guarded by the
    // status that was checked, so a section published in the meantime is not touched.
    return await translatingLockErrors(() =>
      withBoundedLocks(options, async (tx) => {
        // First of all: it also locks the row, so the section comes before its term, classrooms and instructor in the lock order.
        await tx.section.update({ where: { id, status: current.status }, data: changes });
        await reserveClassrooms(tx, { sectionId: id, termId: data.termId, meetings: requested(data) });
        await reserveInstructor(tx, { sectionId: id, termId: data.termId, instructorId: data.instructorId, keptInstructorId: current.instructorId, meetings: requested(data) });
        await tx.sectionMeeting.deleteMany({ where: { sectionId: id } });
        if (data.meetings.length > 0) await tx.sectionMeeting.createMany({ data: data.meetings.map((m) => ({ sectionId: id, ...toMeetingData(m) })) });
        return toDto(await tx.section.findUniqueOrThrow({ where: { id }, select: sectionSelect }));
      }),
    );
  } catch (error) {
    if (isNoMatchingRecord(error)) {
      // The row changed (or vanished) between the check and the write. Report what it is now.
      const now = await prisma.section.findUnique({ where: { id }, select: { status: true } });
      if (!now) throw new CatalogError("NOT_FOUND");
      if (now.status === "CANCELLED") throw new CatalogError("SECTION_CANCELLED");
      if (now.status === "PUBLISHED" && current.status === "DRAFT") throw new CatalogError("PUBLISHED_LOCKED");
      throw new CatalogError("INVALID_TRANSITION");
    }
    return translateWriteError(error, data);
  }
}

/**
 * DRAFT -> PUBLISHED. Sets the publish time, once. ADMIN only. One atomic guarded statement, and no section
 * lock: a draft has no registrations, so publishing cannot conflict with one.
 */
export async function publishSection(actorId: string, id: string): Promise<SectionDto> {
  await assertAdmin(actorId);
  try {
    return toDto(
      await prisma.section.update({
        where: { id, status: { in: sourcesFor("PUBLISHED") } },
        data: { status: "PUBLISHED", publishedAt: new Date() },
        select: sectionSelect,
      }),
    );
  } catch (error) {
    if (isNoMatchingRecord(error)) {
      const exists = await prisma.section.findUnique({ where: { id }, select: { id: true } });
      throw new CatalogError(exists ? "INVALID_TRANSITION" : "NOT_FOUND");
    }
    throw error;
  }
}

/**
 * DRAFT or PUBLISHED -> CANCELLED. Final. ADMIN only.
 *
 * ONE transaction, under the section lock, cancels the section AND every ACTIVE registration in it. The
 * registrations keep their history: their status becomes CANCELLED with the reason SECTION_CANCELLED, this
 * admin as the canceller and one shared timestamp (the clock is read once, after the lock is granted). If any
 * part fails, nothing is changed. The publish time of a section that was published is kept.
 */
export async function cancelSection(
  actorId: string,
  id: string,
  options: LockOptions & { clock?: Clock } = {},
): Promise<SectionDto> {
  await assertAdmin(actorId);
  const clock = options.clock ?? systemClock;
  return runLocked(id, options, async (tx) => {
    const now = clock();
    const current = await tx.section.findUnique({ where: { id }, select: { status: true } });
    if (!current) throw new CatalogError("NOT_FOUND");
    if (!canTransition(current.status, "CANCELLED")) throw new CatalogError("INVALID_TRANSITION");

    const section = await tx.section.update({ where: { id }, data: { status: "CANCELLED" }, select: sectionSelect });
    // The students who are about to lose their seat, so each can be told (read under the lock: nobody can join now).
    const affected = await tx.registration.findMany({ where: { sectionId: id, status: "ACTIVE" }, select: { id: true, studentId: true } });
    // One statement: every row gets the same reason, canceller and time.
    await tx.registration.updateMany({
      where: { sectionId: id, status: "ACTIVE" },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelReason: "SECTION_CANCELLED" },
    });
    // The student record and notification are saved in the same transaction as the cancellation itself.
    await recordSectionCancelled(tx, {
      actorId,
      at: now,
      entries: affected.map((row) => ({
        studentId: row.studentId,
        facts: {
          registrationId: row.id,
          sectionId: id,
          courseCode: section.course.code,
          courseTitleEn: section.course.titleEn,
          courseTitleKm: section.course.titleKm,
          sectionCode: section.sectionCode,
          termCode: section.term.code,
        },
      })),
    });
    return toDto(section);
  });
}
