"use client";

import { AlertCircle, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { retryEmailAction } from "../actions";
import { useErrorText } from "./use-error-text";

/**
 * Retries an email (a suspension or a password-reset notice) whose automatic attempts are used up. Any administrator may use it. The server refuses a
 * retry that comes within a minute of the last attempt, and never sends the same attempt twice, so a double click is safe.
 */
export function EmailRetryButton({ deliveryId }: { deliveryId: string }) {
  const t = useTranslations("students.email");
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await retryEmailAction(deliveryId);
      if (!result.ok) setError(errorText(result.error.code));
      router.refresh();
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" onClick={retry} disabled={busy} data-testid={`retry-email-${deliveryId}`}>
        <Send aria-hidden="true" />
        {busy ? t("retrying") : t("retry")}
      </Button>
      {error ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
