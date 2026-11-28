"use client";

import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/**
 * What an administrator sees when the roster fails unexpectedly. The error itself is never shown: in production Next sends only a generic
 * message and a digest, and the server already logged the real failure. "Try again" asks Next to load the page again. It renders inside the
 * admin frame, so the menu is still there.
 */
export default function RosterError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("roster");
  const tc = useTranslations("common");

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4" data-testid="roster-error">
      <Alert variant="destructive">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>{t("errorTitle")}</AlertTitle>
        <AlertDescription>
          <p>{t("errorDescription")}</p>
        </AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => retry()}>
          {tc("retry")}
        </Button>
        <Button asChild variant="ghost">
          <Link href="/admin/sections">{t("backToSections")}</Link>
        </Button>
      </div>
    </div>
  );
}
