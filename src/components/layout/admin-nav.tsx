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
  "flex min-h-11 items-center justify-center gap-3 rounded-full px-2 py-2 text-sm leading-tight font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10 lg:justify-start lg:px-3";

/**
 * The admin menu from 768px up: an icon rail on tablets, and a full sidebar on desktop (1024px and up), where the brand
 * and the group names show. On a phone the tab bar (admin-tab-bar.tsx) takes its place. The current page is marked with
 * aria-current="page", so it is announced and not only coloured. On the icon rail the labels stay for screen readers and
 * as a tooltip.
 *
 * "My account" and Sign out sit at the foot, always in view: on a short screen only the list above them scrolls,
 * and its scrollbar shows while the pointer or the keyboard is in it.
 */
export function AdminNav({ brand }: { brand?: ReactNode }) {
  const t = useTranslations("adminNav");
  const pathname = usePathname();
  const current = activeAdminNavKey(pathname);
  const idPrefix = useId();
  const currentRef = useRef<HTMLAnchorElement>(null);

  // On a short screen the list holds more pages than fit: bring the current one into view.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <nav
      aria-label={t("label")}
      data-testid="admin-nav"
      className="glass-bar sticky top-2 my-2 ms-2 hidden h-[calc(100dvh-1rem)] w-[4.75rem] shrink-0 flex-col self-start overflow-hidden rounded-[1.75rem] border px-2.5 py-3 md:flex lg:w-64 lg:px-3"
    >
      {brand ? <div className="hidden min-w-0 lg:mb-2 lg:flex">{brand}</div> : null}

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-1 [scrollbar-color:transparent_transparent] [scrollbar-width:thin] focus-within:[scrollbar-color:var(--border-strong)_transparent] hover:[scrollbar-color:var(--border-strong)_transparent] lg:gap-2">
        {ADMIN_NAV_GROUPS.map((group) => {
          const headingId = `${idPrefix}-${group.key}`;
          return (
            <div key={group.key} className="min-w-0 shrink-0">
              {/* The group's name shows on desktop only, but it always names the list for screen readers. */}
              <p id={headingId} className="hidden px-3 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:block">
                {t(`groups.${group.key}`)}
              </p>
              <ul aria-labelledby={headingId} className="flex flex-col gap-1 lg:gap-0.5">
                {group.items.map(({ key, href, icon: Icon }) => {
                  const isCurrent = key === current;
                  return (
                    <li key={key} className="min-w-0">
                      <Link
                        ref={isCurrent ? currentRef : undefined}
                        href={href}
                        title={t(`items.${key}`)}
                        aria-current={isCurrent ? "page" : undefined}
                        data-testid={`admin-nav-${key}`}
                        className={cn(
                          ITEM_CLASS,
                          isCurrent ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-white/80 hover:text-foreground",
                        )}
                      >
                        <LinkPendingIcon>
                          <Icon className="size-5" />
                        </LinkPendingIcon>
                        <span className="min-w-0 max-lg:sr-only">{t(`items.${key}`)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {/* On the icon rail Sign out keeps its label for screen readers and shows the icon alone. */}
      <div className="shrink-0 space-y-1 border-t border-border pt-3 max-lg:[&_button_span]:sr-only max-lg:[&_button]:px-0 [&_button]:w-full">
        <Link
          href="/account"
          title={t("account")}
          className={cn(ITEM_CLASS, "text-muted-foreground hover:bg-white/80 hover:text-foreground")}
          data-testid="admin-nav-account"
        >
          <LinkPendingIcon>
            <UserRound className="size-5" />
          </LinkPendingIcon>
          <span className="min-w-0 max-lg:sr-only">{t("account")}</span>
        </Link>
        <SignOutButton />
      </div>
    </nav>
  );
}
