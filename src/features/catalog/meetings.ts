import type { Meeting } from "@/domain/schedule";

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
  room: string | null;
  building: string | null;
}

/** The select that reads a section's meetings, Monday first. */
export const meetingSelect = { dayOfWeek: true, startTime: true, endTime: true, room: true, building: true } as const;
export const meetingOrder: { dayOfWeek?: "asc"; startTime?: "asc" }[] = [{ dayOfWeek: "asc" }, { startTime: "asc" }];

export function toMeeting(row: MeetingRow): Meeting {
  return { day: row.dayOfWeek, startTime: timeText(row.startTime), endTime: timeText(row.endTime), room: row.room, building: row.building };
}

/** A meeting as the database writes it. */
export function toMeetingData(meeting: Meeting) {
  return { dayOfWeek: meeting.day, startTime: timeValue(meeting.startTime), endTime: timeValue(meeting.endTime), room: meeting.room, building: meeting.building };
}
