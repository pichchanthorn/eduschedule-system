"use client";

import { Search, SearchX, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { matchesSearch } from "@/lib/search-text";
import { cn } from "@/lib/utils";

export interface FilterEntry {
  id: string;
  /** Everything the search looks at: names in both languages, codes, emails. */
  text: string;
  /** Which chip the entry belongs to. */
  group: string;
}

const VisibleIds = createContext<ReadonlySet<string> | null>(null);

/**
 * The search box and filter chips above an admin list that is loaded whole (courses, terms, classrooms, instructors). The list itself
 * is drawn on the server and passed as children; each entry sits in a <FilterItem>, which leaves the page while it does not match.
 * Without scripts everything is listed. Lists that come in pages (students, activity) filter on the server instead: see FilterBar.
 */
export function ListFilter({ entries, chips, placeholder, children }: { entries: FilterEntry[]; chips: { value: string; label: string }[]; placeholder: string; children: ReactNode }) {
  const t = useTranslations("adminList");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");

  const found = useMemo(() => entries.filter((entry) => matchesSearch(entry.text, query)), [entries, query]);
  const visible = useMemo(() => new Set(found.filter((entry) => !group || entry.group === group).map((entry) => entry.id)), [found, group]);
  const clear = () => {
    setQuery("");
    setGroup("");
  };

  return (
    <VisibleIds.Provider value={visible}>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center" data-testid="list-filter">
          <div role="search" className="relative min-w-0 md:max-w-sm md:flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute start-4 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={placeholder}
              aria-label={placeholder}
              maxLength={100}
              className="glass h-11 w-full border ps-11 pe-11 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label={t("clearSearch")} className="absolute end-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
          <div role="group" aria-label={t("filter")} className="flex flex-wrap gap-2">
            {[{ value: "", label: t("all") }, ...chips].map((chip) => {
              const count = chip.value ? found.filter((entry) => entry.group === chip.value).length : found.length;
              const chosen = chip.value === group;
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => setGroup(chip.value)}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                    chosen ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-white/90 bg-white/70 text-muted-foreground shadow-[var(--shadow-soft)] hover:bg-white hover:text-foreground",
                  )}
                >
                  {chip.label}
                  <span className={cn("min-w-5 rounded-full px-1.5 text-center text-xs leading-5 tabular-nums", chosen ? "bg-white/20" : "bg-foreground/[0.06]")}>{count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p role="status" className="sr-only">
          {t("showing", { count: visible.size, total: entries.length })}
        </p>
        {visible.size === 0 ? (
          <EmptyState
            icon={SearchX}
            testId="list-no-match"
            action={
              <Button type="button" variant="outline" onClick={clear}>
                {t("clear")}
              </Button>
            }
          >
            {t("noMatch")}
          </EmptyState>
        ) : null}
        <div hidden={visible.size === 0}>{children}</div>
      </div>
    </VisibleIds.Provider>
  );
}

/** Shows what is inside only while the entry with this id matches the search and the chosen chip. */
export function FilterItem({ id, children }: { id: string; children: ReactNode }) {
  const visible = useContext(VisibleIds);
  return visible && !visible.has(id) ? null : children;
}
