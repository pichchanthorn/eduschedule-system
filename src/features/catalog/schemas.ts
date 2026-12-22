import { z } from "zod";
import { INSTRUCTOR_NAME_MAX, MEETING_TEXT_MAX, TIME_PATTERN, validateMeetings } from "@/domain/schedule";
import { cambodiaLocalToUtc, parseDateOnly } from "@/domain/timezone";
import { COURSE_POSTER_KEYS } from "./course-poster-keys";

// Limits. None of these is a business rule from the Project Owner: they only keep input sane and
// inside what the database can hold. No code format (such as "SAD101") is assumed anywhere.
export const COURSE_CODE_MAX_LENGTH = 32;
export const COURSE_TITLE_MAX_LENGTH = 200;
export const COURSE_DESCRIPTION_MAX_LENGTH = 2000;
/** Largest value of a PostgreSQL INTEGER column. Larger numbers would fail inside the database. */
export const MAX_INT32 = 2_147_483_647;

// Error messages are i18n KEYS under the "validation" namespace, translated in the UI.

/**
 * Trimmed (JavaScript trim removes tabs and newlines too, which the database btrim does not), not blank,
 * and free of control and invisible characters (for example a zero-width space). Inner spaces are allowed.
 */
const code = z
  // { error } also covers a missing or non-string value, which would otherwise carry Zod's English default text.
  .string({ error: "required" })
  .trim()
  .min(1, "required")
  .max(COURSE_CODE_MAX_LENGTH, "tooLong")
  .regex(/^[^\p{C}]+$/u, "invalidCode");

/** Optional text: blank or missing becomes null, so "empty" has exactly one representation. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .nullish()
    .transform((value) => (value ? value : null));

/** A whole number from 1 up to the largest value the database column can hold. Used for credits and capacity. */
const wholeNumberFromOne = z
  .number({ error: "positiveInteger" })
  .int("positiveInteger")
  .min(1, "positiveInteger")
  .max(MAX_INT32, "numberTooLarge");

/**
 * The course poster: exactly one of the 12 keys, or null for "automatic" (an empty string from a form means the
 * same). If the field is left out altogether it stays out of the parsed data, which means "leave the stored
 * poster as it is" on an update. Anything else (an unknown key, wrong casing, a path, a URL, a number) is refused.
 * The key is only ever compared with the fixed list; it is never used as a file path.
 */
const posterKey = z
  .union([z.enum(COURSE_POSTER_KEYS), z.null(), z.literal("").transform(() => null)], { error: "invalidChoice" })
  .optional();

/**
 * An uploaded poster, by its id: a uuid, or null (or an empty string from a form) for "no uploaded poster". If the field
 * is left out altogether it stays out of the parsed data. What each combination with imageKey means is decided in
 * courses.ts: neither given leaves the poster alone, and a built-in key and an upload together are refused below.
 * The id is only ever compared with the uploads table by the data layer, which also checks who it belongs to.
 */
const posterUploadId = z
  // The uuid has its own message: otherwise a malformed id would report zod's English default, not a translatable key.
  .union([z.uuid({ error: "invalidChoice" }), z.null(), z.literal("").transform(() => null)], { error: "invalidChoice" })
  .optional();

const courseInputObject = z.object({
  code,
  titleEn: z.string({ error: "required" }).trim().min(1, "required").max(COURSE_TITLE_MAX_LENGTH, "tooLong"),
  titleKm: optionalText(COURSE_TITLE_MAX_LENGTH),
  description: optionalText(COURSE_DESCRIPTION_MAX_LENGTH),
  credits: wholeNumberFromOne,
  imageKey: posterKey,
  posterUploadId,
});

// A built-in poster and an uploaded poster are alternatives. Choosing both at once is a mistake, not a preference.
export const courseInputSchema = courseInputObject.refine(
  (value) => !(typeof value.imageKey === "string" && typeof value.posterUploadId === "string"),
  { error: "invalidChoice", path: ["posterUploadId"] },
);

/** What a form holds before validation. */
export type CourseFormInput = z.input<typeof courseInputSchema>;
/** What is stored after validation: trimmed, with blank optional fields as null. */
export type CourseInput = z.output<typeof courseInputSchema>;

// --- Terms -------------------------------------------------------------------------------------

export const TERM_NAME_MAX_LENGTH = 200;

/** A date-only value written "YYYY-MM-DD". Becomes a Date at 00:00 UTC; impossible dates such as 30 February are rejected. */
const dateOnly = z
  .string({ error: "invalidDate" })
  .trim()
  .refine((value) => parseDateOnly(value) !== null, { error: "invalidDate" })
  .transform((value) => parseDateOnly(value)!);

/** Cambodia wall-clock time written "YYYY-MM-DDTHH:mm". Becomes the UTC instant it names. */
const cambodiaDateTime = z
  .string({ error: "invalidDateTime" })
  .trim()
  .refine((value) => cambodiaLocalToUtc(value) !== null, { error: "invalidDateTime" })
  .transform((value) => cambodiaLocalToUtc(value)!);

