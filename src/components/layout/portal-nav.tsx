import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LinkPendingIcon } from "./link-pending-icon";

export interface PortalNavItem {
  key: string;
  /** Already translated. */
  label: string;
  /** A shorter name for the phone's tab bar, where the label would take two or three lines. Already translated. */
  shortLabel?: string | undefined;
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
 * links in the page): a glass tab bar floating above the bottom edge on phones, an icon rail on tablets, and a full sidebar
 * with the brand lockup on desktop (1024px and up; below that the lockup lives in the top bar, because the
 * icon rail is too narrow for both the university logo and the system name). `current` marks the page the person is on (`aria-current="page"`), so it is
 * announced to screen readers and not only shown with colour. On the icon rail the labels stay available
 * to screen readers and as a tooltip.
 */
export function PortalNav({ label, items, current, brand, testId }: PortalNavProps) {
  return (
    <>
      <div aria-hidden="true" className="tab-bar-fade pointer-events-none fixed inset-x-0 bottom-0 z-10 h-[calc(6.5rem+env(safe-area-inset-bottom))] md:hidden" />
      <nav
        aria-label={label}
        className="glass-bar fixed inset-x-3 bottom-[calc(0.625rem+env(safe-area-inset-bottom))] z-40 rounded-[1.75rem] border px-1.5 md:sticky md:inset-auto md:top-2 md:my-2 md:ms-2 md:h-[calc(100dvh-1rem)] md:w-[4.75rem] md:shrink-0 md:self-start md:px-2.5 md:py-5 lg:w-60 lg:px-3"
        data-testid={testId}
      >
        {brand ? <div className="hidden min-w-0 lg:mb-8 lg:flex">{brand}</div> : null}
        <ul className="grid auto-cols-[minmax(min-content,1fr)] grid-flow-col gap-0.5 py-1 md:flex md:flex-col md:gap-2 md:py-0">
          {items.map(({ key, label: text, shortLabel, href, icon: Icon }) => {
            const isCurrent = key === current;
            return (
              <li key={key} className="min-w-0">
                <Link
                  href={href}
                  title={text}
                  aria-current={isCurrent ? "page" : undefined}
                  className={cn(
                    "flex h-full min-h-12 flex-col items-center justify-center gap-1 rounded-[1.35rem] px-1 py-1.5 text-center text-[0.7rem] max-[359px]:px-0.5 max-[359px]:text-[0.65rem] leading-tight font-medium outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] md:h-auto md:min-h-11 md:flex-row md:gap-3 md:rounded-full md:py-2 md:text-sm md:leading-normal lg:justify-start lg:px-4 lg:text-start",
                    isCurrent
                      ? "bg-primary font-semibold text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-white/80 hover:text-foreground",
                  )}
                >
                  <LinkPendingIcon>
                    <Icon className="size-5" />
                  </LinkPendingIcon>
                  {shortLabel ? <span className="whitespace-nowrap md:hidden">{shortLabel}</span> : null}
                  <span className={cn("min-w-0 max-md:whitespace-nowrap md:max-lg:sr-only", shortLabel && "max-md:hidden")}>{text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
