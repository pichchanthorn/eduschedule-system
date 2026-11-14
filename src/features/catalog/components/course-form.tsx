"use client";

import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import { createCourseAction, updateCourseAction } from "../actions";
import { toPosterKey } from "../course-poster-keys";
import type { CourseDto } from "../courses";
import { courseInputSchema, type CourseFormInput, type CourseInput } from "../schemas";
import { CoursePosterPicker } from "./course-poster-picker";

const FIELDS = ["code", "titleEn", "titleKm", "description", "credits", "imageKey"] as const;

interface CourseFormProps {
  /** Present when editing an existing course; absent when creating a new one. */
  course?: CourseDto;
}

export function CourseForm({ course }: CourseFormProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("courses");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);
  // Has the admin used the poster picker? An edit that never touches it does not send the poster at all, so the
  // stored value stays exactly as it is (including an older key this version does not recognise, which the form can
  // only show as "Automatic"). Choosing anything, including Automatic after another poster, is an explicit change.
  const [posterTouched, setPosterTouched] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CourseFormInput, unknown, CourseInput>({
    resolver: zodResolver(courseInputSchema),
    defaultValues: {
      code: course?.code ?? "",
      titleEn: course?.titleEn ?? "",
      titleKm: course?.titleKm ?? "",
      description: course?.description ?? "",
      credits: course?.credits,
      imageKey: course?.imageKey ?? null,
    },
  });
  // The Automatic option previews the neutral design for the code as it is typed.
  const watchedCode = useWatch({ control, name: "code" });

  // Validation messages are keys under "validation"; one server code is a key under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "COURSE_CODE_TAKEN" ? te(key) : tv(key);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    // An edit that left the poster alone leaves it out of the request (see posterTouched above).
    const payload: CourseInput = { ...values };
    if (course && !posterTouched) delete payload.imageKey;
    const response = course ? await updateCourseAction(course.id, payload) : await createCourseAction(payload);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      if (code === "COURSE_CODE_TAKEN") {
        setError("code", { message: "COURSE_CODE_TAKEN" });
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
    router.push("/admin/courses");
    router.refresh();
  });

  const title = course ? tc("editTitle") : tc("createTitle");

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={title}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Field id="course-code" label={t("fields.code")} error={text(errors.code?.message)}>
        <Input
          type="text"
          autoComplete="off"
          {...fieldAria("course-code", { error: text(errors.code?.message) })}
          {...register("code")}
        />
      </Field>

      <Field id="course-title-en" label={t("fields.titleEn")} error={text(errors.titleEn?.message)}>
        <Input
          type="text"
          autoComplete="off"
          {...fieldAria("course-title-en", { error: text(errors.titleEn?.message) })}
          {...register("titleEn")}
        />
      </Field>

      <Field
        id="course-title-km"
        label={t("fields.titleKm")}
        hint={t("fields.titleKmHint")}
        error={text(errors.titleKm?.message)}
      >
        <Input
          type="text"
          autoComplete="off"
          {...fieldAria("course-title-km", { error: text(errors.titleKm?.message), hint: t("fields.titleKmHint") })}
          {...register("titleKm")}
        />
      </Field>

      <Field id="course-credits" label={t("fields.credits")} error={text(errors.credits?.message)}>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          autoComplete="off"
          {...fieldAria("course-credits", { error: text(errors.credits?.message) })}
          {...register("credits", { valueAsNumber: true })}
        />
      </Field>

      <Field id="course-description" label={t("fields.description")} error={text(errors.description?.message)}>
        <Textarea
          rows={4}
          {...fieldAria("course-description", { error: text(errors.description?.message) })}
          {...register("description")}
        />
      </Field>

      <Controller
        control={control}
        name="imageKey"
        render={({ field }) => (
          <CoursePosterPicker
            value={toPosterKey(field.value)}
            onChange={(next) => {
              setPosterTouched(true);
              field.onChange(next);
            }}
            courseCode={watchedCode ?? ""}
            error={text(errors.imageKey?.message)}
          />
        )}
      />

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting || saved}>
          {isSubmitting ? t("actions.saving") : course ? t("actions.save") : t("actions.create")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/courses">{tc("backToList")}</Link>
        </Button>
      </div>
    </form>
  );
}
