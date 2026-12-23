import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One panel of the dashboard: a heading with a small icon, an optional line under it, an optional link on the right, and its content. */
export function Panel({ id, title, icon: Icon, hint, action, className, children, testId }: { id: string; title: string; icon: LucideIcon; hint?: ReactNode; action?: ReactNode; className?: string; children: ReactNode; testId: string }) {
  return (
    <section aria-labelledby={id} className={cn("student-rise flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5", className)} data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="flex items-start gap-2 font-semibold [overflow-wrap:anywhere]">
            <Icon aria-hidden="true" className="mt-[0.2em] size-4.5 shrink-0 text-chart-1" />
            {title}
          </h2>
          {hint ? <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
