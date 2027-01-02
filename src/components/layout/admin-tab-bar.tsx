"use client";

import { Ellipsis } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { ADMIN_NAV_GROUPS, ADMIN_TAB_KEYS, activeAdminNavKey } from "./admin-nav-items";
import { LinkPendingIcon } from "./link-pending-icon";

const TAB_CLASS =
  "flex h-full min-h-12 w-full flex-col items-center justify-center gap-1 rounded-[1.35rem] px-1 py-1.5 text-center text-[0.7rem] leading-tight whitespace-nowrap max-[359px]:text-[0.65rem] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const CURRENT = "bg-primary font-semibold text-primary-foreground shadow-sm";
const OTHER = "text-muted-foreground hover:bg-accent hover:text-foreground";

const ITEMS = ADMIN_NAV_GROUPS.flatMap((group) => group.items);
const TABS = ADMIN_TAB_KEYS.flatMap((key) => ITEMS.filter((item) => item.key === key));
const MORE = ITEMS.filter((item) => !ADMIN_TAB_KEYS.includes(item.key));

/**
 * The admin menu on a phone (under 768px; from there it is the sidebar, admin-nav.tsx): the pages used most, and a "More"
 * button that opens the rest, so everything fits the width and nothing scrolls sideways. "More" is marked while the
 * current page is one of its own. My account and Sign out are in the top bar (see AdminShell).
 */
export function AdminTabBar() {
  const t = useTranslations("adminNav");
  const tDialog = useTranslations("students.dialog");
  const pathname = usePathname();
  const current = activeAdminNavKey(pathname);
  const [open, setOpen] = useState(false);
  const [openedOn, setOpenedOn] = useState(pathname);

  // The sheet stays open, with its spinner, until the chosen page is there.
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }

  return (
    <>
      <div aria-hidden="true" className="tab-bar-fade pointer-events-none fixed inset-x-0 bottom-0 z-10 h-[calc(6.5rem+env(safe-area-inset-bottom))] md:hidden" />
      <nav
        aria-label={t("label")}
        data-testid="admin-tab-bar"
        className="glass-bar fixed inset-x-3 bottom-[calc(0.625rem+env(safe-area-inset-bottom))] z-40 rounded-[1.75rem] border px-1.5 md:hidden"
      >
        <ul className="grid auto-cols-[minmax(min-content,1fr)] grid-flow-col gap-0.5 py-1">
          {TABS.map(({ key, href, icon: Icon }) => (
            <li key={key} className="min-w-0">
              <Link href={href} aria-current={key === current ? "page" : undefined} data-testid={`admin-tab-${key}`} className={cn(TAB_CLASS, key === current ? CURRENT : OTHER)}>
                <LinkPendingIcon>
                  <Icon className="size-5" />
                </LinkPendingIcon>
                {t(`items.${key}`)}
              </Link>
            </li>
          ))}
          <li className="min-w-0">
            <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} data-testid="admin-tab-more" className={cn(TAB_CLASS, MORE.some((item) => item.key === current) ? CURRENT : OTHER)}>
              <Ellipsis aria-hidden="true" className="size-5" />
              {t("more")}
            </button>
          </li>
        </ul>
      </nav>

      <Dialog sheet open={open} onClose={() => setOpen(false)} title={t("more")} closeLabel={tDialog("close")}>
        <ul className="grid gap-2 min-[430px]:grid-cols-2">
          {MORE.map(({ key, href, icon: Icon }) => (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                // The page behind the sheet already is this one: nothing will load, so close it here.
                onClick={href === pathname ? () => setOpen(false) : undefined}
                aria-current={key === current ? "page" : undefined}
                data-testid={`admin-more-${key}`}
                className={cn(
                  "flex min-h-12 items-center gap-2 rounded-2xl border border-border px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  key === current ? CURRENT : "hover:bg-secondary",
                )}
              >
                <LinkPendingIcon>
                  <Icon className="size-5" />
                </LinkPendingIcon>
                <span className="min-w-0 [overflow-wrap:anywhere]">{t(`items.${key}`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
