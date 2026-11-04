"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { provisionBbuStudentAction, type ProvisionResultData } from "../actions";
import { provisionBbuStudentSchema, type ProvisionBbuStudentInput } from "../schemas";

export function ProvisionStudentForm() {
  const t = useTranslations("provision");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<ProvisionResultData | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProvisionBbuStudentInput>({
    resolver: zodResolver(provisionBbuStudentSchema),
    defaultValues: { name: "", email: "", bbuStudentId: "" },
  });

  const msg = (key?: string) => (key ? tv(key) : undefined);
  const serverMsg = (field: "email" | "bbuStudentId") => {
    const m = errors[field]?.message;
    if (m === "EMAIL_TAKEN" || m === "STUDENT_ID_TAKEN") return te(m);
    return msg(m);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const response = await provisionBbuStudentAction(values);
    if (!response.ok) {
      const { code } = response.error;
      if (code === "EMAIL_TAKEN") setError("email", { message: "EMAIL_TAKEN" });
      else if (code === "STUDENT_ID_TAKEN") setError("bbuStudentId", { message: "STUDENT_ID_TAKEN" });
      else if (code === "INVALID_STUDENT_ID") setError("bbuStudentId", { message: "invalidStudentId" });
      else setFormError(te(code));
      return;
    }
    setResult(response.data);
    setCopied(false);
  });

  async function copyPassword() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function addAnother() {
    setResult(null); // drops the temporary password from memory
    reset();
  }

  if (result) {
    return (
      <div className="space-y-5">
        <Alert variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>{t("resultTitle")}</AlertTitle>
          <AlertDescription>
            <p>
              {result.name} · {result.email} · {result.bbuStudentId}
            </p>
          </AlertDescription>
        </Alert>

        <Alert variant="warning">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>
            <p>{t("resultWarning")}</p>
          </AlertDescription>
        </Alert>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t("tempPassword")}</p>
          <div className="flex items-stretch gap-2">
            <output
              data-testid="temporary-password"
              className="flex min-h-11 flex-1 items-center rounded-md border border-input bg-secondary px-3 font-mono text-base tracking-wide break-all select-all"
            >
              {result.temporaryPassword}
            </output>
            <Button type="button" variant="outline" onClick={copyPassword}>
              <Copy aria-hidden="true" />
              {copied ? t("copied") : t("copy")}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={addAnother}>
            {t("another")}
          </Button>
          <Button asChild variant="outline">
            <Link href="/account">{t("back")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t("title")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Field id="pv-name" label={t("name")} error={msg(errors.name?.message)}>
        <Input type="text" autoComplete="off" {...fieldAria("pv-name", { error: msg(errors.name?.message) })} {...register("name")} />
      </Field>

      <Field id="pv-email" label={t("email")} error={serverMsg("email")}>
        <Input
          type="email"
          autoComplete="off"
          inputMode="email"
          {...fieldAria("pv-email", { error: serverMsg("email") })}
          {...register("email")}
        />
      </Field>

      <Field id="pv-student-id" label={t("bbuStudentId")} error={serverMsg("bbuStudentId")}>
        <Input
          type="text"
          autoComplete="off"
          {...fieldAria("pv-student-id", { error: serverMsg("bbuStudentId") })}
          {...register("bbuStudentId")}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
