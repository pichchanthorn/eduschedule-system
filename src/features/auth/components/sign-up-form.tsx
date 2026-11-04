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
import { externalSignUpSchema, MIN_PASSWORD_LENGTH, type ExternalSignUpInput } from "../schemas";
import { PasswordInput } from "./password-input";

/**
 * External learner sign-up. It sends ONLY name, email and password.
 * The server decides the account type (always EXTERNAL); the client cannot influence it.
 */
export function SignUpForm() {
  const t = useTranslations("signUp");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ExternalSignUpInput>({
    resolver: zodResolver(externalSignUpSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "" },
  });

  const msg = (key?: string) => (key ? tv(key, { min: MIN_PASSWORD_LENGTH }) : undefined);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const { error } = await authClient.signUp.email({
      name: values.name,
      email: values.email,
      password: values.password,
    });
    if (error) {
      setFormError(te(mapClientError(error) === "INVALID_CREDENTIALS" ? "UNKNOWN" : mapClientError(error)));
      return;
    }
    router.replace("/account");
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

      <Field id="signup-name" label={t("name")} error={msg(errors.name?.message)}>
        <Input
          type="text"
          autoComplete="name"
          {...fieldAria("signup-name", { error: msg(errors.name?.message) })}
          {...register("name")}
        />
      </Field>

      <Field id="signup-email" label={t("email")} error={msg(errors.email?.message)}>
        <Input
          type="email"
          autoComplete="email"
          inputMode="email"
          {...fieldAria("signup-email", { error: msg(errors.email?.message) })}
          {...register("email")}
        />
      </Field>

      <Field
        id="signup-password"
        label={t("password")}
        hint={t("passwordHint", { min: MIN_PASSWORD_LENGTH })}
        error={msg(errors.password?.message)}
      >
        <PasswordInput
          autoComplete="new-password"
          {...fieldAria("signup-password", {
            error: msg(errors.password?.message),
            hint: t("passwordHint", { min: MIN_PASSWORD_LENGTH }),
          })}
          {...register("password")}
        />
      </Field>

      <Field id="signup-confirm" label={t("confirmPassword")} error={msg(errors.confirmPassword?.message)}>
        <PasswordInput
          autoComplete="new-password"
          {...fieldAria("signup-confirm", { error: msg(errors.confirmPassword?.message) })}
          {...register("confirmPassword")}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
