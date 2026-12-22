"use client";

import { CheckCircle2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateOwnContactAction } from "../actions";
import { ADDRESS_MAX, PHONE_MAX } from "../schemas";
import { useErrorText } from "./use-error-text";

/** A student's own phone number and address. Everything else on the profile is kept by an administrator. */
export function ContactForm({ phone, address }: { phone: string; address: string }) {
  const t = useTranslations("profile");
  const tv = useTranslations("validation");
  const errorText = useErrorText();
  const router = useRouter();
  const [values, setValues] = useState({ phone, address });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const change = (key: "phone" | "address", value: string) => {
    setSaved(false);
    setValues((v) => ({ ...v, [key]: value }));
  };
  const fieldError = (key: string) => (errors[key] ? tv(errors[key] as never) : undefined);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    setErrors({});
    setFormError(null);
    try {
      const result = await updateOwnContactAction(values);
      if (result.ok) {
        setValues({ phone: result.data.phone ?? "", address: result.data.address ?? "" });
        setSaved(true);
        router.refresh();
      } else if (result.error.fieldErrors) setErrors(result.error.fieldErrors);
      else setFormError(errorText(result.error.code));
    } catch {
      setFormError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-label={t("contactTitle")} data-testid="contact-form">
      <Field id="contact-phone" label={t("phone")} error={fieldError("phone")}>
        <Input
          type="tel"
          autoComplete="tel"
          maxLength={PHONE_MAX}
          value={values.phone}
          onChange={(e) => change("phone", e.target.value)}
          {...fieldAria("contact-phone", { error: fieldError("phone") })}
        />
      </Field>
      <Field id="contact-address" label={t("address")} error={fieldError("address")}>
        <Textarea
          autoComplete="street-address"
          rows={3}
          maxLength={ADDRESS_MAX}
          value={values.address}
          onChange={(e) => change("address", e.target.value)}
          {...fieldAria("contact-address", { error: fieldError("address") })}
        />
      </Field>
      {formError ? (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} data-testid="contact-save">
          {t("save")}
        </Button>
        <p role="status" className="text-sm font-medium text-success">
          {saved ? (
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 aria-hidden="true" className="size-4" />
              {t("saved")}
            </span>
          ) : null}
        </p>
      </div>
    </form>
  );
}
