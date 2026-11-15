import { Bell } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** The bell in the student's top bar: a link to the Notification Center with the number of unread notifications. */
export async function NotificationBell({ unread, current }: { unread: number; current: boolean }) {
  const t = await getTranslations("notifications");
  const shown = unread > 99 ? "99+" : String(unread);
  return (
    <Link
      href="/notifications"
      aria-current={current ? "page" : undefined}
      aria-label={unread > 0 ? t("bellUnread", { count: unread }) : t("bell")}
      title={t("bell")}
      data-testid="notification-bell"
      className={cn(
        "relative grid size-11 shrink-0 place-items-center rounded-full outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring md:size-10",
        current ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Bell aria-hidden="true" className="size-5" />
      {unread > 0 ? (
        <span aria-hidden="true" data-testid="notification-unread-count" className="absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-destructive px-1 text-[0.65rem] leading-5 font-semibold text-destructive-foreground">
          {shown}
        </span>
      ) : null}
    </Link>
  );
}
