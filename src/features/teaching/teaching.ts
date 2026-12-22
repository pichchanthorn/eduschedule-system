import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import type { Prisma } from "@/generated/prisma/client";
import { buildTimetable, timetableSectionSelect, type Timetable, type TimetableQuery } from "@/features/registration/timetable";
import { prisma } from "@/server/db";

// What an instructor sees: the PUBLISHED sections they teach, and who is registered in them. Read-only. Every function re-checks the
// account in the database and asks only for sections of that account's own instructor, so there is no way to name someone else's.

export class TeachingError extends Error {
  constructor(public readonly code: "FORBIDDEN" | "NOT_FOUND") {
    super(code);
    this.name = "TeachingError";
  }
}

/** An instructor who may act: the role, a password of their own, and sign-in not turned off. */
async function assertInstructor(actorId: string): Promise<void> {
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!actor || actor.role !== "INSTRUCTOR" || actor.mustChangePassword || actor.accountStatus !== "ACTIVE") throw new TeachingError("FORBIDDEN");
}

/** The sections this account teaches. A draft is still the administrators' plan, and a cancelled section is not taught. */
const taughtBy = (actorId: string) => ({ status: "PUBLISHED", instructor: { userId: actorId } }) satisfies Prisma.SectionWhereInput;

const activeStudents = { _count: { select: { registrations: { where: { status: "ACTIVE" } } } } } as const;

export interface TaughtSection {
  id: string;
  sectionCode: string;
  course: { code: string; titleEn: string; titleKm: string | null };
  /** Students with an ACTIVE registration. */
  studentCount: number;
  capacity: number;
}

export interface MyTeaching {
  timetable: Timetable;
  /** Every section taught in the term the timetable shows, by course and section code. */
  sections: TaughtSection[];
}

/** The signed-in instructor's own weekly timetable and sections, for one term. */
export async function getMyTeaching(actorId: string, query: TimetableQuery = {}, options: { clock?: Clock } = {}): Promise<MyTeaching> {
  await assertInstructor(actorId);
  const rows = await prisma.section.findMany({
    where: taughtBy(actorId),
    select: { ...timetableSectionSelect, capacity: true, ...activeStudents },
    orderBy: [{ course: { code: "asc" } }, { sectionCode: "asc" }],
  });
  const timetable = buildTimetable(rows, query, (options.clock ?? systemClock)());
  return {
    timetable,
    sections: rows
      .filter((row) => row.term.id === timetable.term?.id)
      .map((row) => ({ id: row.id, sectionCode: row.sectionCode, course: row.course, studentCount: row._count.registrations, capacity: row.capacity })),
  };
}

/** One student in a class list: who they are, and nothing about how to reach them or about their account. */
export interface ClassListRow {
  registrationId: string;
  systemStudentId: string | null;
  name: string;
  department: string | null;
}

export interface ClassList {
  section: TaughtSection & { term: { code: string; nameEn: string; nameKm: string | null } };
  students: ClassListRow[];
}

/** The students registered in one section, by name. A section this instructor does not teach is NOT_FOUND, exactly like one that does not exist. */
export async function getMyClassList(actorId: string, sectionId: string): Promise<ClassList> {
  await assertInstructor(actorId);
  const section = await prisma.section.findFirst({
    where: { AND: [{ id: sectionId }, taughtBy(actorId)] },
    select: {
      id: true,
      sectionCode: true,
      capacity: true,
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, nameEn: true, nameKm: true } },
      registrations: {
        where: { status: "ACTIVE" },
        select: { id: true, student: { select: { systemStudentId: true, name: true, department: { select: { name: true } } } } },
        orderBy: [{ student: { name: "asc" } }, { id: "asc" }],
      },
    },
  });
  if (!section) throw new TeachingError("NOT_FOUND");
  const { registrations, ...rest } = section;
  return {
    section: { ...rest, studentCount: registrations.length },
    students: registrations.map(({ id, student }) => ({ registrationId: id, systemStudentId: student.systemStudentId, name: student.name, department: student.department?.name ?? null })),
  };
}
