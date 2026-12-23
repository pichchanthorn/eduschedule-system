import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconTile } from "@/components/admin/icon-tile";

/**
 * The title block at the top of an admin page: one <h1>, an optional icon tile before it, an optional count beside it, an optional lead
 * sentence, an optional small line above the title (the dashboard's welcome), optional extra content under the lead, and an optional
 * action (usually the page's primary button) on the right, which wraps below on a narrow screen.
 */
export function AdminPageHeader({
  title,
  description,
  eyebrow,
  icon,
  tone,
  count,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  icon?: LucideIcon;
  /** The icon tile's colour, one of src/lib/tone.ts. */
  tone?: string;
  /** How many entries the list has, already formatted. */
  count?: string | undefined;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex items-start gap-4">
      {icon ? <IconTile icon={icon} size="lg" className="mt-0.5 max-sm:hidden" {...(tone ? { tone } : {})} /> : null}
      <div className="min-w-0 flex-1 space-y-1.5">
        {eyebrow ? <p className="text-sm font-medium text-primary [overflow-wrap:anywhere]">{eyebrow}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>
            {count ? <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-sm font-medium text-muted-foreground tabular-nums shadow-[var(--shadow-soft)]">{count}</span> : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
        {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
        {children}
      </div>
    </header>
  );
}
