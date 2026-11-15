"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { ADMIN_NAV_GROUPS, activeAdminNavKey } from "./admin-nav-items";
import { SignOutButton } from "./sign-out-button";

// Literal class names (so Tailwind finds them): on a phone each group takes as much of the tab bar as it has items.
const GROW: Record<number, string> = { 1: "grow-[1]", 3: "grow-[3]" };

const ITEM_CLASS =
  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[0.7rem] leading-tight font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-11 md:flex-row md:gap-3 md:px-2 md:py-2 md:text-sm lg:justify-start lg:px-3 lg:text-start";

/**
 * The admin menu, rendered ONCE and restyled by screen size, like the student menu: a tab bar fixed to the bottom on
 * phones (with room for the device's safe area), an icon rail on tablets, and a full sidebar on desktop (1024px and
 * up), where the brand and the group names show. The current page is marked with aria-current="page", so it is
 * announced and not only coloured. On the icon rail the labels stay for screen readers and as a tooltip.
 *
 * "My account" and Sign out sit at the foot of the sidebar and the rail. A phone has no room for them in the tab bar,
 * so the top bar carries them there (see AdminShell).
 */
export function AdminNav({ brand }: { brand?: ReactNode }) {
  const t = useTranslations("adminNav");
  const pathname = usePathname();
  const current = activeAdminNavKey(pathname);
  const idPrefix = useId();

  return (
    <nav
      aria-label={t("label")}
      data-testid="admin-nav"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-10px_rgb(15_23_42/0.25)] md:sticky md:inset-auto md:top-0 md:h-dvh md:w-[4.75rem] md:shrink-0 md:flex-col md:self-start md:border-e md:border-t-0 md:px-3 md:py-5 md:shadow-none lg:w-64 lg:px-4"
    >
      {brand ? <div className="hidden min-w-0 lg:mb-6 lg:flex">{brand}</div> : null}

      <div className="flex w-full min-w-0 md:flex-1 md:flex-col md:gap-4">
        {ADMIN_NAV_GROUPS.map((group) => {
          const headingId = `${idPrefix}-${group.key}`;
          return (
            <div key={group.key} className={cn("min-w-0 basis-0 md:grow-0 md:basis-auto", GROW[group.items.length])}>
              {/* The group's name shows on desktop only, but it always names the list for screen readers. */}
              <p id={headingId} className="hidden px-3 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:block">
                {t(`groups.${group.key}`)}
              </p>
              <ul aria-labelledby={headingId} className="flex md:flex-col md:gap-1">
                {group.items.map(({ key, href, icon: Icon }) => {
                  const isCurrent = key === current;
                  return (
                    <li key={key} className="min-w-0 flex-1 md:flex-none">
                      <Link
                        href={href}
                        title={t(`items.${key}`)}
                        aria-current={isCurrent ? "page" : undefined}
                        data-testid={`admin-nav-${key}`}
                        className={cn(
                          ITEM_CLASS,
                          isCurrent ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        <Icon aria-hidden="true" className="size-5 shrink-0" />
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
      <div className="hidden space-y-1 border-t border-border pt-3 md:block md:max-lg:[&_button_span]:sr-only md:max-lg:[&_button]:px-0 [&_button]:w-full">
        <Link
          href="/account"
          title={t("account")}
          className={cn(ITEM_CLASS, "text-muted-foreground hover:bg-secondary hover:text-foreground")}
          data-testid="admin-nav-account"
        >
          <UserRound aria-hidden="true" className="size-5 shrink-0" />
          <span className="min-w-0 md:max-lg:sr-only">{t("account")}</span>
        </Link>
        <SignOutButton />
      </div>
    </nav>
  );
}
