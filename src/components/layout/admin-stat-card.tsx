import type { LucideIcon } from "lucide-react";

interface AdminStatCardProps {
  icon: LucideIcon;
  label: string;
  /** The figure, already formatted. */
  value: string;
  /** A small line under the figure: the breakdown or what the figure covers. */
  detail?: string | undefined;
  testId: string;
}

/**
 * One figure on the admin dashboard. Render it inside a <dl>: the label is the term and the figure is its description,
 * so a screen reader announces "Courses, 12". Compact, with a light border and one icon size.
 */
export function AdminStatCard({ icon: Icon, label, value, detail, testId }: AdminStatCardProps) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-admin)]" data-testid={testId}>
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
        <dd className="mt-0.5 text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">{value}</dd>
        {detail ? <dd className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</dd> : null}
      </div>
    </div>
  );
}
