"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { ADMIN_NAV_GROUPS, activeAdminNavKey } from "./admin-nav-items";
import { LinkPendingIcon } from "./link-pending-icon";
import { SignOutButton } from "./sign-out-button";

const ITEM_CLASS =
  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[0.7rem] leading-tight font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-11 md:flex-row md:gap-3 md:rounded-full md:px-2 md:py-2 md:text-sm lg:min-h-10 lg:justify-start lg:px-3 lg:text-start";

/**
 * The admin menu, rendered ONCE and restyled by screen size, like the student menu: a tab bar fixed to the bottom on
 * phones (with room for the device's safe area), an icon rail on tablets, and a full sidebar on desktop (1024px and
 * up), where the brand and the group names show. The current page is marked with aria-current="page", so it is
 * announced and not only coloured. On the icon rail the labels stay for screen readers and as a tooltip.
 *
 * "My account" and Sign out sit at the foot of the sidebar and the rail, always in view: on a short screen only the list
 * above them scrolls. A phone has no room for them in the tab bar, so the top bar carries them there (see AdminShell).
 */
export function AdminNav({ brand }: { brand?: ReactNode }) {
  const t = useTranslations("adminNav");
  const pathname = usePathname();
  const current = activeAdminNavKey(pathname);
  const idPrefix = useId();
  const currentRef = useRef<HTMLAnchorElement>(null);

  // The tab bar (and, on a short screen, the sidebar) holds more pages than fit: bring the current one into view.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);

  return (
    <nav
      aria-label={t("label")}
      data-testid="admin-nav"
      className="fixed inset-x-0 bottom-0 z-40 flex overflow-x-auto border-t border-border bg-card px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-10px_rgb(15_23_42/0.25)] md:sticky md:inset-auto md:top-0 md:h-dvh md:w-[4.75rem] md:shrink-0 md:flex-col md:self-start md:overflow-hidden md:border-t-0 md:bg-transparent md:px-3 md:py-5 md:shadow-none lg:w-64 lg:px-4"
    >
      {brand ? <div className="hidden min-w-0 lg:mb-4 lg:flex">{brand}</div> : null}

      <div className="flex min-w-full md:-mx-1 md:min-h-0 md:min-w-0 md:flex-1 md:flex-col md:gap-4 md:overflow-y-auto md:px-1 md:py-1 lg:gap-3">
        {ADMIN_NAV_GROUPS.map((group) => {
          const headingId = `${idPrefix}-${group.key}`;
          return (
            <div key={group.key} className="shrink-0 grow md:min-w-0 md:grow-0">
              {/* The group's name shows on desktop only, but it always names the list for screen readers. */}
              <p id={headingId} className="hidden px-3 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:block">
                {t(`groups.${group.key}`)}
              </p>
              <ul aria-labelledby={headingId} className="flex md:flex-col md:gap-1 lg:gap-0.5">
                {group.items.map(({ key, href, icon: Icon }) => {
                  const isCurrent = key === current;
                  return (
                    <li key={key} className="min-w-[4.5rem] flex-1 md:min-w-0 md:flex-none">
                      <Link
                        ref={isCurrent ? currentRef : undefined}
                        href={href}
                        title={t(`items.${key}`)}
                        aria-current={isCurrent ? "page" : undefined}
                        data-testid={`admin-nav-${key}`}
                        className={cn(
                          ITEM_CLASS,
                          isCurrent ? "bg-accent font-semibold text-accent-foreground md:bg-card md:shadow-sm" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        <LinkPendingIcon>
                          <Icon className="size-5" />
                        </LinkPendingIcon>
                        <span className="min-w-0 md:max-lg:sr-only">{t(`items.${key}`)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Tablet and desktop only. On the icon rail Sign out keeps its label for screen readers and shows the icon alone. */}
      <div className="hidden shrink-0 space-y-1 border-t border-border pt-3 md:block md:max-lg:[&_button_span]:sr-only md:max-lg:[&_button]:px-0 [&_button]:w-full">
        <Link
          href="/account"
          title={t("account")}
          className={cn(ITEM_CLASS, "text-muted-foreground hover:bg-accent hover:text-foreground")}
          data-testid="admin-nav-account"
        >
          <LinkPendingIcon>
            <UserRound className="size-5" />
          </LinkPendingIcon>
          <span className="min-w-0 md:max-lg:sr-only">{t("account")}</span>
        </Link>
        <SignOutButton />
      </div>
    </nav>
  );
}
