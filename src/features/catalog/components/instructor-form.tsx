"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { INSTRUCTOR_NAME_MAX } from "@/domain/schedule";
import { Link, useRouter } from "@/i18n/navigation";
import { createInstructorAction, updateInstructorAction } from "../actions";
import type { InstructorDto } from "../instructors";
import { instructorInputSchema, type InstructorFormInput, type InstructorInput } from "../schemas";

const FIELDS = ["name", "email", "isActive"] as const;

/** `instructor` is present when editing an existing instructor; absent when adding one. */
export function InstructorForm({ instructor }: { instructor?: InstructorDto }) {
  const t = useTranslations("catalog");
  const ti = useTranslations("instructors");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InstructorFormInput, unknown, InstructorInput>({
    resolver: zodResolver(instructorInputSchema),
    defaultValues: {
      name: instructor?.name ?? "",
      email: instructor?.email ?? "",
      isActive: instructor?.isActive ?? true,
    },
  });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const raw = getValues();
    const response = instructor ? await updateInstructorAction(instructor.id, raw) : await createInstructorAction(raw);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      if (code === "VALIDATION" && fieldErrors) {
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
        // INSTRUCTOR_TAKEN is about the name and the email address together, so it is shown above both.
        setFormError(te(code));
      }
      return;
    }

    setSaved(true);
    router.push("/admin/instructors");
    router.refresh();
  });

  const nameError = errors.name?.message ? tv(errors.name.message) : undefined;
  const emailError = errors.email?.message ? tv(errors.email.message) : undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={instructor ? ti("editTitle") : ti("createTitle")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <RequiredHint />

      <Field id="instructor-name" required label={ti("name")} hint={ti("nameHint")} error={nameError}>
        <Input
          type="text"
          autoComplete="off"
          maxLength={INSTRUCTOR_NAME_MAX}
          {...fieldAria("instructor-name", { error: nameError, hint: ti("nameHint") })}
          {...register("name")}
        />
      </Field>

      <Field id="instructor-email" label={ti("email")} hint={ti("emailHint")} error={emailError}>
        <Input
          type="email"
          autoComplete="off"
          maxLength={254}
          {...fieldAria("instructor-email", { error: emailError, hint: ti("emailHint") })}
          {...register("email")}
        />
      </Field>

      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input type="checkbox" className="size-5 accent-primary" aria-describedby="instructor-active-hint" {...register("isActive")} />
          {ti("activeLabel")}
        </label>
        <p id="instructor-active-hint" className="text-sm text-muted-foreground">
          {ti("activeHint")}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting || saved}>
          {isSubmitting ? t("actions.saving") : instructor ? t("actions.save") : t("actions.create")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/instructors">{ti("backToList")}</Link>
        </Button>
      </div>
    </form>
  );
}
