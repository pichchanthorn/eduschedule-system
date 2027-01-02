import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { WEEKDAYS } from "@/domain/schedule";
import { ALL_TERMS, countFilters, DAY_PART_KEYS, SEARCH_MAX, type SectionFilters } from "../browse";
import { FilterPanel } from "@/components/filter-panel";

interface BrowseFilterProps {
  terms: { id: string; label: string }[];
  /** Null means every term. */
  selectedTermId: string | null;
  instructors: readonly string[];
  filters: SectionFilters;
}

/** The search box and the choices above the sections. A plain GET form: it works without JavaScript and keeps the choices in the URL. */
export function BrowseFilter({ terms, selectedTermId, instructors, filters }: BrowseFilterProps) {
  const t = useTranslations("browse");
  const tDay = useTranslations("schedule.days");
  const count = countFilters(filters);

  return (
    <form method="get" role="search" className="student-card student-rise space-y-3 rounded-2xl border border-border/60 bg-card p-4 md:space-y-4 md:p-5" data-testid="browse-filter">
      <div className="space-y-1.5">
        <label htmlFor="browse-search" className="text-sm font-medium max-md:sr-only">
          {t("searchLabel")}
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground max-sm:hidden" />
            <Input id="browse-search" type="search" name="q" defaultValue={filters.search} maxLength={SEARCH_MAX} placeholder={t("searchPlaceholder")} autoComplete="off" enterKeyHint="search" className="rounded-xl max-sm:pe-2 max-sm:placeholder:text-sm sm:ps-10" />
          </div>
          <Button type="submit" variant="outline" size="icon" aria-label={t("search")}>
            <Search aria-hidden="true" />
          </Button>
        </div>
      </div>

      <FilterPanel label={count > 0 ? t("filtersOn", { count }) : t("filters")}>
        <div className="grid grid-cols-2 items-end gap-3 xl:grid-cols-[1.4fr_1fr_1.2fr_1.2fr_auto]">
          <Choice id="browse-term" label={t("filterLabel")} className="max-md:col-span-2">
            <Select id="browse-term" name="term" defaultValue={selectedTermId ?? ALL_TERMS} className="rounded-xl">
              <option value={ALL_TERMS}>{t("filterAll")}</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.label}
                </option>
              ))}
            </Select>
          </Choice>
          <Choice id="browse-day" label={t("dayLabel")}>
            <Select id="browse-day" name="day" defaultValue={filters.day ?? ""} className={filters.day ? "rounded-xl border-primary/60 font-medium" : "rounded-xl"}>
              <option value="">{t("anyDay")}</option>
              {WEEKDAYS.map((day) => (
                <option key={day} value={day}>
                  {tDay(`${day}`)}
                </option>
              ))}
            </Select>
          </Choice>
          <Choice id="browse-time" label={t("timeLabel")}>
            <Select id="browse-time" name="time" defaultValue={filters.part ?? ""} className={filters.part ? "rounded-xl border-primary/60 font-medium" : "rounded-xl"}>
              <option value="">{t("anyTime")}</option>
              {DAY_PART_KEYS.map((part) => (
                <option key={part} value={part}>
                  {t(`parts.${part}`)}
                </option>
              ))}
            </Select>
          </Choice>
          <Choice id="browse-instructor" label={t("instructorLabel")} className="max-md:col-span-2">
            <Select id="browse-instructor" name="instructor" defaultValue={filters.instructor ?? ""} className={filters.instructor ? "rounded-xl border-primary/60 font-medium" : "rounded-xl"}>
              <option value="">{t("anyInstructor")}</option>
              {instructors.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Choice>
          <Button type="submit" className="max-xl:col-span-2">
            {t("filterApply")}
          </Button>
        </div>
      </FilterPanel>
    </form>
  );
}

function Choice({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 space-y-1.5 ${className ?? ""}`}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
