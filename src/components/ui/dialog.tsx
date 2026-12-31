"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  /** Called when the dialog should close (Escape, the close button, a click on the backdrop). */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** The label of the close button, for screen readers. */
  closeLabel: string;
  /** False while something is being saved: nothing can then close the dialog. */
  dismissible?: boolean;
  /** Wider content, such as a table. */
  wide?: boolean;
  /** Drawn as a sheet along the bottom edge of the screen, for a menu on a phone. */
  sheet?: boolean;
  children: ReactNode;
}

/**
 * A modal dialog built on the browser's own <dialog> element, so focus is moved into it, kept inside it, and returned to
 * the button that opened it, Escape closes it, and everything behind it is inert, with no extra dependency. The content is
 * only rendered while it is open, so a form inside always starts fresh.
 */
export function Dialog({ open, onClose, title, description, closeLabel, dismissible = true, wide = false, sheet = false, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      data-slot="dialog"
      data-sheet={sheet ? "true" : undefined}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onCancel={(event) => {
        // Escape. Not while saving.
        if (!dismissible) event.preventDefault();
      }}
      onClick={(event) => {
        // A click on the dimmed area around the box (the dialog element itself, not its content).
        if (dismissible && event.target === ref.current) onClose();
      }}
      className={cn(
        "max-h-[90dvh] overflow-y-auto rounded-3xl border bg-card p-0 text-card-foreground shadow-xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]",
        sheet ? "mx-0 mt-auto mb-0 w-full max-w-none rounded-b-none pb-[env(safe-area-inset-bottom)]" : "m-auto w-[calc(100%-2rem)]",
        sheet ? null : wide ? "max-w-3xl" : "max-w-lg",
      )}
    >
      {open ? (
        <div className={cn("space-y-4 p-6", sheet && "pt-3")}>
          {sheet ? <span aria-hidden="true" className="mx-auto block h-1.5 w-11 rounded-full bg-border-strong/80" /> : null}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <h2 id={titleId} className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="text-sm text-muted-foreground">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={!dismissible}
              aria-label={closeLabel}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
