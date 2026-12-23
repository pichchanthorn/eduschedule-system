import { BookOpen, CalendarRange, Layers, UserPlus, type LucideIcon } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { localizedTitle } from "@/domain/catalog";
import { CAMBODIA_TIME_ZONE } from "@/domain/timezone";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { RegistrationBanner } from "../rules";

// The most common task first: on a wide screen it is the filled button. Each one goes to a page that already exists.
const QUICK_ACTIONS: readonly { key: "sections" | "students" | "courses" | "terms"; action: "createSection" | "addStudent" | "createCourse" | "createTerm"; href: string; icon: LucideIcon }[] = [
  { key: "sections", action: "createSection", href: "/admin/sections/new", icon: Layers },
  { key: "students", action: "addStudent", href: "/admin/students/new", icon: UserPlus },
  { key: "courses", action: "createCourse", href: "/admin/courses/new", icon: BookOpen },
  { key: "terms", action: "createTerm", href: "/admin/terms/new", icon: CalendarRange },
];

// A row of icons with a name under each on a phone; ordinary buttons from 640px.
const ACTION =
  "group flex h-full min-w-0 flex-col items-center gap-1.5 rounded-2xl text-center text-xs leading-tight font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white sm:h-10 sm:flex-row sm:gap-2 sm:rounded-full sm:px-4 sm:text-sm sm:whitespace-nowrap";
const ICON = "grid size-12 shrink-0 place-items-center rounded-2xl transition-colors sm:size-auto sm:rounded-none sm:bg-transparent [&>svg]:size-5 sm:[&>svg]:size-4";

/** The top of the dashboard: the day, the welcome, what can be created, and where registration stands. */
export async function DashboardHero({ name, now, banner, locale }: { name: string; now: Date; banner: RegistrationBanner; locale: string }) {
  const t = await getTranslations("admin");
  const format = await getFormatter();

  return (
    <header className="dash-hero student-rise grid gap-5 rounded-[1.75rem] p-5 text-white sm:p-7 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-center lg:gap-8" data-testid="admin-hero">
      <div className="contents lg:block lg:space-y-6">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-white/75">{format.dateTime(now, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: CAMBODIA_TIME_ZONE })}</p>
          <h1 className="text-2xl leading-snug font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">{t("welcome", { name })}</h1>
        </div>
        <nav aria-label={t("quickActions.heading")} className="max-lg:order-last">
          <ul className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
            {QUICK_ACTIONS.map(({ key, action, href, icon: Icon }, index) => (
              <li key={key} className="min-w-0" data-testid={`admin-tool-${key}`}>
                <Link href={href} className={cn(ACTION, index === 0 ? "sm:bg-white sm:text-foreground sm:hover:bg-white/90" : "sm:bg-white/10 sm:hover:bg-white/20")}>
                  <span aria-hidden="true" className={cn(ICON, index === 0 ? "bg-white text-foreground" : "bg-white/12 group-hover:bg-white/20")}>
                    <Icon />
                  </span>
                  {t(`quickActions.${action}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <RegistrationCard banner={banner} locale={locale} />
    </header>
  );
}

async function RegistrationCard({ banner, locale }: { banner: RegistrationBanner; locale: string }) {
  const t = await getTranslations("admin.dashboard.registration");
  const format = await getFormatter();
  const day = (moment: Date) => format.dateTime(moment, { day: "numeric", month: "short", year: "numeric", timeZone: CAMBODIA_TIME_ZONE });
  const frame = "min-w-0 rounded-3xl border border-white/12 bg-white/8 p-4";

  if (banner.state === "NONE") {
    return (
      <div className={cn(frame, "space-y-1")} data-testid="admin-registration" data-state="NONE">
        <p className="font-medium">{t("none")}</p>
        <p className="text-sm text-white/75">{t("noneHint")}</p>
        <Link href="/admin/terms" className="inline-block rounded text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-white">
          {t("manage")}
        </Link>
      </div>
    );
  }

  const open = banner.state === "OPEN";
  return (
    <div className={frame} data-testid="admin-registration" data-state={banner.state}>
      <p className="flex items-center gap-2 text-sm font-medium">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", open ? "bg-emerald-400 ring-4 ring-emerald-400/20" : "bg-amber-300 ring-4 ring-amber-300/20")} />
        {t(open ? "open" : "upcoming")}
      </p>
      <div className="mt-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <Link href={`/admin/terms/${banner.term.id}`} className="block rounded font-semibold underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-white">
            {localizedTitle(banner.term.nameEn, banner.term.nameKm, locale)}
          </Link>
          <p className="text-sm text-white/75">{open ? t("closes", { date: day(banner.term.registrationClosesAt) }) : t("opens", { date: day(banner.term.registrationOpensAt) })}</p>
        </div>
        <p className="flex shrink-0 flex-col items-end">
          <span className="text-3xl leading-none font-semibold">{format.number(banner.daysLeft)}</span>
          <span className="mt-1 text-xs text-white/75">{t(open ? "daysLeft" : "opensIn")}</span>
        </p>
      </div>
      {open ? (
        <div role="img" aria-label={t("elapsed", { percent: banner.elapsedPercent })} title={t("elapsed", { percent: banner.elapsedPercent })} className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-white" style={{ width: `${banner.elapsedPercent}%` }} />
        </div>
      ) : null}
      {open && banner.others > 0 ? <p className="mt-2 text-xs text-white/75">{t("others", { count: banner.others })}</p> : null}
    </div>
  );
}
