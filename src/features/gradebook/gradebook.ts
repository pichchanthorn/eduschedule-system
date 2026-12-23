import "server-only";
import { DEFAULT_RULES, MAX_SESSIONS_PER_DAY, studentResult, type AttendanceCode, type GradingRules, type ScoreComponent, type Scores, type StudentResult } from "@/domain/gradebook";
import { systemClock, type Clock } from "@/domain/registration";
import { cambodiaToday, formatDateOnly, parseDateOnly } from "@/domain/timezone";
import { Prisma } from "@/generated/prisma/client";
import { assertStudent } from "@/features/registration/authorization";
import { withSectionLock } from "@/features/registration/locking";
import { prisma } from "@/server/db";
import { GradebookError } from "./errors";
import { marksSchema, parseInput, removeSessionSchema, rulesSchema, scoresSchema, sessionSchema } from "./schemas";

// The attendance sheet and the scores of one section. Who may use them: administrators, and the instructor who teaches the section. A student
// reads their own row and nothing else. Every function checks the account in the database itself, so no caller can forget to.
//
// Only PUBLISHED sections have a sheet: a draft has no students, and a cancelled section is not taught. The rows are the students with an
// ACTIVE registration. Marks and scores of a student who left stay in the database, and are back if the student registers again.

// --- Who and what ---------------------------------------------------------------------------------------------------------

/** The sections this account may keep attendance and scores for. Throws FORBIDDEN for everyone who keeps none. */
async function managedSections(actorId: string): Promise<Prisma.SectionWhereInput> {
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!actor || actor.mustChangePassword || actor.accountStatus !== "ACTIVE") throw new GradebookError("FORBIDDEN");
  if (actor.role === "ADMIN") return { status: "PUBLISHED" };
  if (actor.role === "INSTRUCTOR") return { status: "PUBLISHED", instructor: { userId: actorId } };
  throw new GradebookError("FORBIDDEN");
}

/** A section that is not theirs is NOT_FOUND, exactly like one that does not exist. */
async function assertManages(actorId: string, sectionId: string): Promise<void> {
  const where = await managedSections(actorId);
  if ((await prisma.section.count({ where: { AND: [{ id: sectionId }, where] } })) === 0) throw new GradebookError("NOT_FOUND");
}

/** Reads the sheet. A site that runs this version before `pnpm db:deploy` has no tables for it: that is NOT_READY, not a broken page. */
async function whenReady<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") throw new GradebookError("NOT_READY");
    throw error;
  }
}

type RulesRow = Prisma.SectionGradingGetPayload<object>;

function toRules(row: RulesRow | null): GradingRules {
  if (!row) return DEFAULT_RULES;
  return {
    weights: {
      ATTENDANCE: row.attendanceWeight,
      PARTICIPATION: row.participationWeight,
      QUIZ: row.quizWeight,
      LAB: row.labWeight,
      MINI_PROJECT: row.miniProjectWeight,
      MIDTERM: row.midtermWeight,
      FINAL: row.finalWeight,
    },
    plannedSessions: row.plannedSessions,
    absenceWarning: row.absenceWarning,
    lateLimit: row.lateLimit,
    disciplinePoints: row.disciplinePoints,
  };
}

async function rulesOf(tx: Prisma.TransactionClient, sectionId: string): Promise<GradingRules> {
  return toRules(await tx.sectionGrading.findUnique({ where: { sectionId } }));
}

const sectionFacts = {
  id: true,
  sectionCode: true,
  course: { select: { code: true, titleEn: true, titleKm: true } },
  term: { select: { code: true, nameEn: true, nameKm: true, startDate: true, endDate: true } },
} as const;

const sessionsInOrder = { orderBy: [{ date: "asc" }, { slot: "asc" }] } satisfies Prisma.Section$classSessionsArgs;

export interface SessionDto {
  id: string;
  /** "YYYY-MM-DD". */
  date: string;
  /** 1 for the first class of that day. */
  slot: number;
}

export interface GradebookStudent {
  id: string;
  name: string;
  systemStudentId: string | null;
  /** By session id. A session without a mark is left out. */
  marks: Record<string, AttendanceCode>;
  scores: Scores;
}

