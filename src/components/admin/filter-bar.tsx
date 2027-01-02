import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { FilterPanel } from "@/components/filter-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { chipClass } from "./chip";

interface FilterBarProps {
  /** Where the form goes: the list's own address, with the language. */
  action: string;
  search: { id: string; label: string; placeholder: string; value: string };
  applyLabel: string;
  /** Given while something is filtered: the way back to the whole list. */
  clear?: { href: string; label: string; testId?: string } | null;
  /** The choices, as <FilterField>s. */
  children?: ReactNode;
  /** How many of those choices are in use. */
  active?: number;
  /** For a list with one short choice, such as a status: links instead of a field, in the look of ListFilter's chips. */
  chips?: { label: string; options: { value: string; label: string; href: string; current: boolean }[] };
  /** Values that stay as they are when a new search is made. */
  keep?: Record<string, string | null | undefined>;
  /** The columns of the choices from 768px. */
  className?: string;
  testId?: string;
}

/**
 * The search and filters above an admin list that comes in pages (students, announcements, the activity log). It is a plain GET form: the
 * search and the filters live in the address, so a page can be shared, the back button works, and it works without scripts. On a phone
 * the choices are behind one button, so the list starts on the first screen. Lists that are loaded whole use ListFilter instead.
 */
export function FilterBar({ action, search, applyLabel, clear, active = 0, chips, keep = {}, children, className, testId }: FilterBarProps) {
  const t = useTranslations("adminList");
  return (
    <form method="get" action={action} role="search" aria-label={search.label} className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:p-5 md:gap-4" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="relative min-w-0 flex-1 basis-40">
          <Search aria-hidden="true" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground max-sm:hidden" />
          <label htmlFor={search.id} className="sr-only">
            {search.label}
          </label>
          <Input id={search.id} type="search" name="q" defaultValue={search.value} placeholder={search.placeholder} maxLength={100} enterKeyHint="search" className="rounded-full max-sm:px-4 max-sm:placeholder:text-sm sm:ps-11" />
        </div>
        <Button type="submit" className="max-sm:size-11 max-sm:px-0">
          <Search aria-hidden="true" className="sm:hidden" />
          <span className="max-sm:sr-only">{applyLabel}</span>
        </Button>
        {clear ? (
          <Button asChild variant="outline">
            <Link href={clear.href} data-testid={clear.testId}>
              {clear.label}
            </Link>
          </Button>
        ) : null}
      </div>
      {Object.entries(keep).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      {chips ? (
        <div role="group" aria-label={chips.label} className="flex flex-wrap gap-2">
          {chips.options.map((option) => (
            <Link key={option.value} href={option.href} aria-current={option.current ? "true" : undefined} className={chipClass(option.current)}>
              {option.label}
            </Link>
          ))}
        </div>
      ) : null}
      {children ? (
        <FilterPanel label={active > 0 ? t("filtersOn", { count: active }) : t("filters")}>
          <div className={cn("grid grid-cols-2 items-end gap-3", className)}>{children}</div>
        </FilterPanel>
      ) : null}
    </form>
  );
}

/** One choice of a FilterBar, with its name above it. */
export function FilterField({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
