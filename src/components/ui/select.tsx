import * as React from "react";
import { cn } from "@/lib/utils";

// A native <select>: fully keyboard and screen-reader accessible, and it needs no extra dependency.
// Same sizing and states as <Input>, so the two line up in forms. A long choice ends in "…" on one line instead of leaving the box.
function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(
        "block h-11 w-full min-w-0 truncate rounded-md border border-input bg-card px-3 py-2 text-base outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-destructive/30 md:text-sm",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export { Select };
