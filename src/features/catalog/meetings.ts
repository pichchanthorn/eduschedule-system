import type { ClassroomUse, Meeting } from "@/domain/schedule";

// Meeting times are stored as a time of day (PostgreSQL TIME), which Prisma hands over as a Date on 1 January 1970 read in UTC.
// These functions are the only place that knows it: everywhere else a time is "HH:MM" text.

export function timeText(value: Date): string {
  return `${String(value.getUTCHours()).padStart(2, "0")}:${String(value.getUTCMinutes()).padStart(2, "0")}`;
}

export function timeValue(text: string): Date {
  return new Date(`1970-01-01T${text}:00.000Z`);
}

interface MeetingRow {
  dayOfWeek: number;
  startTime: Date;
  endTime: Date;
  classroom: { name: string; building: string | null } | null;
  room: string | null;
  building: string | null;
}

/** A meeting as an administrator edits it: also WHICH classroom from the list it uses (null: none, or a place typed by hand). */
export type SectionMeetingDto = Meeting & ClassroomUse;

/** The select that reads a section's meetings, Monday first. */
export const meetingSelect = { dayOfWeek: true, startTime: true, endTime: true, classroom: { select: { name: true, building: true } }, room: true, building: true } as const;
/** The same, with the classroom's id: for the admin side only. */
export const sectionMeetingSelect = { ...meetingSelect, classroomId: true } as const;
export const meetingOrder: { dayOfWeek?: "asc"; startTime?: "asc" }[] = [{ dayOfWeek: "asc" }, { startTime: "asc" }];

/** A meeting as it is shown. Its place is the classroom's current name and building, or else what was typed for it. */
export function toMeeting(row: MeetingRow): Meeting {
  const place = row.classroom ? { room: row.classroom.name, building: row.classroom.building } : { room: row.room, building: row.building };
  return { day: row.dayOfWeek, startTime: timeText(row.startTime), endTime: timeText(row.endTime), ...place };
}

export function toSectionMeeting(row: MeetingRow & { classroomId: string | null }): SectionMeetingDto {
  return { ...toMeeting(row), classroomId: row.classroomId };
}

/** Where a meeting is, as the database writes it: a classroom OR a typed place, never both (the database refuses both). */
export function toPlaceData(meeting: SectionMeetingDto) {
  return meeting.classroomId === null
    ? { classroomId: null, room: meeting.room, building: meeting.building }
    : { classroomId: meeting.classroomId, room: null, building: null };
}

/** A meeting as the database writes it. */
export function toMeetingData(meeting: SectionMeetingDto) {
  return { dayOfWeek: meeting.day, startTime: timeValue(meeting.startTime), endTime: timeValue(meeting.endTime), ...toPlaceData(meeting) };
}