export interface Gradebook {
  section: {
    id: string;
    sectionCode: string;
    course: { code: string; titleEn: string; titleKm: string | null };
    term: { code: string; nameEn: string; nameKm: string | null; startDate: string; endDate: string };
  };
  rules: GradingRules;
  sessions: SessionDto[];
  students: GradebookStudent[];
}

function scoresFrom(rows: readonly { component: ScoreComponent; points: Prisma.Decimal }[]): Scores {
  return Object.fromEntries(rows.map((row) => [row.component, row.points.toNumber()]));
}

// Section ids are generated. Anything else (a stray control character from an address) must not reach the database, where it would fail.
const SECTION_ID_SHAPE = /^[A-Za-z0-9_-]{1,100}$/;

/** The whole sheet of one section: sessions by date, students by name. */
export async function getGradebook(actorId: string, sectionId: string): Promise<Gradebook> {
  const where = await managedSections(actorId);
  if (!SECTION_ID_SHAPE.test(sectionId)) throw new GradebookError("NOT_FOUND");
  const section = await whenReady(prisma.section.findFirst({
    where: { AND: [{ id: sectionId }, where] },
    select: {
      ...sectionFacts,
      gradingRules: true,
      classSessions: { select: { id: true, date: true, slot: true, marks: { select: { studentId: true, code: true } } }, ...sessionsInOrder },
      scores: { select: { studentId: true, component: true, points: true } },
      registrations: {
        where: { status: "ACTIVE" },
        select: { student: { select: { id: true, name: true, systemStudentId: true } } },
        orderBy: [{ student: { name: "asc" } }, { id: "asc" }],
      },
    },
  }));
  if (!section) throw new GradebookError("NOT_FOUND");

  const { term } = section;
  return {
    section: {
      id: section.id,
      sectionCode: section.sectionCode,
      course: section.course,
      term: { ...term, startDate: formatDateOnly(term.startDate), endDate: formatDateOnly(term.endDate) },
    },
    rules: toRules(section.gradingRules),
    sessions: section.classSessions.map(({ id, date, slot }) => ({ id, date: formatDateOnly(date), slot })),
    students: section.registrations.map(({ student }) => ({
      ...student,
      marks: Object.fromEntries(section.classSessions.flatMap((session) => session.marks.filter((mark) => mark.studentId === student.id).map((mark) => [session.id, mark.code]))),
      scores: scoresFrom(section.scores.filter((score) => score.studentId === student.id)),
    })),
  };
}

// --- Recording ------------------------------------------------------------------------------------------------------------

/** Every student named in a change must be registered in the section now. Call it with the section locked. */
async function assertRegistered(tx: Prisma.TransactionClient, sectionId: string, studentIds: readonly string[]): Promise<void> {
  const wanted = [...new Set(studentIds)];
  const found = await tx.registration.count({ where: { sectionId, status: "ACTIVE", studentId: { in: wanted } } });
  if (found !== wanted.length) throw new GradebookError("STUDENT_NOT_IN_SECTION");
}

/** Adds a class session on a date of the term, up to today. A second one on the same day becomes that day's session 2. */
export async function addSession(actorId: string, raw: unknown, options: { clock?: Clock } = {}): Promise<SessionDto> {
  const input = parseInput(sessionSchema, raw);
  await assertManages(actorId, input.sectionId);
  const date = parseDateOnly(input.date);
  if (!date || input.date > cambodiaToday((options.clock ?? systemClock)())) throw new GradebookError("SESSION_DATE");

  return withSectionLock(input.sectionId, {}, async (tx) => {
    const { term } = await tx.section.findUniqueOrThrow({ where: { id: input.sectionId }, select: { term: { select: { startDate: true, endDate: true } } } });
    if (date < term.startDate || date > term.endDate) throw new GradebookError("SESSION_DATE");
    const taken = (await tx.classSession.findMany({ where: { sectionId: input.sectionId, date }, select: { slot: true } })).map((row) => row.slot);
    // The first free number, so that removing session 1 of a day and adding it again gives session 1.
    let slot = 1;
    while (taken.includes(slot)) slot++;
    if (slot > MAX_SESSIONS_PER_DAY) throw new GradebookError("SESSION_DAY_FULL");
    const created = await tx.classSession.create({ data: { sectionId: input.sectionId, date, slot }, select: { id: true } });
    return { id: created.id, date: input.date, slot };
  });
}

