import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";

interface OverviewStatProps {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Position in the row, so the tiles fade in one after another. */
  index: number;
  testId: string;
  /** A long value, such as a date and time, uses smaller type than a number. */
  compact?: boolean;
}

/**
 * One figure on the student overview. Render it inside a <dl>: the label is the term and the figure is its
 * description, so a screen reader announces "Active registrations, 2".
 */
export function OverviewStat({ icon: Icon, label, value, index, testId, compact = false }: OverviewStatProps) {
  return (
    <div
      className="student-rise student-card student-lift flex min-w-0 items-start gap-4 rounded-2xl border border-border/60 bg-card p-5"
      style={{ "--i": index } as CSSProperties}
      data-testid={testId}
    >
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className={compact ? "mt-1 text-base font-semibold [overflow-wrap:anywhere]" : "mt-1 text-3xl font-semibold"}>{value}</dd>
      </div>
    </div>
  );
}
