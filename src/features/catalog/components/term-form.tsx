"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CalendarRange, ClipboardList, Tag } from "lucide-react";
import { useTranslations } from "next-intl";
import { FormActions, FormFacts, FormLayout, FormSection, FormTips } from "@/components/admin/form-layout";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { utcToCambodiaLocal } from "@/domain/timezone";
import { useRouter } from "@/i18n/navigation";
import { createTermAction, updateTermAction } from "../actions";
import { termInputSchema, type TermFormInput, type TermInput } from "../schemas";
import type { TermDto } from "../terms";
import type { SectionUsage } from "../usage";
import { TermTimeline } from "./term-timeline";
import { useClashText } from "./use-clash-text";

const FIELDS = ["code", "nameEn", "nameKm", "startDate", "endDate", "registrationOpensAt", "registrationClosesAt"] as const;

interface TermFormProps {
  /** Present when editing an existing term; absent when creating a new one. */
  term?: TermDto;
  /** How many sections the term has. Given with `term`. */
  usage?: SectionUsage;
}

export function TermForm({ term, usage }: TermFormProps) {
  const t = useTranslations("catalog");
  const tt = useTranslations("terms");
  const tc = useTranslations("courses");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const clashText = useClashText();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    setError,
    control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<TermFormInput, unknown, TermInput>({
    resolver: zodResolver(termInputSchema),
    defaultValues: {
      code: term?.code ?? "",
      nameEn: term?.nameEn ?? "",
      nameKm: term?.nameKm ?? "",
      startDate: term?.startDate ?? "",
      endDate: term?.endDate ?? "",
      // Stored as UTC; the admin always sees and edits Cambodia time.
      registrationOpensAt: term ? utcToCambodiaLocal(new Date(term.registrationOpensAt)) : "",
      registrationClosesAt: term ? utcToCambodiaLocal(new Date(term.registrationClosesAt)) : "",
    },
  });

  // The panel beside the form shows the dates in order as they are chosen.
  const [startDate, endDate, opensAt, closesAt] = useWatch({ control, name: ["startDate", "endDate", "registrationOpensAt", "registrationClosesAt"] });

  // Validation messages are keys under "validation"; one server code is a key under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "TERM_CODE_TAKEN" ? te(key) : tv(key);
  };

  // handleSubmit only runs this once the browser-side check passed. The handler's own argument would be the
  // PARSED values (Date objects); the server needs the raw text the admin typed (Cambodia time) so that it
  // validates and converts it itself. getValues() returns that raw text, and nothing here is trusted.
  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const raw = getValues();
    const response = term ? await updateTermAction(term.id, raw) : await createTermAction(raw);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      const clashMessage = clashText(response.error);
      if (code === "TERM_CODE_TAKEN") {
        setError("code", { message: "TERM_CODE_TAKEN" });
      } else if (clashMessage) {
        // New dates can make this term run at the same time as another one that uses the same classroom or instructor.
        setFormError(clashMessage);
      } else if (code === "VALIDATION" && fieldErrors) {
        let placed = false;
        for (const field of FIELDS) {
          const message = fieldErrors[field];
          if (message) {
            setError(field, { message });
            placed = true;
          }
        }
        if (!placed) setFormError(te("VALIDATION"));
      } else {
        setFormError(te(code));
      }
      return;
    }

    setSaved(true);
    router.push("/admin/terms");
    router.refresh();
  });

  const title = term ? tt("editTitle") : tt("createTitle");
  const zoneHint = t("fields.timeZoneHint");

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={title}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <FormLayout
        aside={
          <>
            <TermTimeline startDate={startDate} endDate={endDate} registrationOpensAt={opensAt} registrationClosesAt={closesAt} />
            {usage ? (
              <FormFacts
                title={tc("form.use")}
                facts={[
                  { label: tc("form.published"), value: usage.published },
                  { label: tc("form.drafts"), value: usage.total - usage.published },
                ]}
              />
            ) : null}
            <FormTips items={[tt("form.tipWindow"), tt("form.tipCancel")]} />
          </>
        }
      >
        <FormSection icon={Tag} title={tt("form.details")} description={<RequiredHint />}>
          <Field id="term-code" required label={t("fields.code")} error={text(errors.code?.message)}>
            <Input
              type="text"
              autoComplete="off"
              {...fieldAria("term-code", { error: text(errors.code?.message) })}
              {...register("code")}
            />
          </Field>

          <Field id="term-name-en" required label={t("fields.nameEn")} error={text(errors.nameEn?.message)}>
            <Input
              type="text"
              autoComplete="off"
              {...fieldAria("term-name-en", { error: text(errors.nameEn?.message) })}
              {...register("nameEn")}
            />
          </Field>

          <Field
            id="term-name-km"
            label={t("fields.nameKm")}
            hint={t("fields.titleKmHint")}
            error={text(errors.nameKm?.message)}
          >
            <Input
              type="text"
              autoComplete="off"
              {...fieldAria("term-name-km", { error: text(errors.nameKm?.message), hint: t("fields.titleKmHint") })}
              {...register("nameKm")}
            />
          </Field>
        </FormSection>

        <FormSection icon={CalendarRange} tone="bg-tone-2" title={tt("datesColumn")}>
          <Field id="term-start-date" required label={t("fields.startDate")} error={text(errors.startDate?.message)}>
            <Input
              type="date"
              {...fieldAria("term-start-date", { error: text(errors.startDate?.message) })}
              {...register("startDate")}
            />
          </Field>

          <Field id="term-end-date" required label={t("fields.endDate")} error={text(errors.endDate?.message)}>
            <Input
              type="date"
              {...fieldAria("term-end-date", { error: text(errors.endDate?.message) })}
              {...register("endDate")}
            />
          </Field>
        </FormSection>

        <FormSection icon={ClipboardList} tone="bg-tone-4" title={tt("registrationColumn")} description={zoneHint}>
          <Field
            id="term-registration-opens"
            required
            label={t("fields.registrationOpensAt")}
            error={text(errors.registrationOpensAt?.message)}
          >
            <Input
              type="datetime-local"
              {...fieldAria("term-registration-opens", { error: text(errors.registrationOpensAt?.message) })}
              {...register("registrationOpensAt")}
            />
          </Field>

          <Field
            id="term-registration-closes"
            required
            label={t("fields.registrationClosesAt")}
            error={text(errors.registrationClosesAt?.message)}
          >
            <Input
              type="datetime-local"
              {...fieldAria("term-registration-closes", { error: text(errors.registrationClosesAt?.message) })}
              {...register("registrationClosesAt")}
            />
          </Field>
        </FormSection>
      </FormLayout>

      <FormActions
        submitLabel={isSubmitting ? t("actions.saving") : term ? t("actions.save") : t("actions.create")}
        disabled={isSubmitting || saved}
        dirty={isDirty}
        backHref="/admin/terms"
        backLabel={tt("backToList")}
      />
    </form>
  );
}