/** Removes a class session and its marks (one added by mistake). */
export async function removeSession(actorId: string, raw: unknown): Promise<{ sessionId: string }> {
  const input = parseInput(removeSessionSchema, raw);
  await assertManages(actorId, input.sectionId);
  const { count } = await prisma.classSession.deleteMany({ where: { id: input.sessionId, sectionId: input.sectionId } });
  if (count === 0) throw new GradebookError("NOT_FOUND");
  return { sessionId: input.sessionId };
}

/**
 * Saves the cells that were changed, and only those, so two people who fill in different cells do not undo each other's work. All of them are
 * saved or none is. The writes are one statement each, because the database can be far from the server.
 */
export async function saveMarks(actorId: string, raw: unknown): Promise<{ saved: number }> {
  const { sectionId, changes } = parseInput(marksSchema, raw);
  await assertManages(actorId, sectionId);

  // The last change to a cell wins; one statement may not touch a row twice.
  const cells = [...new Map(changes.map((change) => [JSON.stringify([change.sessionId, change.studentId]), change])).values()];
  const set = cells.filter((cell) => cell.code !== null);
  const cleared = cells.filter((cell) => cell.code === null);

  return withSectionLock(sectionId, {}, async (tx) => {
    const sessionIds = [...new Set(cells.map((cell) => cell.sessionId))];
    if ((await tx.classSession.count({ where: { sectionId, id: { in: sessionIds } } })) !== sessionIds.length) throw new GradebookError("NOT_FOUND");
    await assertRegistered(tx, sectionId, cells.map((cell) => cell.studentId));

    if (set.length > 0) {
      await tx.$executeRaw`
        INSERT INTO "attendance_mark" ("session_id", "student_id", "code", "recorded_by_id", "updated_at")
        SELECT cell.session_id, cell.student_id, cell.code::"AttendanceCode", ${actorId}, now() AT TIME ZONE 'UTC'
        FROM unnest(${set.map((c) => c.sessionId)}::text[], ${set.map((c) => c.studentId)}::text[], ${set.map((c) => c.code)}::text[]) AS cell(session_id, student_id, code)
        ON CONFLICT ("session_id", "student_id") DO UPDATE SET "code" = excluded."code", "recorded_by_id" = excluded."recorded_by_id", "updated_at" = excluded."updated_at"`;
    }
    if (cleared.length > 0) {
      await tx.$executeRaw`
        DELETE FROM "attendance_mark" USING unnest(${cleared.map((c) => c.sessionId)}::text[], ${cleared.map((c) => c.studentId)}::text[]) AS cell(session_id, student_id)
        WHERE "attendance_mark"."session_id" = cell.session_id AND "attendance_mark"."student_id" = cell.student_id`;
    }
    return { saved: cells.length };
  });
}

/** Saves the scores that were changed, in the same way. A score may not be above the weight of its part. */
export async function saveScores(actorId: string, raw: unknown): Promise<{ saved: number }> {
  const { sectionId, changes } = parseInput(scoresSchema, raw);
  await assertManages(actorId, sectionId);

  const cells = [...new Map(changes.map((change) => [JSON.stringify([change.studentId, change.component]), change])).values()];
  const set = cells.filter((cell) => cell.points !== null);
  const cleared = cells.filter((cell) => cell.points === null);

  return withSectionLock(sectionId, {}, async (tx) => {
    // Read with the section locked: the weights cannot change between this check and the save.
    const { weights } = await rulesOf(tx, sectionId);
    if (set.some((cell) => weights[cell.component] === 0 || cell.points! > weights[cell.component])) throw new GradebookError("SCORE_TOO_HIGH");
    await assertRegistered(tx, sectionId, cells.map((cell) => cell.studentId));

    if (set.length > 0) {
      await tx.$executeRaw`
        INSERT INTO "section_score" ("section_id", "student_id", "component", "points", "recorded_by_id", "updated_at")
        SELECT ${sectionId}, cell.student_id, cell.component::"ScoreComponent", cell.points::numeric, ${actorId}, now() AT TIME ZONE 'UTC'
        FROM unnest(${set.map((c) => c.studentId)}::text[], ${set.map((c) => c.component)}::text[], ${set.map((c) => String(c.points))}::text[]) AS cell(student_id, component, points)
        ON CONFLICT ("section_id", "student_id", "component") DO UPDATE SET "points" = excluded."points", "recorded_by_id" = excluded."recorded_by_id", "updated_at" = excluded."updated_at"`;
    }
    if (cleared.length > 0) {
      await tx.$executeRaw`
        DELETE FROM "section_score" USING unnest(${cleared.map((c) => c.studentId)}::text[], ${cleared.map((c) => c.component)}::text[]) AS cell(student_id, component)
        WHERE "section_score"."section_id" = ${sectionId} AND "section_score"."student_id" = cell.student_id AND "section_score"."component" = cell.component::"ScoreComponent"`;
    }
    return { saved: cells.length };
  });
}

