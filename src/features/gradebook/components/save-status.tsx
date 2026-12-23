"use client";

import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { GradebookErrorCode } from "../errors";

export type SaveOutcome = { ok: true } | { ok: false; code: GradebookErrorCode } | null;

/** What happened to the last save. The status is always in the page, so a screen reader is listening when the text appears. */
export function SaveStatus({ outcome }: { outcome: SaveOutcome }) {
  const t = useTranslations("gradebook");
  const te = useTranslations("errors");
  // The codes of these pages have their messages here; the general ones are the application's own.
  const text = (code: GradebookErrorCode) => (t.has(`errors.${code}` as never) ? t(`errors.${code}` as never) : te(code as never));
  return (
    <>
      <div role="status" className="empty:hidden" data-testid="gradebook-saved">
        {outcome?.ok ? (
          <p className="flex items-center gap-2 text-sm font-medium text-success">
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            {t("saved")}
          </p>
        ) : null}
      </div>
      {outcome && !outcome.ok ? (
        <Alert variant="destructive" data-testid="gradebook-error" data-code={outcome.code}>
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{text(outcome.code)}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

/** The browser asks before it closes or reloads a page with work that is not saved. */
export function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
