"use client";

import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * What a student sees when their registrations page fails unexpectedly. The error itself is never shown or
 * logged here: in production Next sends only a generic message and a digest, and the server already logged
 * the real failure. "Try again" asks Next to load the page again. It is a client component, so it cannot use
 * the server-rendered student frame; it carries the same scoped theme and background instead.
 */
export default function RegistrationsError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("browse");
  const tc = useTranslations("common");

  return (
    <div className="student-theme student-bg min-h-dvh">
      <main id="main" className="mx-auto w-full max-w-3xl space-y-4 px-4 py-12" data-testid="registrations-error">
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>{t("errorTitle")}</AlertTitle>
          <AlertDescription>
            <p>{t("errorDescription")}</p>
          </AlertDescription>
        </Alert>
        <Button type="button" variant="outline" onClick={() => retry()}>
          {tc("retry")}
        </Button>
      </main>
    </div>
  );
}
