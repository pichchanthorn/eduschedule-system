import type { ReactNode } from "react";

/**
 * The title block at the top of an admin page: one <h1>, an optional lead sentence, an optional small line above the
 * title (the dashboard's welcome), optional extra content under the lead, and an optional action (usually the page's
 * primary button) on the right, which wraps below on a narrow screen.
 */
export function AdminPageHeader({
  title,
  description,
  eyebrow,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        {eyebrow ? <p className="text-sm font-medium text-primary [overflow-wrap:anywhere]">{eyebrow}</p> : null}
        <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>
        {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
        {children}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
