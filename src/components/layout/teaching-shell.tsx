import { CalendarDays, CircleUserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BrandLockup } from "./brand-lockup";
import { PortalNav } from "./portal-nav";
import { PortalShell } from "./portal-shell";

interface TeachingShellProps {
  /** Which menu item is the current page. */
  current: "teaching" | "account";
  /** The signed-in instructor's name. Omitted by loading screens, which do not know it yet. */
  userName?: string | undefined;
  children: ReactNode;
}

/** The frame of an instructor's pages: the shared frame with their own, shorter menu. */
export async function TeachingShell({ current, userName, children }: TeachingShellProps) {
  const t = await getTranslations("teaching");
  const tc = await getTranslations("common");
  return (
    <PortalShell
      area="teaching"
      nav={
        <PortalNav
          label={t("menuLabel")}
          testId="teaching-nav"
          brand={<BrandLockup variant="sidebar" href="/teaching" />}
          current={current}
          items={[
            { key: "teaching", label: t("title"), href: "/teaching", icon: CalendarDays },
            { key: "account", label: tc("myAccount"), href: "/account", icon: CircleUserRound },
          ]}
        />
      }
      homeHref="/teaching"
      userName={userName}
    >
      {children}
    </PortalShell>
  );
}
