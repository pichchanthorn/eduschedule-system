import { CODE_SYMBOL, SCORE_COMPONENTS, studentResult, WEIGHT_KEYS, type Standing } from "@/domain/gradebook";
import { CSV_BOM, csvRow } from "@/features/students/activity-query";
import type { Gradebook } from "./gradebook";

// The sheet as a file, in the column order of the Excel sheet it replaces. The headers are fixed English, like the reports' files. It holds
// the student's name and ID because it is the class's own record, but no phone number, date of birth, email or photo: the application never
// gives those to an instructor.

const PART: Record<(typeof WEIGHT_KEYS)[number], string> = {
  ATTENDANCE: "Attendance",
  PARTICIPATION: "Participation",
  QUIZ: "Quiz",
  LAB: "Lab",
  MINI_PROJECT: "Mini project",
  MIDTERM: "Mid-term exam",
  FINAL: "Final exam",
};

const STANDING: Record<Standing, string> = { OK: "", AT_RISK: "At risk", NO_FINAL: "Not allowed to take the final exam", QUIT: "Quit" };

export function gradebookCsv({ sessions, students, rules }: Gradebook): string {
  const { weights } = rules;
  const typed = SCORE_COMPONENTS.filter((part) => part !== "FINAL" && weights[part] > 0);
  const header = [
    "No",
    "Student ID",
    "Name",
    ...sessions.map(({ date, slot }) => (slot === 1 ? date : `${date} (${slot})`)),
    "Total 1",
    "Total A",
    "Total P",
    "Total L",
    "Total D",
    "Total Q",
    "Attendance (%)",
    `${PART.ATTENDANCE} (${weights.ATTENDANCE})`,
    ...typed.map((part) => `${PART[part]} (${weights[part]})`),
    `Before the final (${100 - weights.FINAL})`,
    `${PART.FINAL} (${weights.FINAL})`,
    "Deduction",
    "Total (100)",
    "Status",
  ];
  const rows = students.map((student, index) => {
    const marks = sessions.map((session) => student.marks[session.id] ?? null);
    const result = studentResult(marks, student.scores, rules);
    const { counts } = result;
    return csvRow([
      index + 1,
      student.systemStudentId,
      student.name,
      ...marks.map((code) => (code ? CODE_SYMBOL[code] : "")),
      counts.PRESENT,
      counts.ABSENT,
      counts.EXCUSED,
      counts.LATE,
      counts.DISCIPLINE,
      counts.QUIT,
      result.attendancePercent,
      result.attendanceScore,
      ...typed.map((part) => student.scores[part]),
      result.ongoing,
      result.final,
      result.deduction,
      result.total,
      STANDING[result.standing],
    ]);
  });
  return CSV_BOM + csvRow(header) + rows.join("");
}
