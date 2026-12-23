"use client";

import { AlertCircle, KeyRound, RotateCcw, ShieldOff, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormSection } from "@/components/admin/form-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TemporaryPassword } from "@/features/students/components/temporary-password";
import { useRouter } from "@/i18n/navigation";
import { createInstructorAccountAction, resetInstructorPasswordAction, setInstructorSignInAction } from "../actions";
import type { InstructorAccountDto } from "../instructor-accounts";
import type { InstructorDto } from "../instructors";

type Step = "create" | "reset" | "turnOff" | "turnOn";

/**
 * The account an instructor signs in with: whether there is one, and what an administrator can do with it. Each action opens a dialog
 * and nothing happens until it is confirmed. A new temporary password is shown in that dialog, once.
 */
export function InstructorAccount({ instructor, account }: { instructor: InstructorDto; account: InstructorAccountDto | null }) {
  const t = useTranslations("instructors.account");
  const te = useTranslations("errors");
  const td = useTranslations("students.dialog");
  const router = useRouter();
  // The step stays set while its dialog closes, so the text does not change on the way out.
  const [step, setStep] = useState<Step>("create");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  const start = (next: Step) => {
    setStep(next);
    setError(null);
    setOpen(true);
  };

  const close = () => {
    setPassword(null); // shown once and never kept
    setOpen(false);
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (step === "create" || step === "reset") {
        const result = await (step === "create" ? createInstructorAccountAction : resetInstructorPasswordAction)(instructor.id);
        if (!result.ok) return setError(te(result.error.code));
        setPassword(result.data.temporaryPassword);
      } else {
        const result = await setInstructorSignInAction(instructor.id, step === "turnOn");
        if (!result.ok) return setError(te(result.error.code));
        close();
      }
      router.refresh();
    } catch {
      setError(te("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  const status = !account ? "none" : !account.canSignIn ? "off" : account.mustChangePassword ? "waiting" : "on";

  return (
    <FormSection icon={KeyRound} tone="bg-tone-5" title={t("title")} description={t("description")} grid={false} testId="instructor-account">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={status === "on" ? "success" : status === "waiting" ? "warning" : "secondary"} data-testid="instructor-account-status">
          {t(`status.${status}`)}
        </Badge>
        {account ? <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{account.email}</span> : null}
      </div>

      <div className="flex flex-wrap gap-3">
        {!account ? (
          instructor.email ? (
            <Button type="button" onClick={() => start("create")}>
              <UserPlus aria-hidden="true" />
              {t("create.button")}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">{t("needsEmail")}</p>
          )
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => start("reset")}>
              <KeyRound aria-hidden="true" />
              {t("reset.button")}
            </Button>
            <Button type="button" variant="outline" onClick={() => start(account.canSignIn ? "turnOff" : "turnOn")}>
              {account.canSignIn ? <ShieldOff aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
              {t(account.canSignIn ? "turnOff.button" : "turnOn.button")}
            </Button>
          </>
        )}
      </div>

      <Dialog
        open={open}
        onClose={close}
        dismissible={!busy}
        closeLabel={td("close")}
        title={password ? t("passwordTitle") : t(`${step}.title`, { name: instructor.name })}
        description={password ? t("passwordDescription") : t(`${step}.description`)}
      >
        {password ? (
          <>
            <TemporaryPassword password={password} details={instructor.email ? [{ label: t("signsInWith"), value: instructor.email }] : []} />
            <div className="flex justify-end">
              <Button type="button" onClick={close} data-testid="instructor-account-done">
                {td("done")}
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
              <Button type="button" variant="outline" onClick={close} disabled={busy}>
                {td("cancel")}
              </Button>
              <Button type="button" onClick={confirm} disabled={busy} data-testid="instructor-account-confirm">
                {t(`${step}.button`)}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </FormSection>
  );
}
