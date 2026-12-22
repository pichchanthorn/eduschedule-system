"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

interface ErrorPanelProps {
  /** Asks Next to load the page again. */
  retry: () => void;
  testId: string;
}

/**
 * What a person sees when a page fails unexpectedly, drawn like the not-found page. The error itself is never shown or
 * logged here: in production Next sends only a generic message and a digest, and the server already logged the real failure.
 */
export function ErrorPanel({ retry, testId }: ErrorPanelProps) {
  const t = useTranslations("browse");
  const tc = useTranslations("common");

  return (
    <div role="alert" className="mx-auto w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card px-6 py-12 text-center shadow-sm" data-testid={testId}>
      <span aria-hidden="true" className="mx-auto grid size-14 place-items-center rounded-2xl bg-red-50 text-destructive">
        <CircleAlert className="size-7" />
      </span>
      <h1 className="text-2xl leading-normal font-semibold text-balance">{t("errorTitle")}</h1>
      <p className="text-pretty text-muted-foreground">{t("errorDescription")}</p>
      <Button type="button" onClick={() => retry()}>
        {tc("retry")}
      </Button>
    </div>
  );
}

/** The panel as a whole page, for the areas whose frame is drawn on the server and so cannot be used by an error page. */
export function ErrorPage(props: ErrorPanelProps) {
  return (
    <div className="student-theme student-bg min-h-dvh">
      <main id="main" className="px-4 py-12 sm:py-20">
        <ErrorPanel {...props} />
      </main>
    </div>
  );
}
