// Attendance and scores: the codes, the weights and every calculation. Pure: no database, no framework, no clock, so the rules are tested on
// their own, and the page works out the same totals while someone types as the server does afterwards.
//
// The rules follow the sheet that BBU instructors keep in Excel (docs/attendance-and-scores.md says which are the sheet's and which are ours).

export const ATTENDANCE_CODES = ["PRESENT", "ABSENT", "EXCUSED", "LATE", "DISCIPLINE", "QUIT"] as const;
export type AttendanceCode = (typeof ATTENDANCE_CODES)[number];

/** What the sheet writes in a cell. */
export const CODE_SYMBOL: Record<AttendanceCode, string> = { PRESENT: "1", ABSENT: "A", EXCUSED: "P", LATE: "L", DISCIPLINE: "D", QUIT: "Q" };

/** The code for what someone typed in a cell, in either letter case. Null for anything else. */
export function codeFromSymbol(text: string): AttendanceCode | null {
  const symbol = text.trim().toUpperCase();
  return ATTENDANCE_CODES.find((code) => CODE_SYMBOL[code] === symbol) ?? null;
}

/** The scores that are typed in, in the order of the sheet. Attendance is not one of them: it is worked out from the marks. */
export const SCORE_COMPONENTS = ["PARTICIPATION", "QUIZ", "LAB", "MINI_PROJECT", "MIDTERM", "FINAL"] as const;
export type ScoreComponent = (typeof SCORE_COMPONENTS)[number];

export type Weights = Record<"ATTENDANCE" | ScoreComponent, number>;
export const WEIGHT_KEYS = ["ATTENDANCE", ...SCORE_COMPONENTS] as const;

export interface GradingRules {
  /** Points of the final 100, whole numbers that add up to 100. A weight of 0 means the section does not use that part. */
  weights: Weights;
  /** The attendance score is present sessions / planned sessions x weight. */
  plannedSessions: number;
  /** From this many absences without permission a student is shown as at risk. */
  absenceWarning: number;
  /** From this many late arrivals a student may not sit the final exam. */
  lateLimit: number;
  /** Taken off the total for each discipline mark. */
  disciplinePoints: number;
}

export const DEFAULT_RULES: GradingRules = {
  weights: { ATTENDANCE: 5, PARTICIPATION: 5, QUIZ: 10, LAB: 10, MINI_PROJECT: 10, MIDTERM: 20, FINAL: 40 },
  plannedSessions: 30,
  absenceWarning: 6,
  lateLimit: 10,
  disciplinePoints: 5,
};

/** At most this many classes on one day (the sheet has two). */
export const MAX_SESSIONS_PER_DAY = 4;

export type Scores = Partial<Record<ScoreComponent, number>>;

export type AttendanceCounts = Record<AttendanceCode, number>;

/**
 * One word for how a student stands, the most serious first:
 *  - QUIT: their latest mark is Q.
 *  - NO_FINAL: too many late arrivals, so they may not sit the final exam.
 *  - AT_RISK: many absences, or half of the late arrivals that would keep them out of the final.
 */
export type Standing = "QUIT" | "NO_FINAL" | "AT_RISK" | "OK";

export interface StudentResult {
  counts: AttendanceCounts;
  /** Sessions with a mark. */
  marked: number;
  /** Of the marked sessions, how many the student came to (1, L and D), in whole percent. Null while nothing is marked. */
  attendancePercent: number | null;
  /** Null when the section gives no points for attendance, or nothing is marked yet. */
  attendanceScore: number | null;
  /** Everything but the final exam, before any deduction. */
  ongoing: number;
  /** The final exam as it counts: 0 for a student who may not sit it. Null while there is no score. */
  final: number | null;
  deduction: number;
  /** Never below 0. */
  total: number;
  standing: Standing;
}

/** Two decimals, without the dust of binary fractions. */
export const roundPoints = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** What the weights before the final exam add up to: 60 on the BBU sheet. */
export const ongoingWeight = (weights: Weights): number => WEIGHT_KEYS.reduce((sum, key) => (key === "FINAL" ? sum : sum + weights[key]), 0);

/** `marks` are the student's marks in the order of the sessions; a session with no mark is null or left out. */
export function studentResult(marks: readonly (AttendanceCode | null | undefined)[], scores: Scores, rules: GradingRules): StudentResult {
  const counts: AttendanceCounts = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, LATE: 0, DISCIPLINE: 0, QUIT: 0 };
  let latest: AttendanceCode | null = null;
  let marked = 0;
  for (const code of marks) {
    if (!code) continue;
    counts[code]++;
    marked++;
    latest = code;
  }

  const standing: Standing =
    latest === "QUIT"
      ? "QUIT"
      : counts.LATE >= rules.lateLimit
        ? "NO_FINAL"
        : counts.ABSENT >= rules.absenceWarning || (counts.LATE > 0 && counts.LATE * 2 >= rules.lateLimit)
          ? "AT_RISK"
          : "OK";

  // As on the sheet, only a "1" earns attendance points, and more classes than planned never earn more than the weight.
  const attendanceScore =
    marked === 0 || rules.weights.ATTENDANCE === 0 ? null : roundPoints((Math.min(counts.PRESENT, rules.plannedSessions) * rules.weights.ATTENDANCE) / rules.plannedSessions);

  let ongoing = attendanceScore ?? 0;
  for (const component of SCORE_COMPONENTS) if (component !== "FINAL") ongoing += scores[component] ?? 0;
  const final = scores.FINAL === undefined ? null : standing === "NO_FINAL" ? 0 : scores.FINAL;
  const deduction = counts.DISCIPLINE * rules.disciplinePoints;

  return {
    counts,
    marked,
    attendancePercent: marked === 0 ? null : Math.round(((counts.PRESENT + counts.LATE + counts.DISCIPLINE) / marked) * 100),
    attendanceScore,
    ongoing: roundPoints(ongoing),
    final,
    deduction,
    total: roundPoints(Math.max(0, ongoing + (final ?? 0) - deduction)),
    standing,
  };
}

/** The text of a score field as points: up to two decimals, from 0 to the weight; a comma works as the decimal point. Null when it is not that. */
export function parsePoints(text: string, max: number): number | null {
  const value = text.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const points = Number(value);
  return points <= max ? points : null;
}
