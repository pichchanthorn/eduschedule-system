"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { FormSection } from "@/components/admin/form-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { canTransition } from "@/domain/catalog";
import { useRouter } from "@/i18n/navigation";
import { cancelSectionAction, publishSectionAction } from "../actions";
import type { SectionDto } from "../sections";

type Pending = "publish" | "cancel";

/**
 * Publish and cancel buttons for one section. Both are final, so each needs a second, explicit click:
 * the first click only opens a confirmation, and the safe choice ("Keep as is") has the focus.
 * Which buttons appear comes from the same transition table the server enforces; the server still
 * checks every request on its own. The block has its own heading and quieter buttons, so neither is mistaken for "Save changes".
 */
export function SectionStatusActions({ section }: { section: SectionDto }) {
  const t = useTranslations("catalog");
  const ts = useTranslations("sections");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  const canPublish = canTransition(section.status, "PUBLISHED");
  const canCancel = canTransition(section.status, "CANCELLED");

  // Move focus to the safe choice when the confirmation opens, so Enter cannot confirm by accident.
  useEffect(() => {
    if (pending) keepRef.current?.focus();
  }, [pending]);

  if (!canPublish && !canCancel) return null;

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    const response = pending === "publish" ? await publishSectionAction(section.id) : await cancelSectionAction(section.id);
    setBusy(false);
    setPending(null);
    if (!response.ok) setError(te(response.error.code));
    // Success, or the section was changed by someone else meanwhile: either way, show how it is now.
    router.refresh();
  }

  return (
    <FormSection icon={Send} tone="bg-tone-5" title={t("fields.status")} description={section.status === "DRAFT" ? ts("form.draftNote") : ts("form.publishedNote")} grid={false} testId="section-status-actions">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {pending ? (
        <div
          role="group"
          aria-labelledby="section-confirm-message"
          className="space-y-3 rounded-lg border border-warning/40 bg-amber-50 p-4"
          data-testid="section-confirm"
        >
          <p id="section-confirm-message" className="text-sm">
            {pending === "publish" ? ts("publishConfirm") : ts("cancelConfirm")}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant={pending === "cancel" ? "destructive" : "default"}
              disabled={busy}
              onClick={confirm}
              data-testid="section-confirm-yes"
            >
              {busy ? ts("working") : pending === "publish" ? ts("publishConfirmButton") : ts("cancelConfirmButton")}
            </Button>
            <Button ref={keepRef} type="button" variant="outline" disabled={busy} onClick={() => setPending(null)}>
              {ts("keep")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          {canPublish ? (
            <Button type="button" variant="outline" onClick={() => setPending("publish")}>
              <Send aria-hidden="true" />
              {t("actions.publish")}
            </Button>
          ) : null}
          {canCancel ? (
            <Button type="button" variant="ghost" className="text-destructive hover:bg-red-50" onClick={() => setPending("cancel")}>
              {t("actions.cancelSection")}
            </Button>
          ) : null}
        </div>
      )}
    </FormSection>
  );
}
