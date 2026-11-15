"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { mapClientError } from "../client-errors";
import { signInSchema, MIN_PASSWORD_LENGTH, type SignInInput } from "../schemas";
import { PasswordInput } from "./password-input";

export function SignInForm() {
  const t = useTranslations("signIn");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });

  const msg = (key?: string) => (key ? tv(key, { min: MIN_PASSWORD_LENGTH }) : undefined);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const { error } = await authClient.signIn.email({ email: values.email, password: values.password });
    if (error) {
      const code = mapClientError(error);
      setFormError(code === "INVALID_CREDENTIALS" ? t("invalidCredentials") : te(code));
      return;
    }
    // The front door sends an administrator to the dashboard, a student to their account, and anyone with a
    // temporary password to change it first.
    router.replace("/");
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t("title")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Field id="signin-email" label={t("email")} error={msg(errors.email?.message)}>
        <Input
          type="email"
          autoComplete="username"
          inputMode="email"
          {...fieldAria("signin-email", { error: msg(errors.email?.message) })}
          {...register("email")}
        />
      </Field>

      <Field id="signin-password" label={t("password")} error={msg(errors.password?.message)}>
        <PasswordInput
          autoComplete="current-password"
          {...fieldAria("signin-password", { error: msg(errors.password?.message) })}
          {...register("password")}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
