"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { cancelMyRegistrationAction } from "../actions";
import type { RegistrationErrorCode } from "../errors";

type Outcome = { kind: "cancelled" } | { kind: "refused"; code: RegistrationErrorCode };

interface CancelRegistrationButtonProps {
  registrationId: string;
  /** What the confirmation names, for example "CS101 A". Built on the server, in the student's language. */
  label: string;
  /**
   * Whether the page found the registration cancellable when it was drawn. It only decides whether the
   * button is shown; the server action re-checks everything (that the registration is the student's own,
   * that it is still active and that the window has not closed) when the student confirms.
   */
  canCancel: boolean;
}

/**
 * Cancels one of the signed-in student's own registrations. Cancelling gives up a seat, so it takes two
 * clicks: the first only opens a confirmation, and the safe choice ("Keep registration") has the focus, so
 * pressing Enter by accident cannot cancel.
 *
 * The client sends only the registration id. Whose registration it is, and every rule, is decided by the
 * server action from the session.
 *
 * Keep this component mounted when the registration cannot be cancelled: after a cancellation the page is
 * refreshed and the card moves to the cancelled ones, and the confirmation below must survive that refresh.
 */
export function CancelRegistrationButton({ registrationId, label, canCancel }: CancelRegistrationButtonProps) {
  const t = useTranslations("myRegistrations");
  const te = useTranslations("errors");
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // A ref, not just state: two clicks in the same tick both see the same `busy`, but never the same ref value.
  const inFlight = useRef(false);
  const refocusOpen = useRef(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // Move the focus to the safe choice when the confirmation opens, so Enter cannot confirm by accident.
  // When it closes because the student chose to keep the registration, the focus goes back to the opening button.
  useEffect(() => {
    if (confirming) {
      keepRef.current?.focus();
    } else if (refocusOpen.current) {
      refocusOpen.current = false;
      openRef.current?.focus();
    }
  }, [confirming]);

  // A disabled button loses the keyboard focus, and after the refresh the buttons may be gone altogether:
  // move the focus to the result, so a keyboard or screen-reader user is not sent back to the top.
  useEffect(() => {
    if (outcome) messageRef.current?.focus();
  }, [outcome]);

  function keep() {
    // The confirmation disappears with the focus on it: once the button that opened it is back, give it the focus.
    refocusOpen.current = true;
    setConfirming(false);
  }

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await cancelMyRegistrationAction(registrationId);
      setOutcome(response.ok ? { kind: "cancelled" } : { kind: "refused", code: response.error.code });
    } catch {
      // The request itself failed (offline, server restarting): nothing is known about the registration.
      setOutcome({ kind: "refused", code: "UNKNOWN" });
    } finally {
      inFlight.current = false;
      setBusy(false);
      setConfirming(false);
    }
    // Success, or the registration changed meanwhile (already cancelled, window closed): either way, show
    // how it is now. Refreshing keeps this component's state, so the message below stays.
    router.refresh();
  }

  const cancelled = outcome?.kind === "cancelled";
  // VALIDATION cannot come from a page that sends a real registration id; if it ever did, "check the
  // highlighted fields" would point at nothing, so it reads as a general failure.
  const errorCode = outcome?.kind === "refused" ? (outcome.code === "VALIDATION" ? "UNKNOWN" : outcome.code) : null;
  const showOpen = canCancel && !cancelled && !confirming;

  return (
    <div ref={messageRef} tabIndex={-1} aria-busy={busy} className="space-y-3 outline-none" data-testid="cancel-area">
      {/* Always in the page, so a screen reader is already listening when the text appears; while empty it takes no room. */}
      <div role="status" className="empty:absolute" data-testid="cancel-status">
        {cancelled ? (
          <p className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">{t("cancel.success")}</span>
          </p>
        ) : null}
      </div>

      {errorCode ? (
        <Alert variant="destructive" data-testid="cancel-error" data-code={errorCode}>
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{te(errorCode)}</AlertDescription>
        </Alert>
      ) : null}

      {confirming && canCancel && !cancelled ? (
        <div
          role="group"
          aria-labelledby={`cancel-confirm-${registrationId}`}
          className="space-y-3 rounded-lg border border-warning/40 bg-amber-50 p-4"
          data-testid="cancel-confirm"
        >
          <p id={`cancel-confirm-${registrationId}`} className="text-sm">
            {t("cancel.confirm", { label })}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="destructive" disabled={busy} onClick={confirm} data-testid="cancel-confirm-yes">
              {busy ? t("cancel.busy") : t("cancel.confirmYes")}
            </Button>
            <Button ref={keepRef} type="button" variant="outline" disabled={busy} onClick={keep} data-testid="cancel-keep">
              {t("cancel.keep")}
            </Button>
          </div>
        </div>
      ) : null}

      {showOpen ? (
        <Button ref={openRef} type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setConfirming(true)} data-testid="cancel-open">
          {t("cancel.button")}
        </Button>
      ) : null}
    </div>
  );
}