/** Changes how a section is scored. A weight may not go below a score that somebody has already. */
export async function saveRules(actorId: string, raw: unknown): Promise<GradingRules> {
  const { sectionId, rules } = parseInput(rulesSchema, raw);
  await assertManages(actorId, sectionId);
  const { weights } = rules;
  if (Object.values(weights).reduce((sum, weight) => sum + weight, 0) !== 100) throw new GradebookError("WEIGHTS_SUM");

  return withSectionLock(sectionId, {}, async (tx) => {
    const highest = await tx.sectionScore.groupBy({ by: ["component"], where: { sectionId }, _max: { points: true } });
    if (highest.some((row) => (row._max.points?.toNumber() ?? 0) > weights[row.component])) throw new GradebookError("WEIGHT_BELOW_SCORE");
    const data = {
      attendanceWeight: weights.ATTENDANCE,
      participationWeight: weights.PARTICIPATION,
      quizWeight: weights.QUIZ,
      labWeight: weights.LAB,
      miniProjectWeight: weights.MINI_PROJECT,
      midtermWeight: weights.MIDTERM,
      finalWeight: weights.FINAL,
      plannedSessions: rules.plannedSessions,
      absenceWarning: rules.absenceWarning,
      lateLimit: rules.lateLimit,
      disciplinePoints: rules.disciplinePoints,
    };
    return toRules(await tx.sectionGrading.upsert({ where: { sectionId }, create: { sectionId, ...data }, update: data }));
  });
}

// --- The student's own results --------------------------------------------------------------------------------------------

export interface MyResult {
  section: { id: string; sectionCode: string; course: { code: string; titleEn: string; titleKm: string | null }; term: { code: string; nameEn: string; nameKm: string | null } };
  rules: GradingRules;
  /** The sessions this student has a mark for, newest first. */
  marks: (SessionDto & { code: AttendanceCode })[];
  scores: Scores;
  result: StudentResult;
}

/** The signed-in student's own attendance and scores, for every class they are registered in, newest term first. */
export async function listMyResults(actorId: string): Promise<MyResult[]> {
  await assertStudent(actorId);
  const rows = await whenReady(prisma.registration.findMany({
    where: { studentId: actorId, status: "ACTIVE", section: { status: "PUBLISHED" } },
    select: {
      section: {
        select: {
          ...sectionFacts,
          gradingRules: true,
          // This student's cells only: nobody else's marks or scores are ever read here.
          classSessions: { where: { marks: { some: { studentId: actorId } } }, select: { id: true, date: true, slot: true, marks: { where: { studentId: actorId }, select: { code: true } } }, ...sessionsInOrder },
          scores: { where: { studentId: actorId }, select: { component: true, points: true } },
        },
      },
    },
    orderBy: [{ section: { term: { startDate: "desc" } } }, { section: { course: { code: "asc" } } }],
  }));

  return rows.map(({ section }) => {
    const rules = toRules(section.gradingRules);
    const marks = section.classSessions.flatMap(({ id, date, slot, marks: own }) => own.map(({ code }) => ({ id, date: formatDateOnly(date), slot, code })));
    const scores = scoresFrom(section.scores);
    const { code, nameEn, nameKm } = section.term;
    return {
      section: { id: section.id, sectionCode: section.sectionCode, course: section.course, term: { code, nameEn, nameKm } },
      rules,
      marks: [...marks].reverse(),
      scores,
      result: studentResult(marks.map((mark) => mark.code), scores, rules),
    };
  });
}
