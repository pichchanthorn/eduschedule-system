import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { addDays } from "@/domain/schedule";
import { cambodiaToday, formatDateOnly, parseDateOnly } from "@/domain/timezone";
import { assertAdmin } from "@/features/catalog/authorization";
import { meetingOrder, meetingSelect, toMeeting } from "@/features/catalog/meetings";
import { getAdminOverview, type AdminOverviewDto } from "@/features/catalog/overview";
import { getDailyCounts } from "@/features/reports/reports";
import { prisma } from "@/server/db";
import {
  attentionItems,
  focusTerm,
  recentDays,
  registrationBanner,
  seatRows,
  TREND_DAYS,
  weekOf,
  type AttentionItem,
  type DashboardSection,
  type DashboardTerm,
  type DayPoint,
  type RegistrationBanner,
  type SeatRow,
  type WeekDay,
} from "./rules";

export interface DashboardDto {
  now: Date;
  /** Today's date in Cambodia, "YYYY-MM-DD". */
  today: string;
  overview: AdminOverviewDto;
  banner: RegistrationBanner;
  /** The term the seats and the week are about. Null when there is no term. */
  term: DashboardTerm | null;
  /** The last {@link TREND_DAYS} days, today last. */
  days: DayPoint[];
  seats: SeatRow[];
  week: WeekDay[];
  attention: AttentionItem[];
}

/**
 * Everything the admin dashboard shows except the activity feed (which is the activity log's own query), read-only and counted from
 * the database. ADMIN only, re-checked in the database. `now` comes from the clock, so tests can fix it.
 */
export async function getDashboard(actorId: string, options: { clock?: Clock } = {}): Promise<DashboardDto> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const today = cambodiaToday(now);

  const [overview, counts, termRows, newAccounts] = await Promise.all([
    getAdminOverview(actorId, { clock: () => now }),
    getDailyCounts(actorId, addDays(today, 1 - TREND_DAYS)),
    prisma.term.findMany({
      select: { id: true, code: true, nameEn: true, nameKm: true, startDate: true, endDate: true, registrationOpensAt: true, registrationClosesAt: true },
      orderBy: [{ startDate: "desc" }, { code: "asc" }],
    }),
    // Accounts whose owner has never replaced the temporary password they were given.
    prisma.user.count({ where: { role: "STUDENT", mustChangePassword: true } }),
  ]);
  const terms: DashboardTerm[] = termRows.map((t) => ({ ...t, startDate: formatDateOnly(t.startDate), endDate: formatDateOnly(t.endDate) }));
  const term = focusTerm(terms, today);

  // Terms that are over are only read when nothing newer exists.
  const rows = await prisma.section.findMany({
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
  });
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
    banner: registrationBanner(terms, now),
    term,
    days: recentDays(counts, today, TREND_DAYS, overview.activeRegistrations),
    seats: term ? seatRows(sections, term.id) : [],
    week: term ? weekOf(sections, term.id) : [],
    attention: attentionItems({ sections, terms, now, today, newAccounts }),
  };
}
