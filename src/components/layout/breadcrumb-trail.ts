/** Whose pages these are. `/account` exists for all three, so the path alone does not say. */
export type BreadcrumbArea = "admin" | "student" | "teaching";

/** The messages used as names: the ones the menus and the page titles already use, so a trail never says something else. */
export type BreadcrumbLabel =
  | `adminNav.items.${"dashboard" | "reports" | "courses" | "terms" | "classrooms" | "sections" | "students" | "instructors" | "departments" | "announcements" | "activity"}`
  | `${"courses" | "terms" | "classrooms" | "instructors"}.${"createTitle" | "editTitle"}`
  | "sections.createTitle"
  | "sections.viewTitle"
  | "roster.title"
  | `students.form.${"createTitle" | "editTitle"}`
  | "students.profile.title"
  | "announcements.form.createTitle"
  | `studentNav.${"account" | "browse" | "registrations" | "timetable" | "profile"}`
  | "sectionDetail.title"
  | "notifications.title"
  | "teaching.title"
  | "teaching.classListTitle"
  | `gradebook.${"tabs.attendance" | "tabs.grades" | "mine.title"}`
  | "common.myAccount";

export interface Breadcrumb {
  label: BreadcrumbLabel;
  /** Missing on the page the person is on. */
  href?: string;
}

const HOME: Record<BreadcrumbArea, { label: BreadcrumbLabel; href: string }> = {
  admin: { label: "adminNav.items.dashboard", href: "/admin" },
  student: { label: "studentNav.account", href: "/account" },
  teaching: { label: "teaching.title", href: "/teaching" },
};

/** The pages under each home. `*` stands for one id. A page always comes after the page it is opened from. */
const PAGES: Record<BreadcrumbArea, readonly (readonly [pattern: string, label: BreadcrumbLabel])[]> = {
  admin: [
    ["/account", "common.myAccount"],
    ["/admin/reports", "adminNav.items.reports"],
    ["/admin/courses", "adminNav.items.courses"],
    ["/admin/courses/new", "courses.createTitle"],
    ["/admin/courses/*", "courses.editTitle"],
    ["/admin/terms", "adminNav.items.terms"],
    ["/admin/terms/new", "terms.createTitle"],
    ["/admin/terms/*", "terms.editTitle"],
    ["/admin/classrooms", "adminNav.items.classrooms"],
    ["/admin/classrooms/new", "classrooms.createTitle"],
    ["/admin/classrooms/*", "classrooms.editTitle"],
    ["/admin/sections", "adminNav.items.sections"],
    ["/admin/sections/new", "sections.createTitle"],
    ["/admin/sections/*", "sections.viewTitle"],
    ["/admin/sections/*/roster", "roster.title"],
    ["/admin/sections/*/attendance", "gradebook.tabs.attendance"],
    ["/admin/sections/*/grades", "gradebook.tabs.grades"],
    ["/admin/students", "adminNav.items.students"],
    ["/admin/students/new", "students.form.createTitle"],
    ["/admin/students/*", "students.profile.title"],
    ["/admin/students/*/edit", "students.form.editTitle"],
    ["/admin/instructors", "adminNav.items.instructors"],
    ["/admin/instructors/new", "instructors.createTitle"],
    ["/admin/instructors/*", "instructors.editTitle"],
    ["/admin/departments", "adminNav.items.departments"],
    ["/admin/announcements", "adminNav.items.announcements"],
    ["/admin/announcements/new", "announcements.form.createTitle"],
    ["/admin/activity", "adminNav.items.activity"],
  ],
  student: [
    ["/sections", "studentNav.browse"],
    ["/sections/*", "sectionDetail.title"],
    ["/registrations", "studentNav.registrations"],
    ["/registrations/results", "gradebook.mine.title"],
    ["/timetable", "studentNav.timetable"],
    ["/profile", "studentNav.profile"],
    ["/notifications", "notifications.title"],
  ],
  teaching: [
    ["/teaching/sections/*", "teaching.classListTitle"],
    ["/teaching/sections/*/attendance", "gradebook.tabs.attendance"],
    ["/teaching/sections/*/grades", "gradebook.tabs.grades"],
    ["/account", "common.myAccount"],
  ],
};

function labelOf(area: BreadcrumbArea, path: string): BreadcrumbLabel | undefined {
  const parts = path.split("/");
  const matches = (pattern: string) => {
    const wanted = pattern.split("/");
    return wanted.length === parts.length && wanted.every((part, i) => part === "*" || part === parts[i]);
  };
  // An exact address ("new") wins over an id.
  return PAGES[area].find(([pattern]) => pattern === path)?.[1] ?? PAGES[area].find(([pattern]) => matches(pattern))?.[1];
}

/**
 * The way from the area's home to the current page. The path is the one next-intl's `usePathname` gives (no language prefix).
 * Only pages that exist are named: an unknown address, or a page without a name of its own, ends at the last page that has one,
 * which then stays a link.
 */
export function breadcrumbsFor(area: BreadcrumbArea, pathname: string): Breadcrumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const home = HOME[area];
  if (path === home.href) return [{ label: home.label }];

  const trail: Breadcrumb[] = [home];
  const parts = path.split("/").slice(1);
  for (let depth = 1; depth <= parts.length; depth++) {
    const address = `/${parts.slice(0, depth).join("/")}`;
    const label = labelOf(area, address);
    if (label) trail.push(address === path ? { label } : { label, href: address });
  }
  return trail;
}
