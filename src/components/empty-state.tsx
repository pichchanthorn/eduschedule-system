import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  /** What is missing, in one sentence. */
  children: ReactNode;
  /** The way forward, usually one button. */
  action?: ReactNode;
  testId?: string;
  className?: string;
}

/** What a list or page shows when it has nothing in it: an icon, one sentence, and the next step if there is one. */
export function EmptyState({ icon: Icon, children, action, testId, className }: EmptyStateProps) {
  return (
    <div
      className={cn("student-card student-rise flex flex-col items-center gap-4 rounded-2xl border border-border/60 bg-card px-6 py-12 text-center", className)}
      data-testid={testId}
    >
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-2xl bg-tone-1 text-foreground">
        <Icon className="size-6" />
      </span>
      <p className="max-w-md text-balance text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}
