import type { AttendanceCode } from "@/domain/gradebook";

/** The colour of each code. The symbol or the word is always there too, so nothing is said with colour alone. */
export const CODE_STYLE: Record<AttendanceCode, string> = {
  PRESENT: "border-success/40 bg-green-50 text-success",
  ABSENT: "border-destructive/40 bg-red-50 text-destructive",
  EXCUSED: "border-info/40 bg-sky-50 text-info",
  LATE: "border-warning/40 bg-amber-50 text-warning",
  DISCIPLINE: "border-foreground/25 bg-tone-6 text-foreground",
  QUIT: "border-foreground/25 bg-accent text-foreground",
};
