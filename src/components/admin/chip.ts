import { cn } from "@/lib/utils";

/** The look of a filter chip, for the button of ListFilter and the link of FilterBar. */
export function chipClass(chosen: boolean): string {
  return cn(
    "inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
    chosen ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-white/70 text-muted-foreground shadow-[var(--shadow-soft)] hover:bg-white hover:text-foreground",
  );
}
