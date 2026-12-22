"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BBU_CODE_MINUTES, BBU_EMAIL_MAX } from "@/domain/bbu-email";
import { useErrorText } from "@/features/students/components/use-error-text";
import type { ActionResult } from "@/features/students/run";
import { useRouter } from "@/i18n/navigation";
import { confirmSchoolEmailCodeAction, requestSchoolEmailCodeAction } from "../actions";

/** Two steps: the school address, then the code that was sent to it. `pendingEmail` reopens the second step after a reload. */
export function SchoolEmailForm({ domains, pendingEmail }: { domains: readonly string[]; pendingEmail: string | null }) {
  const t = useTranslations("schoolEmail");
  const tv = useTranslations("validation");
  const errorText = useErrorText();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState(pendingEmail);
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);

  // The code step replaces the address step: once a code was sent, bring the keyboard along.
  useEffect(() => {
    if (notice) codeInput.current?.focus();
  }, [notice]);

  /** Runs one action and shows whatever went wrong. Returns whether it worked. */
  const run = async (action: () => Promise<ActionResult<{ email: string }>>): Promise<string | null> => {
    setBusy(true);
    setFieldError(undefined);
    setFormError(null);
    setNotice("");
    try {
      const result = await action();
      if (result.ok) return result.data.email;
      const invalid = Object.values(result.error.fieldErrors ?? {})[0];
      if (invalid) setFieldError(tv(invalid as never));
      else setFormError(errorText(result.error.code));
    } catch {
      setFormError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
    return null;
  };

  const send = async (address: string) => {
    const to = await run(() => requestSchoolEmailCodeAction(address));
    if (!to) return;
    setSentTo(to);
    setCode("");
    setNotice(t("sent"));
  };

  const confirm = async () => {
    if (await run(() => confirmSchoolEmailCodeAction(code))) router.refresh();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void (sentTo ? confirm() : send(email));
  };

  const startAgain = () => {
    setSentTo(null);
    setFieldError(undefined);
    setFormError(null);
    setNotice("");
  };

  const hint = t("emailHint", { domains: domains.map((domain) => `@${domain}`).join(", ") });

  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-label={t("title")} data-testid="school-email-form">
      {sentTo ? (
        <>
          <p className="text-pretty [overflow-wrap:anywhere]">{t("codeSentTo", { email: sentTo, minutes: BBU_CODE_MINUTES })}</p>
          <Field id="school-email-code" label={t("code")} error={fieldError}>
            <Input
              ref={codeInput}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              className="max-w-48 text-lg tracking-[0.3em]"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              {...fieldAria("school-email-code", { error: fieldError })}
            />
          </Field>
        </>
      ) : (
        <Field id="school-email-address" label={t("email")} error={fieldError} hint={hint}>
          <Input
            type="email"
            autoComplete="off"
            maxLength={BBU_EMAIL_MAX}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            {...fieldAria("school-email-address", { error: fieldError, hint })}
          />
        </Field>
      )}
      {formError ? (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {sentTo ? t("confirm") : t("send")}
        </Button>
        {sentTo ? (
          <>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void send(sentTo)}>
              {t("sendAgain")}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={startAgain}>
              {t("otherAddress")}
            </Button>
          </>
        ) : null}
      </div>
      <p role="status" className="text-sm font-medium text-success empty:hidden">
        {notice}
      </p>
    </form>
  );
}
