import { BookOpen, CalendarRange, Layers, LayoutDashboard, UserPlus, type LucideIcon } from "lucide-react";

export type AdminNavKey = "dashboard" | "courses" | "terms" | "sections" | "students";
export type AdminNavGroupKey = "overview" | "catalog" | "people";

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
 * The admin menu: only pages that exist. (There is no Registrations page yet, so it is not listed.) "Students" goes to
 * the existing "add a student" page, the only students page there is.
 */
export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  { key: "overview", items: [{ key: "dashboard", href: "/admin", icon: LayoutDashboard }] },
  {
    key: "catalog",
    items: [
      { key: "courses", href: "/admin/courses", icon: BookOpen },
      { key: "terms", href: "/admin/terms", icon: CalendarRange },
      { key: "sections", href: "/admin/sections", icon: Layers },
    ],
  },
  { key: "people", items: [{ key: "students", href: "/admin/students/new", icon: UserPlus }] },
];

/** Where each section of the admin area lives. "Students" owns everything under /admin/students. */
const AREAS: readonly { key: AdminNavKey; prefix: string }[] = [
  { key: "courses", prefix: "/admin/courses" },
  { key: "terms", prefix: "/admin/terms" },
  { key: "sections", prefix: "/admin/sections" },
  { key: "students", prefix: "/admin/students" },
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
