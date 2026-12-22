"use client";

import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * The last resort for a page that fails unexpectedly and has no error page of its own. Like the others, it never shows or
 * logs the error itself: the server already logged it.
 */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("browse");
  const tc = useTranslations("common");

  return (
    <main id="main" className="mx-auto w-full max-w-3xl space-y-4 px-4 py-12" data-testid="page-error">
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
  );
}
