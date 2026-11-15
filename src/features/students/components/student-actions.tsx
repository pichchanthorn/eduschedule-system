"use client";

import { AlertCircle, KeyRound, RotateCcw, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { reactivateStudentAction, resetPasswordAction, suspendStudentAction } from "../actions";
import { NOTE_MAX, REACTIVATE_REASONS, SUSPEND_REASONS } from "../schemas";
import { TemporaryPassword } from "./temporary-password";
import { useErrorText } from "./use-error-text";

interface StudentRef {
  id: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED";
}

type Which = "reset" | "suspend" | "reactivate" | null;

/**
 * The account actions of one student: Reset password, and Suspend or Reactivate depending on the status. Each opens a
 * confirmation dialog; nothing happens until it is confirmed. Used in the directory and in the profile header.
 *
 * `compact` (the directory rows) shows each action as an icon button, so four actions fit in a table row: the name is in the
 * tooltip and in the text read out by screen readers.
 */
export function StudentActions({ student, compact = false }: { student: StudentRef; compact?: boolean }) {
  const t = useTranslations("students");
  const [open, setOpen] = useState<Which>(null);
  const size = compact ? "sm" : "default";
  const close = () => setOpen(null);
  // In a compact row the words are for screen readers and the tooltip only.
  const iconOnly = compact ? "w-9 px-0" : undefined;
  const label = (text: string) => (compact ? <span className="sr-only">{text}</span> : text);

  return (
    <>
      <Button type="button" variant="outline" size={size} className={iconOnly} title={t("actions.resetPassword")} onClick={() => setOpen("reset")} data-testid={`reset-${student.id}`}>
        <KeyRound aria-hidden="true" />
        {label(t("actions.resetPassword"))}
        <span className="sr-only"> {student.name}</span>
      </Button>
      {student.status === "ACTIVE" ? (
        <Button type="button" variant="outline" size={size} className={iconOnly} title={t("actions.suspend")} onClick={() => setOpen("suspend")} data-testid={`suspend-${student.id}`}>
          <ShieldOff aria-hidden="true" />
          {label(t("actions.suspend"))}
          <span className="sr-only"> {student.name}</span>
        </Button>
      ) : (
        <Button type="button" variant="outline" size={size} className={iconOnly} title={t("actions.reactivate")} onClick={() => setOpen("reactivate")} data-testid={`reactivate-${student.id}`}>
          <RotateCcw aria-hidden="true" />
          {label(t("actions.reactivate"))}
          <span className="sr-only"> {student.name}</span>
        </Button>
      )}

      <ResetPasswordDialog student={student} open={open === "reset"} onClose={close} />
      <ReasonDialog kind="suspend" student={student} open={open === "suspend"} onClose={close} />
      <ReasonDialog kind="reactivate" student={student} open={open === "reactivate"} onClose={close} />
    </>
  );
}

function ResetPasswordDialog({ student, open, onClose }: { student: StudentRef; open: boolean; onClose: () => void }) {
  const t = useTranslations("students.resetDialog");
  const tc = useTranslations("students.dialog");
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  const finish = () => {
    // The password is dropped here: it is shown once and never kept.
    setPassword(null);
    setError(null);
    onClose();
    router.refresh();
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await resetPasswordAction(student.id);
      if (result.ok) setPassword(result.data.temporaryPassword);
      else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={password ? finish : onClose} dismissible={!busy} closeLabel={tc("close")} title={password ? t("doneTitle") : t("title", { name: student.name })} description={password ? t("doneDescription") : t("description")}>
      {password ? (
        <>
          <TemporaryPassword password={password} />
          <div className="flex justify-end">
            <Button type="button" onClick={finish} data-testid="reset-done">
              {tc("done")}
            </Button>
          </div>
        </>
      ) : (
        <>
          {error ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button type="button" onClick={confirm} disabled={busy} data-testid="reset-confirm">
              {busy ? t("working") : t("confirm")}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}

function ReasonDialog({ kind, student, open, onClose }: { kind: "suspend" | "reactivate"; student: StudentRef; open: boolean; onClose: () => void }) {
  const t = useTranslations(`students.${kind}Dialog`);
  const tr = useTranslations(`students.reasons.${kind}`);
  const tc = useTranslations("students.dialog");
  const tv = useTranslations("validation");
  const errorText = useErrorText();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | undefined>();

  const reasons = kind === "suspend" ? SUSPEND_REASONS : REACTIVATE_REASONS;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setReasonError(undefined);
    if (!reason) {
      setReasonError(tv("required"));
      return;
    }
    setBusy(true);
    try {
      const input = { reason, note };
      const result = kind === "suspend" ? await suspendStudentAction(student.id, input) : await reactivateStudentAction(student.id, input);
      if (result.ok) {
        onClose();
        router.refresh();
        return;
      }
      if (result.error.code === "VALIDATION" && result.error.fieldErrors?.reason) setReasonError(tv(result.error.fieldErrors.reason as never));
      else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  const id = `${kind}-${student.id}`;
  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title", { name: student.name })} description={t("description")}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Field id={`${id}-reason`} label={tc("reason")} error={reasonError}>
          <Select {...fieldAria(`${id}-reason`, { error: reasonError })} value={reason} onChange={(e) => setReason(e.target.value)} data-testid={`${kind}-reason`}>
            <option value="">{tc("chooseReason")}</option>
            {reasons.map((key) => (
              <option key={key} value={key}>
                {tr(key)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-note`} label={tc("note")} hint={tc("noteHint", { max: NOTE_MAX })}>
          <Textarea id={`${id}-note`} value={note} maxLength={NOTE_MAX} rows={3} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" variant={kind === "suspend" ? "destructive" : "default"} disabled={busy} data-testid={`${kind}-confirm`}>
            {busy ? t("working") : t("confirm")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
