import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { addDays } from "@/domain/schedule";
import { cambodiaToday, formatDateOnly, parseDateOnly } from "@/domain/timezone";
import { assertAdmin } from "@/features/catalog/authorization";
import { meetingOrder, meetingSelect, toMeeting } from "@/features/catalog/meetings";
import { getAdminOverview, type AdminOverviewDto } from "@/features/catalog/overview";
import type { ReportScope } from "@/features/reports/filters";
import { getCourseSummary, getDailyCounts, getDepartmentDistribution } from "@/features/reports/reports";
import { prisma } from "@/server/db";
import {
  attentionItems,
  focusTerm,
  recentDays,
  registrationBanner,
  seatRows,
  topCourses,
  topDepartments,
  TREND_DAYS,
  weekOf,
  type AttentionItem,
  type CourseCount,
  type DashboardSection,
  type DashboardTerm,
  type DayPoint,
  type DepartmentCount,
  type RegistrationBanner,
  type SeatRow,
  type WeekDay,
} from "./rules";

export interface DashboardDto {
  now: Date;
  /** Today's date in Cambodia, "YYYY-MM-DD". */
  today: string;
  overview: AdminOverviewDto;
  /** Instructors who can be given a class, and how many of them can sign in. */
  instructors: { active: number; withAccount: number };
  banner: RegistrationBanner;
  /** The term the seats and the week are about. Null when there is no term. */
  term: DashboardTerm | null;
  /** The last {@link TREND_DAYS} days, today last. */
  days: DayPoint[];
  /** Active registrations in the term's published sections, by course and student type. */
  courses: CourseCount[];
  /** Students by their current department. */
  departments: { named: DepartmentCount[]; others: number };
  seats: SeatRow[];
  week: WeekDay[];
  attention: AttentionItem[];
}

/** Every student in every term. */
const ALL: ReportScope = { termId: null, type: null, department: null, course: null };

/**
 * Everything the admin dashboard shows except the activity feed (which is the activity log's own query), read-only and counted from
 * the database. ADMIN only, re-checked in the database. `now` comes from the clock, so tests can fix it.
 */
export async function getDashboard(actorId: string, options: { clock?: Clock } = {}): Promise<DashboardDto> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const today = cambodiaToday(now);

  const [overview, counts, termRows, newAccounts, instructors, withAccount, departments] = await Promise.all([
    getAdminOverview(actorId, { clock: () => now }),
    getDailyCounts(actorId, addDays(today, 1 - TREND_DAYS)),
    prisma.term.findMany({
      select: { id: true, code: true, nameEn: true, nameKm: true, startDate: true, endDate: true, registrationOpensAt: true, registrationClosesAt: true },
      orderBy: [{ startDate: "desc" }, { code: "asc" }],
    }),
    // Accounts whose owner has never replaced the temporary password they were given.
    prisma.user.count({ where: { role: "STUDENT", mustChangePassword: true } }),
    prisma.instructor.count({ where: { isActive: true } }),
    prisma.instructor.count({ where: { isActive: true, userId: { not: null } } }),
    getDepartmentDistribution(actorId, ALL),
  ]);
  const terms: DashboardTerm[] = termRows.map((t) => ({ ...t, startDate: formatDateOnly(t.startDate), endDate: formatDateOnly(t.endDate) }));
  const term = focusTerm(terms, today);

  const [courses, rows] = await Promise.all([
    term ? getCourseSummary(actorId, { ...ALL, termId: term.id }) : [],
    // Terms that are over are only read when nothing newer exists.
    prisma.section.findMany({
      where: { status: { in: ["PUBLISHED", "DRAFT"] }, OR: [{ term: { endDate: { gte: parseDateOnly(today)! } } }, ...(term ? [{ termId: term.id }] : [])] },
      select: {
        id: true,
        sectionCode: true,
        status: true,
        capacity: true,
        instructorId: true,
        instructorName: true,
        termId: true,
        course: { select: { code: true, titleEn: true, titleKm: true } },
        meetings: { select: meetingSelect, orderBy: meetingOrder },
        _count: { select: { registrations: { where: { status: "ACTIVE" } } } },
      },
    }),
  ]);
  const sections: DashboardSection[] = rows.map((s) => ({
    id: s.id,
    sectionCode: s.sectionCode,
    status: s.status === "DRAFT" ? "DRAFT" : "PUBLISHED",
    capacity: s.capacity,
    active: s._count.registrations,
    hasInstructor: s.instructorId !== null || s.instructorName !== null,
    termId: s.termId,
    course: s.course,
    meetings: s.meetings.map(toMeeting),
  }));

  return {
    now,
    today,
    overview,
    instructors: { active: instructors, withAccount },
    banner: registrationBanner(terms, now),
    term,
    days: recentDays(counts, today, TREND_DAYS, overview.activeRegistrations),
    courses: topCourses(courses.map((c) => ({ code: c.code, titleEn: c.titleEn, titleKm: c.titleKm, bbu: c.activeBbu, external: c.activeExternal }))),
    departments: topDepartments(departments),
    seats: term ? seatRows(sections, term.id) : [],
    week: term ? weekOf(sections, term.id) : [],
    attention: attentionItems({ sections, terms, now, today, newAccounts }),
  };
}
