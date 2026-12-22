import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LinkPendingIcon } from "./link-pending-icon";

export interface PortalNavItem {
  key: string;
  /** Already translated. */
  label: string;
  href: string;
  icon: LucideIcon;
}

interface PortalNavProps {
  /** The menu's name for screen readers. */
  label: string;
  items: readonly PortalNavItem[];
  current?: string | undefined;
  brand?: ReactNode;
  testId: string;
}

/**
 * The menu of the student and the teaching pages, rendered ONCE and restyled by screen size (so there is one landmark and one set of
 * links in the page): a tab bar fixed to the bottom on phones, an icon rail on tablets, and a full sidebar
 * with the brand lockup on desktop (1024px and up; below that the lockup lives in the top bar, because the
 * icon rail is too narrow for both the university logo and the system name). `current` marks the page the person is on (`aria-current="page"`), so it is
 * announced to screen readers and not only shown with colour. On the icon rail the labels stay available
 * to screen readers and as a tooltip.
 */
export function PortalNav({ label, items, current, brand, testId }: PortalNavProps) {
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-10px_rgb(28_25_23/0.25)] md:sticky md:inset-auto md:top-0 md:h-dvh md:w-[4.75rem] md:shrink-0 md:self-start md:border-t-0 md:bg-transparent md:px-3 md:py-6 md:shadow-none lg:w-64 lg:px-4"
      data-testid={testId}
    >
      {brand ? <div className="hidden min-w-0 lg:mb-8 lg:flex">{brand}</div> : null}
      <ul className="grid auto-cols-fr grid-flow-col gap-1 py-1 md:flex md:flex-col md:gap-2 md:py-0">
        {items.map(({ key, label: text, href, icon: Icon }) => {
          const isCurrent = key === current;
          return (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                title={text}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-center text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-11 md:flex-row md:gap-3 md:rounded-full md:py-2 md:text-sm lg:justify-start lg:px-4 lg:text-start",
                  isCurrent
                    ? "bg-accent font-semibold text-accent-foreground md:bg-card md:shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <LinkPendingIcon>
                  <Icon className="size-5" />
                </LinkPendingIcon>
                <span className="min-w-0 md:max-lg:sr-only">{text}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
