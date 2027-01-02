import { ClipboardCheck, GraduationCap, Users, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { chipClass } from "@/components/admin/chip";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type SectionTab = "students" | "attendance" | "grades";

/** The pages of one section, for its instructor ("teaching") and for administrators ("admin"). */
export async function SectionTabs({ area, sectionId, current }: { area: "teaching" | "admin"; sectionId: string; current: SectionTab }) {
  const t = await getTranslations("gradebook.tabs");
  const base = `/${area}/sections/${encodeURIComponent(sectionId)}`;
  const tabs: { key: SectionTab; href: string; icon: LucideIcon }[] = [
    { key: "students", href: area === "admin" ? `${base}/roster` : base, icon: Users },
    { key: "attendance", href: `${base}/attendance`, icon: ClipboardCheck },
    { key: "grades", href: `${base}/grades`, icon: GraduationCap },
  ];
  return (
    <nav aria-label={t("label")} data-testid="section-tabs">
      <ul className="flex flex-wrap gap-1.5 sm:gap-2">
        {tabs.map(({ key, href, icon: Icon }) => (
          <li key={key}>
            <Link href={href} aria-current={key === current ? "page" : undefined} className={cn(chipClass(key === current), "max-sm:gap-1.5 max-sm:px-3")}>
              <Icon aria-hidden="true" className="size-4 max-[359px]:hidden" />
              {t(key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
