import { ArrowUpRight, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "@/i18n/navigation";
import { toneAt } from "@/lib/tone";
import { cn } from "@/lib/utils";

interface OverviewStatProps {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Position in the row, so the tiles fade in one after another. */
  index: number;
  testId: string;
  /** Optional destination: makes the whole stat tile a quick link. */
  href?: string;
  /** A long value, such as a date and time, uses smaller type than a number. */
  compact?: boolean;
}

/**
 * One figure on the student overview. Render it inside a <dl>: the label is the term and the figure is its
 * description, so a screen reader announces "Active registrations, 2".
 */
export function OverviewStat({ icon: Icon, label, value, index, testId, href, compact = false }: OverviewStatProps) {
  return (
    <div
      className={cn(
        "group student-rise student-card relative min-w-0 rounded-2xl border border-border/60 bg-card p-5",
        href && "student-lift",
        // Two figures share a row on a phone, so the icon goes above the label there; a long value has a row of its own.
        compact ? "col-span-2 ps-20 sm:col-span-1" : "pt-19 sm:pt-5 sm:ps-20",
      )}
      style={{ "--i": index } as CSSProperties}
      data-testid={testId}
    >
      {/* The icon sits inside the term: a <dl> group may hold only <dt> and <dd>. */}
      <dt className="text-sm text-muted-foreground">
        <span aria-hidden="true" className={cn("absolute start-5 top-5 grid size-11 place-items-center rounded-xl text-foreground transition-transform duration-200 motion-safe:group-hover:scale-105", toneAt(index))}>
          <Icon className="size-5" />
        </span>
        {href ? (
          <Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
            {label}
          </Link>
        ) : (
          label
        )}
        {href ? (
          <ArrowUpRight
            aria-hidden="true"
            className="absolute end-4 top-4 size-4 text-muted-foreground/70 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
          />
        ) : null}
      </dt>
      <dd className={compact ? "mt-1 text-base font-semibold [overflow-wrap:anywhere]" : "mt-1 text-3xl font-semibold tabular-nums"}>{value}</dd>
    </div>
  );
}
