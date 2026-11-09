import { BookOpen, ClipboardList, UserRound, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type StudentNavItem = "sections" | "registrations" | "account";

const ITEMS: readonly { key: StudentNavItem; label: "browse" | "registrations" | "account"; href: string; icon: LucideIcon }[] = [
  { key: "sections", label: "browse", href: "/sections", icon: BookOpen },
  { key: "registrations", label: "registrations", href: "/registrations", icon: ClipboardList },
  { key: "account", label: "account", href: "/account", icon: UserRound },
];

/**
 * The student's menu, shown under the site header on student pages. `current` marks the page the student
 * is on (`aria-current="page"`), so it is announced to screen readers and not only shown with colour.
 * The links wrap onto a second line on a narrow screen, so nothing scrolls sideways.
 */
export async function StudentNav({ current }: { current?: StudentNavItem | undefined }) {
  const t = await getTranslations("studentNav");

  return (
    <nav aria-label={t("label")} className="border-b bg-card" data-testid="student-nav">
      <ul className="mx-auto flex w-full max-w-5xl flex-wrap gap-x-1 gap-y-1 px-4 py-2">
        {ITEMS.map(({ key, label, href, icon: Icon }) => {
          const isCurrent = key === current;
          return (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  isCurrent ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span>{t(label)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
