"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { changePasswordAction } from "../actions";
import { changePasswordSchema, MIN_PASSWORD_LENGTH, type ChangePasswordInput } from "../schemas";
import { PasswordInput } from "./password-input";

export function ChangePasswordForm({ temporary }: { temporary: boolean }) {
  const t = useTranslations("changePassword");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });

  const msg = (key?: string) => (key ? tv(key, { min: MIN_PASSWORD_LENGTH }) : undefined);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await changePasswordAction(values);
    if (!result.ok) {
      if (result.error.code === "WRONG_CURRENT_PASSWORD") {
        setError("currentPassword", { message: "wrongCurrent" });
      }
      setFormError(te(result.error.code));
      return;
    }
    // The front door chooses the landing page by role (an administrator goes to the dashboard).
    router.replace("/");
    router.refresh();
  });

  const currentError =
    errors.currentPassword?.message === "wrongCurrent" ? te("WRONG_CURRENT_PASSWORD") : msg(errors.currentPassword?.message);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t("title")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Field id="cp-current" label={temporary ? t("currentTemporary") : t("current")} error={currentError}>
        <PasswordInput
          autoComplete="current-password"
          {...fieldAria("cp-current", { error: currentError })}
          {...register("currentPassword")}
        />
      </Field>

      <Field id="cp-new" label={t("new")} error={msg(errors.newPassword?.message)}>
        <PasswordInput
          autoComplete="new-password"
          {...fieldAria("cp-new", { error: msg(errors.newPassword?.message) })}
          {...register("newPassword")}
        />
      </Field>

      <Field id="cp-confirm" label={t("confirm")} error={msg(errors.confirmPassword?.message)}>
        <PasswordInput
          autoComplete="new-password"
          {...fieldAria("cp-confirm", { error: msg(errors.confirmPassword?.message) })}
          {...register("confirmPassword")}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
