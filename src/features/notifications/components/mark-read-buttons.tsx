"use client";

import { CheckCheck, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useErrorText } from "@/features/students/components/use-error-text";
import { useRouter } from "@/i18n/navigation";
import { markAllNotificationsReadAction, markNotificationReadAction } from "../actions";

/** Marks one notification as read. Opening a notification never does this: it is always a deliberate click. */
export function MarkReadButton({ id }: { id: string }) {
  const t = useTranslations("notifications");
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mark = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await markNotificationReadAction(id);
      if (result.ok) router.refresh();
      else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" size="sm" variant="outline" onClick={mark} disabled={busy} data-testid={`mark-read-${id}`}>
        <Check aria-hidden="true" />
        {t("markRead")}
      </Button>
      {error ? (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Marks every unread notification as read. */
export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const t = useTranslations("notifications");
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const markAll = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await markAllNotificationsReadAction();
      if (result.ok) router.refresh();
      else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" variant="outline" onClick={markAll} disabled={disabled || busy} data-testid="mark-all-read">
        <CheckCheck aria-hidden="true" />
        {t("markAllRead")}
      </Button>
      {error ? (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}
