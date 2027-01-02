"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { breadcrumbsFor, type BreadcrumbArea } from "./breadcrumb-trail";

/**
 * Where the current page sits, as links back up. From 1024px it is in the top bar ("bar"); below that the logo needs the bar, so it is
 * a small line above the page's title ("page"), left out on the area's home, where it would only repeat the title. CSS shows one of
 * the two, so there is one landmark at any width. The line above the title wraps, so a phone never cuts off a name.
 */
export function Breadcrumbs({ area, placement }: { area: BreadcrumbArea; placement: "bar" | "page" }) {
  const t = useTranslations();
  const trail = breadcrumbsFor(area, usePathname());
  if (placement === "page" && trail.length < 2) return null;

  return (
    <nav aria-label={t("common.breadcrumb")} data-testid={`breadcrumbs-${placement}`} className={cn("min-w-0 text-sm", placement === "bar" ? "hidden flex-1 lg:block" : "-mt-2 mb-1 lg:hidden")}>
      <ol className={cn("flex min-w-0 items-center gap-x-1", placement === "page" && "flex-wrap")}>
        {trail.map(({ label, href }, i) => (
          <li key={label} className={cn("flex items-center gap-1", i === trail.length - 1 ? "min-w-0" : "shrink-0")}>
            {i > 0 ? <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" /> : null}
            {href ? (
              <Link href={href} className="inline-flex min-h-9 items-center rounded-md text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {t(label)}
              </Link>
            ) : (
              <span aria-current="page" className="truncate font-medium">
                {t(label)}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