export const termInputSchema = z
  .object({
    code,
    nameEn: z.string({ error: "required" }).trim().min(1, "required").max(TERM_NAME_MAX_LENGTH, "tooLong"),
    nameKm: optionalText(TERM_NAME_MAX_LENGTH),
    startDate: dateOnly,
    endDate: dateOnly,
    registrationOpensAt: cambodiaDateTime,
    registrationClosesAt: cambodiaDateTime,
  })
  // The same two rules as the database CHECK constraints, reported per field so the form can point at
  // them. The registration window is deliberately NOT compared with the term dates: registration
  // normally opens before the term starts. Terms may overlap each other.
  .superRefine((value, ctx) => {
    // This runs even when a field above already failed, and a failed field is still its raw text (its
    // conversion to a Date is skipped). Compare only values that really were parsed; an unreadable field
    // has already been reported as invalid, which is the more useful message.
    const { startDate, endDate, registrationOpensAt, registrationClosesAt } = value;
    if (startDate instanceof Date && endDate instanceof Date && startDate.getTime() >= endDate.getTime()) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "endDateAfterStart" });
    }
    if (
      registrationOpensAt instanceof Date &&
      registrationClosesAt instanceof Date &&
      registrationOpensAt.getTime() >= registrationClosesAt.getTime()
    ) {
      ctx.addIssue({ code: "custom", path: ["registrationClosesAt"], message: "closeAfterOpen" });
    }
  });

/** What a form holds before validation: text for the dates and Cambodia wall-clock times. */
export type TermFormInput = z.input<typeof termInputSchema>;
/** What is stored after validation: dates at 00:00 UTC, registration times as UTC instants. */
export type TermInput = z.output<typeof termInputSchema>;

// --- Classrooms --------------------------------------------------------------------------------

export const classroomInputSchema = z.object({
  name: z.string({ error: "required" }).trim().min(1, "required").max(MEETING_TEXT_MAX, "tooLong"),
  building: optionalText(MEETING_TEXT_MAX),
  /** How many people it holds. For information: it is shown when a classroom is picked and limits nothing. */
  capacity: wholeNumberFromOne.nullish().transform((value) => value ?? null),
  /** An inactive classroom keeps the classes it has and is offered to no new one. */
  isActive: z.boolean({ error: "invalidChoice" }).default(true),
});

export type ClassroomFormInput = z.input<typeof classroomInputSchema>;
export type ClassroomInput = z.output<typeof classroomInputSchema>;

// --- Instructors -------------------------------------------------------------------------------

export const instructorInputSchema = z.object({
  name: z.string({ error: "required" }).trim().min(1, "required").max(INSTRUCTOR_NAME_MAX, "tooLong"),
  /** Optional. Stored in lower case, so the same address is never entered twice. */
  email: z
    .string({ error: "invalidEmail" })
    .trim()
    .toLowerCase()
    .max(254, "tooLong")
    .refine((value) => value === "" || z.email().safeParse(value).success, { error: "invalidEmail" })
    .nullish()
    .transform((value) => (value ? value : null)),
  /** An inactive instructor keeps the classes they have and is offered to no new one. */
  isActive: z.boolean({ error: "invalidChoice" }).default(true),
});

export type InstructorFormInput = z.input<typeof instructorInputSchema>;
export type InstructorInput = z.output<typeof instructorInputSchema>;

// --- Sections ----------------------------------------------------------------------------------

/** A reference to a course or term picked from a list: an id, present and not blank. Whether it exists is checked on save. */
const reference = z.string({ error: "required" }).trim().min(1, "required").max(100, "invalidChoice");

/**
 * The fields an admin can type or pick. Status and publish time are deliberately NOT part of this schema:
 * they change only through the publish and cancel actions, so a client can never set them (any such
 * field in a request is dropped). Which of these fields may actually change depends on the section's
 * status, and that rule is applied by the data layer.
 */
/** "09:30": a time of day. Any other text is refused. */
const timeOfDay = z.string({ error: "invalidTime" }).trim().regex(TIME_PATTERN, "invalidTime");

/** A classroom or an instructor picked from the list, or none (blank, null or left out). Whether it exists and is free is checked on save. */
const optionalReference = z
  .string({ error: "invalidChoice" })
  .trim()
  .max(100, "invalidChoice")
  .nullish()
  .transform((value) => (value ? value : null));

/**
 * One weekly meeting as an admin enters it. Its place is a classroom from the list, or optional text: blank becomes null. When a
 * classroom is chosen the typed text is ignored (the data layer does not store it).
 */
export const meetingInputSchema = z.object({
  day: z.number({ error: "invalidDay" }).int("invalidDay").min(1, "invalidDay").max(7, "invalidDay"),
  startTime: timeOfDay,
  endTime: timeOfDay,
  classroomId: optionalReference,
  room: optionalText(MEETING_TEXT_MAX),
  building: optionalText(MEETING_TEXT_MAX),
});

export type MeetingInput = z.output<typeof meetingInputSchema>;

export const sectionInputSchema = z
  .object({
    courseId: reference,
    termId: reference,
    sectionCode: code,
    capacity: wholeNumberFromOne,
    /** Who teaches it: an instructor from the list, or optional text (blank means none). With an instructor, the text is ignored. */
    instructorId: optionalReference,
    instructorName: optionalText(INSTRUCTOR_NAME_MAX),
    /** When it meets each week. Leaving it out, or empty, means "no fixed time". */
    meetings: z.array(meetingInputSchema).default([]),
  })
  // The rules about the meetings as a whole are the domain's (src/domain/schedule.ts); each problem is reported on its own row.
  .superRefine((value, ctx) => {
    for (const issue of validateMeetings(value.meetings)) {
      // A day or a time that is not valid is already reported by the field's own check (and this runs even when a field failed),
      // so only the rules that need the whole list are reported here: the end after the start, no overlap, not too many.
      if (issue.message === "invalidDay" || issue.message === "invalidTime") continue;
      ctx.addIssue({ code: "custom", path: issue.index < 0 ? ["meetings"] : ["meetings", issue.index, issue.field], message: issue.message });
    }
  });

export type SectionFormInput = z.input<typeof sectionInputSchema>;
export type SectionInput = z.output<typeof sectionInputSchema>;
