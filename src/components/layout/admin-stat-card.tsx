import type { LucideIcon } from "lucide-react";
import { toneAt } from "@/lib/tone";
import { cn } from "@/lib/utils";

interface AdminStatCardProps {
  icon: LucideIcon;
  label: string;
  /** The figure, already formatted. */
  value: string;
  /** A small line under the figure: the breakdown or what the figure covers. */
  detail?: string | undefined;
  testId: string;
  /** Position in the row: picks the icon tile's colour (decoration only). */
  index?: number;
}

/**
 * One figure on the admin dashboard. Render it inside a <dl>: the label is the term and the figure is its description,
 * so a screen reader announces "Courses, 12". Compact, with a light border and one icon size.
 */
export function AdminStatCard({ icon: Icon, label, value, detail, testId, index = 0 }: AdminStatCardProps) {
  return (
    <div className="relative min-w-0 rounded-2xl border border-border bg-card p-4 ps-16 shadow-[var(--shadow-admin)]" data-testid={testId}>
      {/* The icon sits inside the term: a <dl> group may hold only <dt> and <dd>. */}
      <dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        <span aria-hidden="true" className={cn("absolute start-4 top-4 grid size-9 place-items-center rounded-xl text-foreground", toneAt(index))}>
          <Icon className="size-5" />
        </span>
        {label}
      </dt>
      <dd className="mt-0.5 text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">{value}</dd>
      {detail ? <dd className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</dd> : null}
    </div>
  );
}
