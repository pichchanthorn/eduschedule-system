import { BookOpen, CalendarDays, ClipboardList, LayoutDashboard, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type StudentNavItem = "sections" | "registrations" | "timetable" | "account";

const ITEMS: readonly { key: StudentNavItem; label: "account" | "browse" | "registrations" | "timetable"; href: string; icon: LucideIcon }[] = [
  { key: "account", label: "account", href: "/account", icon: LayoutDashboard },
  { key: "sections", label: "browse", href: "/sections", icon: BookOpen },
  { key: "registrations", label: "registrations", href: "/registrations", icon: ClipboardList },
  { key: "timetable", label: "timetable", href: "/timetable", icon: CalendarDays },
];

/**
 * The student's menu, rendered ONCE and restyled by screen size (so there is one landmark and one set of
 * links in the page): a tab bar fixed to the bottom on phones, an icon rail on tablets, and a full sidebar
 * with the brand lockup on desktop (1024px and up; below that the lockup lives in the top bar, because the
 * icon rail is too narrow for both the university logo and the system name). `current` marks the page the student is on (`aria-current="page"`), so it is
 * announced to screen readers and not only shown with colour. On the icon rail the labels stay available
 * to screen readers and as a tooltip.
 */
export async function StudentNav({ current, brand }: { current?: StudentNavItem | undefined; brand?: ReactNode }) {
  const t = await getTranslations("studentNav");

  return (
    <nav
      aria-label={t("label")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/90 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgb(37_99_235/0.25)] backdrop-blur md:sticky md:inset-auto md:top-0 md:h-dvh md:w-[4.75rem] md:shrink-0 md:self-start md:border-t-0 md:border-e md:bg-white/70 md:px-3 md:py-6 md:shadow-none lg:w-64 lg:px-4"
      data-testid="student-nav"
    >
      {brand ? <div className="hidden min-w-0 lg:mb-8 lg:flex">{brand}</div> : null}
      <ul className="grid grid-cols-4 gap-1 py-1 md:flex md:flex-col md:gap-2 md:py-0">
        {ITEMS.map(({ key, label, href, icon: Icon }) => {
          const isCurrent = key === current;
          return (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                title={t(label)}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-center text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-11 md:flex-row md:gap-3 md:py-2 md:text-sm lg:justify-start lg:px-4 lg:text-start",
                  isCurrent
                    ? "bg-accent font-semibold text-accent-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                <span className="min-w-0 md:max-lg:sr-only">{t(label)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
