"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useErrorText } from "@/features/students/components/use-error-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { registerForSectionAction } from "../actions";
import type { RegistrationErrorCode, ScheduleConflictInfo } from "../errors";

type Outcome = { kind: "registered" } | { kind: "refused"; code: RegistrationErrorCode; conflict?: ScheduleConflictInfo | undefined };

interface RegisterButtonProps {
  sectionId: string;
  /**
   * Whether the page found the section open for this student when it was drawn. It only decides whether the
   * button is shown; the server action re-checks everything (who the student is, the window, the seats and
   * both duplicate rules) when the button is pressed, so a stale page can never register anyone wrongly.
   */
  canRegister: boolean;
}

/**
 * One-click registration for the signed-in student.
 *
 * The client sends only `{ sectionId }`. Who is registering, and every rule, is decided by the server
 * action from the session, so nothing here can name a student, a role, a registrar or a source.
 *
 * Keep this component mounted when the section is not open: after a successful registration the page is
 * refreshed and no longer offers the button, and the confirmation below must survive that refresh.
 */
export function RegisterButton({ sectionId, canRegister }: RegisterButtonProps) {
  const t = useTranslations("sectionDetail");
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // A ref, not just state: two clicks in the same tick both see the same `busy`, but never the same ref value.
  const inFlight = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);

  // A disabled button loses the keyboard focus, and after the refresh the button may be gone altogether:
  // move the focus to the result, so a keyboard or screen-reader user is not sent back to the top.
  useEffect(() => {
    if (outcome) messageRef.current?.focus();
  }, [outcome]);

  async function register() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await registerForSectionAction({ sectionId });
      setOutcome(response.ok ? { kind: "registered" } : { kind: "refused", code: response.error.code, conflict: response.error.conflict });
    } catch {
      // The request itself failed (offline, server restarting): nothing is known about the registration.
      setOutcome({ kind: "refused", code: "UNKNOWN" });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    // Success, or the section changed under the student (full, closed, already registered): either way, show
    // how things are now. Refreshing keeps this component's state, so the message below stays.
    router.refresh();
  }

  const registered = outcome?.kind === "registered";
  // VALIDATION cannot come from a page that sends a real section id; if it ever did, "check the highlighted
  // fields" would point at nothing, so it reads as a general failure.
  const errorCode = outcome?.kind === "refused" ? (outcome.code === "VALIDATION" ? "UNKNOWN" : outcome.code) : null;

  return (
    <div ref={messageRef} tabIndex={-1} aria-busy={busy} className="space-y-3 outline-none" data-testid="register-area">
      {/* Always in the page, so a screen reader is already listening when the text appears. */}
      <div role="status" data-testid="register-status">
        {registered ? (
          <p className="flex items-start gap-2 text-sm font-medium text-success">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">{t("register.success")}</span>
          </p>
        ) : null}
      </div>

      {errorCode ? (
        <Alert variant="destructive" data-testid="register-error" data-code={errorCode}>
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{errorText(errorCode, outcome?.kind === "refused" ? outcome.conflict : undefined)}</AlertDescription>
        </Alert>
      ) : null}

      {canRegister && !registered ? (
        <Button type="button" onClick={register} disabled={busy} className="w-full sm:w-auto" data-testid="register-button">
          {busy ? t("register.busy") : t("register.button")}
        </Button>
      ) : null}
    </div>
  );
}
