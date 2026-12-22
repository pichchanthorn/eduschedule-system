import { Presentation, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LinkPendingIcon } from "./link-pending-icon";

const TABS = [
  { key: "students", href: "/admin/students", icon: Users },
  { key: "instructors", href: "/admin/instructors", icon: Presentation },
] as const;

/** The switch between the two lists of people. They are separate pages, so these are links, with the current one marked. */
export function PeopleTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  const t = useTranslations("adminNav");
  return (
    <nav aria-label={t("groups.people")} className="glass inline-flex max-w-full gap-1 border p-1" data-testid="people-tabs">
      {TABS.map(({ key, href, icon: Icon }) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? "page" : undefined}
          data-testid={`people-tab-${key}`}
          className={cn(
            "inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            key === current ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-white/80 hover:text-foreground",
          )}
        >
          <LinkPendingIcon>
            <Icon className="size-4" />
          </LinkPendingIcon>
          {t(`items.${key}`)}
        </Link>
      ))}
    </nav>
  );
}
