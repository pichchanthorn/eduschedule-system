"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The choices of a filter form. Under 768px one button shows and hides them, so a phone starts with the results; from 768px they always
 * show. They stay in the form when hidden, so searching keeps the choices already made, and without scripts they show at every width.
 */
export function FilterPanel({ label, defaultOpen = false, children }: { label: string; defaultOpen?: boolean; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        data-testid="filter-toggle"
        className={cn(
          "flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden noscript:hidden",
          open ? "border-border-strong bg-white text-foreground shadow-xs" : "border-transparent bg-secondary/80 text-foreground hover:bg-secondary",
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 text-start">{label}</span>
        <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
      </button>
      <div id={id} className={cn(!open && "max-md:hidden max-md:noscript:block", open && "max-md:pt-1")}>
        {children}
      </div>
    </>
  );
}
