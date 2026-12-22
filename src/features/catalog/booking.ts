import "server-only";
import { dateRangesOverlap } from "@/domain/schedule";
import { formatDateOnly } from "@/domain/timezone";
import type { Prisma } from "@/generated/prisma/client";
import { CatalogError, type ClashingClass } from "./errors";
import { sectionMeetingSelect, toSectionMeeting, type SectionMeetingDto } from "./meetings";

// One classroom holds one class at a time, and one instructor teaches one class at a time. This file is what the two rules share; the
// rules themselves are in classroom-booking.ts and instructor-booking.ts.
//
// Two sections that are not cancelled never use the same classroom, or the same instructor, at overlapping times on the same weekday
// while both of their terms are running. A DRAFT counts too, so publishing never fails because of a room or a person, and two
// administrators who plan at the same time find out at once. Cancelling a section frees what it used. Terms may overlap, so the rules
// look at the DATES of the terms, not only at sections of the same term.
//
// Three writes can break them, and each one checks both in the same transaction: creating a section, updating a section, and moving a
// term's dates.
//
// Locks, always taken in this order (a section's own row lock, where there is one, comes first):
//  1. the term row. Saving a section takes FOR SHARE, so the term's dates cannot move until it is done; changing a term holds the
//     row's update lock.
//  2. the classroom rows, then the instructor rows, one at a time and sorted by id, FOR NO KEY UPDATE: two writes that want the same
//     one run one after the other, and the second sees what the first committed. (Not FOR UPDATE: that would also wait for the
//     foreign-key lock of a row that is being inserted, for no gain.)

export interface TermDates {
  startDate: Date;
  endDate: Date;
}

/** The dates of the term a section is being saved in. They cannot change until the transaction ends. */
export async function lockTermDates(tx: Prisma.TransactionClient, termId: string): Promise<TermDates> {
  const rows = await tx.$queryRaw<TermDates[]>`
    SELECT "start_date" AS "startDate", "end_date" AS "endDate" FROM "term" WHERE "id" = ${termId} FOR SHARE`;
  if (!rows[0]) throw new CatalogError("VALIDATION", { fieldErrors: { termId: "invalidChoice" } });
  return rows[0];
}

const classSelect = {
  ...sectionMeetingSelect,
  section: {
    select: {
      sectionCode: true,
      instructorId: true,
      instructor: { select: { name: true } },
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, startDate: true, endDate: true } },
    },
  },
} as const;

/** One weekly meeting of another section, and what a message needs to say about it. */
export interface BookedMeeting extends SectionMeetingDto {
  instructorId: string | null;
  instructorName: string | null;
  /** The class it belongs to, described for a message. */
  heldBy: ClashingClass;
}

/** The weekly meetings of sections that are not cancelled and whose term shares at least one day with `dates`. */
export async function bookedMeetings(tx: Prisma.TransactionClient, where: Prisma.SectionMeetingWhereInput, dates: TermDates): Promise<BookedMeeting[]> {
  const range = { startDate: formatDateOnly(dates.startDate), endDate: formatDateOnly(dates.endDate) };
  const rows = await tx.sectionMeeting.findMany({
    where: { AND: [where, { section: { status: { not: "CANCELLED" } } }] },
    select: classSelect,
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
  });
  return rows
    .filter(({ section: { term } }) => dateRangesOverlap(range, { startDate: formatDateOnly(term.startDate), endDate: formatDateOnly(term.endDate) }))
    .map((row) => {
      const meeting = toSectionMeeting(row);
      const { course, term, sectionCode, instructorId, instructor } = row.section;
      return {
        ...meeting,
        instructorId,
        instructorName: instructor?.name ?? null,
        heldBy: {
          courseCode: course.code,
          courseTitleEn: course.titleEn,
          courseTitleKm: course.titleKm,
          sectionCode,
          termCode: term.code,
          day: meeting.day,
          startTime: meeting.startTime,
          endTime: meeting.endTime,
        },
      };
    });
}
