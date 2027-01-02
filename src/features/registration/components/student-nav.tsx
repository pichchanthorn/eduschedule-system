import { BookOpen, CalendarDays, CircleUserRound, ClipboardList, LayoutDashboard, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { PortalNav } from "@/components/layout/portal-nav";

export type StudentNavItem = "sections" | "registrations" | "timetable" | "account" | "profile";

const ITEMS: readonly { key: StudentNavItem; label: "account" | "browse" | "registrations" | "timetable" | "profile"; href: string; icon: LucideIcon }[] = [
  { key: "account", label: "account", href: "/account", icon: LayoutDashboard },
  { key: "sections", label: "browse", href: "/sections", icon: BookOpen },
  { key: "registrations", label: "registrations", href: "/registrations", icon: ClipboardList },
  { key: "timetable", label: "timetable", href: "/timetable", icon: CalendarDays },
  { key: "profile", label: "profile", href: "/profile", icon: CircleUserRound },
];

/** The student's menu. */
export async function StudentNav({ current, brand }: { current?: StudentNavItem | undefined; brand?: ReactNode }) {
  const t = await getTranslations("studentNav");
  return <PortalNav label={t("label")} testId="student-nav" items={ITEMS.map((item) => ({ ...item, label: t(item.label), shortLabel: t(`short.${item.label}`) }))} current={current} brand={brand} />;
}
