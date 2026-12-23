import type { ReactNode } from "react";
import { countMyUnread } from "@/features/notifications/center";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { StudentNav, type StudentNavItem } from "@/features/registration/components/student-nav";
import { getCurrentUser } from "@/server/session";
import { BrandLockup } from "./brand-lockup";
import { PortalShell } from "./portal-shell";

export { PortalPageHeader as StudentPageHeader } from "./portal-shell";

interface StudentShellProps {
  /** Which menu item is the current page ("notifications" is the bell, which is not a menu item). */
  current: StudentNavItem | "notifications";
  /** The signed-in student's name. Omitted by loading screens, which do not know it yet. */
  userName?: string | undefined;
  children: ReactNode;
}

/** The bell's number. A failure here must never break the page, so it reads as zero. */
async function unreadCount(): Promise<number> {
  try {
    const me = await getCurrentUser();
    return me?.role === "STUDENT" ? await countMyUnread(me.id) : 0;
  } catch {
    return 0;
  }
}

/** The frame of every student page: the shared frame with the student menu and the notification bell. */
export async function StudentShell({ current, userName, children }: StudentShellProps) {
  return (
    <PortalShell
      area="student"
      nav={<StudentNav current={current === "notifications" ? undefined : current} brand={<BrandLockup variant="sidebar" />} />}
      homeHref="/account"
      profileHref="/profile"
      topBar={userName ? <NotificationBell unread={await unreadCount()} current={current === "notifications"} /> : null}
      userName={userName}
    >
      {children}
    </PortalShell>
  );
}
