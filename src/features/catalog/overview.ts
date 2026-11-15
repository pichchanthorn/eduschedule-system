import "server-only";
import type { SectionStatus } from "@/generated/prisma/client";
import { systemClock, type Clock } from "@/domain/registration";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";

/** How many sections the dashboard's "Recent sections" panel shows. */
export const RECENT_SECTIONS_LIMIT = 5;

export interface RecentSectionDto {
  id: string;
  sectionCode: string;
  status: SectionStatus;
  course: { code: string; titleEn: string; titleKm: string | null };
  term: { code: string };
}

/** The figures on the admin dashboard. Every number is counted from the database; nothing is estimated. */
export interface AdminOverviewDto {
  students: { total: number; bbu: number; external: number };
  courses: number;
  terms: {
    total: number;
    /** Terms whose registration window is open at this moment: opens inclusive, closes exclusive (the registration rule). */
    registrationOpen: number;
  };
  sections: { published: number; draft: number; cancelled: number };
  /** Registrations with status ACTIVE. A cancelled registration is never counted. */
  activeRegistrations: number;
  seats: {
    /** ACTIVE registrations in PUBLISHED sections. */
    filled: number;
    /** The total capacity of PUBLISHED sections. Draft and cancelled sections have no seats to count. */
    capacity: number;
  };
  /** The latest published or draft sections, most recently changed first. Cancelled sections are left out. */
  recentSections: RecentSectionDto[];
}

/**
 * The numbers for the admin dashboard, read-only. ADMIN only, re-checked in the database.
 *
 * Definitions:
 *  - students: accounts with the STUDENT role, split by student type (BBU or external);
 *  - courses and terms: all of them;
 *  - registration open: opensAt <= now < closesAt, the same rule as registrationWindowState, using exact instants;
 *  - sections: counted by status;
 *  - active registrations: registrations with status ACTIVE;
 *  - seats: only PUBLISHED sections, capacity against the ACTIVE registrations in them.
 *
 * The queries are independent counts and aggregates, so they run in parallel, and no table is loaded just to be counted.
 * `now` comes from the clock, so tests can fix it.
 */
export async function getAdminOverview(actorId: string, options: { clock?: Clock } = {}): Promise<AdminOverviewDto> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();

  const [studentGroups, courses, terms, termsOpen, sectionGroups, activeRegistrations, publishedCapacity, seatsFilled, recent] =
    await Promise.all([
      prisma.user.groupBy({ by: ["studentType"], where: { role: "STUDENT" }, _count: { _all: true } }),
      prisma.course.count(),
      prisma.term.count(),
      prisma.term.count({ where: { registrationOpensAt: { lte: now }, registrationClosesAt: { gt: now } } }),
      prisma.section.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.registration.count({ where: { status: "ACTIVE" } }),
      prisma.section.aggregate({ where: { status: "PUBLISHED" }, _sum: { capacity: true } }),
      prisma.registration.count({ where: { status: "ACTIVE", section: { status: "PUBLISHED" } } }),
      prisma.section.findMany({
        where: { status: { in: ["PUBLISHED", "DRAFT"] } },
        select: {
          id: true,
          sectionCode: true,
          status: true,
          course: { select: { code: true, titleEn: true, titleKm: true } },
          term: { select: { code: true } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: RECENT_SECTIONS_LIMIT,
      }),
    ]);

  const studentsOf = (type: "BBU" | "EXTERNAL") => studentGroups.find((g) => g.studentType === type)?._count._all ?? 0;
  const sectionsOf = (status: SectionStatus) => sectionGroups.find((g) => g.status === status)?._count._all ?? 0;
  const bbu = studentsOf("BBU");
  const external = studentsOf("EXTERNAL");

  return {
    // The total counts every student, so it stays right even if a student somehow had no type.
    students: { total: studentGroups.reduce((sum, g) => sum + g._count._all, 0), bbu, external },
    courses,
    terms: { total: terms, registrationOpen: termsOpen },
    sections: { published: sectionsOf("PUBLISHED"), draft: sectionsOf("DRAFT"), cancelled: sectionsOf("CANCELLED") },
    activeRegistrations,
    seats: { filled: seatsFilled, capacity: publishedCapacity._sum.capacity ?? 0 },
    recentSections: recent,
  };
}
