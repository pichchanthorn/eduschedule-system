import { BarChart3, BookOpen, CalendarRange, DoorOpen, History, Layers, LayoutDashboard, Megaphone, Network, Presentation, Users, type LucideIcon } from "lucide-react";

export type AdminNavKey = "dashboard" | "reports" | "courses" | "terms" | "classrooms" | "sections" | "students" | "instructors" | "departments" | "announcements" | "activity";
export type AdminNavGroupKey = "overview" | "catalog" | "people" | "system";

export interface AdminNavItem {
  key: AdminNavKey;
  /** An existing admin route. */
  href: string;
  icon: LucideIcon;
}

export interface AdminNavGroup {
  key: AdminNavGroupKey;
  items: readonly AdminNavItem[];
}

/**
 * The admin menu: only pages that exist. (There is no Registrations page: a student's registrations are managed from the
 * student's profile.) "Students" is the student directory; adding a student is its button.
 */
export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    key: "overview",
    items: [
      { key: "dashboard", href: "/admin", icon: LayoutDashboard },
      { key: "reports", href: "/admin/reports", icon: BarChart3 },
    ],
  },
  {
    key: "catalog",
    items: [
      { key: "courses", href: "/admin/courses", icon: BookOpen },
      { key: "terms", href: "/admin/terms", icon: CalendarRange },
      { key: "classrooms", href: "/admin/classrooms", icon: DoorOpen },
      { key: "sections", href: "/admin/sections", icon: Layers },
    ],
  },
  {
    key: "people",
    items: [
      { key: "students", href: "/admin/students", icon: Users },
      { key: "instructors", href: "/admin/instructors", icon: Presentation },
      { key: "departments", href: "/admin/departments", icon: Network },
    ],
  },
  {
    key: "system",
    items: [
      { key: "announcements", href: "/admin/announcements", icon: Megaphone },
      { key: "activity", href: "/admin/activity", icon: History },
    ],
  },
];

/** The pages with their own place in the phone's tab bar. All the others are under its "More" button. */
export const ADMIN_TAB_KEYS: readonly AdminNavKey[] = ["dashboard", "sections", "students", "reports"];

/** Where each section of the admin area lives. "Students" owns everything under /admin/students. */
const AREAS: readonly { key: AdminNavKey; prefix: string }[] = [
  { key: "reports", prefix: "/admin/reports" },
  { key: "courses", prefix: "/admin/courses" },
  { key: "terms", prefix: "/admin/terms" },
  { key: "classrooms", prefix: "/admin/classrooms" },
  { key: "sections", prefix: "/admin/sections" },
  { key: "students", prefix: "/admin/students" },
  { key: "instructors", prefix: "/admin/instructors" },
  { key: "departments", prefix: "/admin/departments" },
  { key: "announcements", prefix: "/admin/announcements" },
  { key: "activity", prefix: "/admin/activity" },
];

/**
 * Which menu item the current page belongs to. The path is the one next-intl's `usePathname` gives (no language
 * prefix). The dashboard is only the exact /admin page; a form page such as /admin/courses/new belongs to Courses.
 * A path outside the menu gives null, so nothing is wrongly marked as current.
 */
export function activeAdminNavKey(pathname: string): AdminNavKey | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/admin") return "dashboard";
  for (const { key, prefix } of AREAS) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return key;
  }
  return null;
}
