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
  /** Two fit side by side on a phone: a smaller icon in the corner, and less space. From 640px it is the ordinary card. */
  compact?: boolean;
}

/**
 * One figure on the admin dashboard. Render it inside a <dl>: the label is the term and the figure is its description,
 * so a screen reader announces "Courses, 12". Compact, with a light border and one icon size.
 */
export function AdminStatCard({ icon: Icon, label, value, detail, testId, index = 0, compact = false }: AdminStatCardProps) {
  return (
    <div className={cn("relative min-w-0 rounded-2xl border border-border bg-card shadow-[var(--shadow-admin)]", compact ? "p-3 sm:p-4 sm:ps-16" : "p-4 ps-16")} data-testid={testId}>
      {/* The icon sits inside the term: a <dl> group may hold only <dt> and <dd>. */}
      <dt className={cn("text-sm text-muted-foreground [overflow-wrap:anywhere]", compact && "max-sm:min-h-7 max-sm:pe-8 max-sm:text-xs")}>
        <span aria-hidden="true" className={cn("absolute grid place-items-center text-foreground", compact ? "end-2.5 top-2.5 size-7 rounded-lg sm:start-4 sm:end-auto sm:top-4 sm:size-9 sm:rounded-xl" : "start-4 top-4 size-9 rounded-xl", toneAt(index))}>
          <Icon className={compact ? "size-4 sm:size-5" : "size-5"} />
        </span>
        {label}
      </dt>
      <dd className="mt-0.5 text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">{value}</dd>
      {detail ? <dd className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</dd> : null}
    </div>
  );
}
