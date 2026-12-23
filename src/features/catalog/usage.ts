import "server-only";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";

/** How many sections use a course, a term or an instructor. Cancelled sections are not counted. */
export interface SectionUsage {
  total: number;
  published: number;
}

const NONE: SectionUsage = { total: 0, published: 0 };

/** The section counts of every course, term or instructor, for the admin lists. Ask with the id; one that is never used has zeros. ADMIN only. */
export async function listSectionUsage(actorId: string, by: "courseId" | "termId" | "instructorId"): Promise<(id: string) => SectionUsage> {
  await assertAdmin(actorId);
  const groups = await prisma.section.groupBy({ by: [by, "status"], where: { status: { not: "CANCELLED" } }, _count: { _all: true } });
  const usage = new Map<string, SectionUsage>();
  for (const group of groups) {
    const id = group[by];
    if (!id) continue;
    const current = usage.get(id) ?? NONE;
    usage.set(id, {
      total: current.total + group._count._all,
      published: current.published + (group.status === "PUBLISHED" ? group._count._all : 0),
    });
  }
  return (id) => usage.get(id) ?? NONE;
}
