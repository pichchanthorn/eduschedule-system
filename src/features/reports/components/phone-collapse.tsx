"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PhoneCollapseProps {
  title: string;
  /** The title's element: a section's heading, or plain text inside a figure's caption. */
  as?: "h2" | "span";
  /** Goes on the title, for aria-labelledby. */
  titleId?: string;
  description?: string | undefined;
  /** Open on a phone when the page arrives. */
  defaultOpen?: boolean;
  /** Links to this address on the page (such as "sections" for "#sections") open it, so nobody is sent to a closed section. */
  anchor?: string;
  /** Inside a chart's card the title is a plain row; elsewhere it is a card of its own. */
  inCard?: boolean;
  testId: string;
  children: ReactNode;
}

/**
 * A titled part of a long page. Under 768px the title is a button that shows and hides the content, so a phone starts with a short
 * list of titles; from 768px it is an ordinary title and the content always shows, whatever was closed. It is all in the page from
 * the start, and without scripts it shows at every width.
 */
export function PhoneCollapse({ title, as: Title = "h2", titleId, description, defaultOpen = false, anchor, inCard = false, testId, children }: PhoneCollapseProps) {
  const contentId = useId();
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (!anchor) return;
    const onClick = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.(`a[href$="#${anchor}"]`)) setOpen(true);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [anchor]);

  const text = inCard ? "font-semibold" : "text-lg font-semibold";
  return (
    <div className={cn("flex flex-col", inCard ? "gap-3" : "gap-2 md:gap-3")}>
      <div className="space-y-0.5">
        <Title id={titleId} className={cn("block", text)}>
          {/* One of the two shows, so the title is read once. */}
          <span className="max-md:hidden">{title}</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={contentId}
            onClick={() => setOpen(!open)}
            data-testid={`${testId}-toggle`}
            className={cn(
              "flex w-full items-center justify-between gap-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden",
              inCard ? "min-h-11 rounded-lg" : "min-h-14 rounded-2xl border border-border bg-card px-4 py-2 text-base",
            )}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
            <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
          </button>
        </Title>
        {description ? <span className={cn("block text-sm text-muted-foreground", !open && "max-md:hidden max-md:noscript:block", !inCard && "max-md:px-1 max-md:pt-1.5")}>{description}</span> : null}
      </div>
      <div id={contentId} className={cn("min-w-0 space-y-3", !open && "max-md:hidden max-md:noscript:block")}>
        {children}
      </div>
    </div>
  );
}
