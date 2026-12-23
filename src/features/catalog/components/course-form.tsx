"use client";

import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, BookOpen, ImageIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { FormActions, FormFacts, FormLayout, FormSection, FormTips } from "@/components/admin/form-layout";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { localizedTitle } from "@/domain/catalog";
import { useRouter } from "@/i18n/navigation";
import { createCourseAction, discardPosterUploadAction, updateCourseAction } from "../actions";
import type { CourseDto } from "../courses";
import {
  choosePoster,
  initialPosterState,
  posterAfterSaveError,
  posterFields,
  posterRemoved,
  posterUploaded,
  type PosterChoice,
} from "../poster-choice";
import { courseInputSchema, type CourseFormInput, type CourseInput } from "../schemas";
import type { SectionUsage } from "../usage";
import { CourseCode } from "./course-code";
import { CoursePoster } from "./course-poster";
import { CoursePosterPicker } from "./course-poster-picker";

const FIELDS = ["code", "titleEn", "titleKm", "description", "credits", "imageKey", "posterUploadId"] as const;

interface CourseFormProps {
  /** Present when editing an existing course; absent when creating a new one. */
  course?: CourseDto;
  /** How many sections the course has. Given with `course`. */
  usage?: SectionUsage;
}

export function CourseForm({ course, usage }: CourseFormProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("courses");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const locale = useLocale();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);
  // The poster choice lives here, not in the picker, and is exactly one of a built-in poster / Automatic (imageKey) or an
  // uploaded picture (posterUploadId). It starts as the poster the course has now. It survives a failed save, so the admin
  // never has to choose or upload twice (see poster-choice.ts for the rules).
  const [poster, setPoster] = useState(() => initialPosterState(course));
  // Is a picture being sent right now? Save waits, so a save cannot go out with a half-finished choice.
  const [posterUploading, setPosterUploading] = useState(false);
  // Uploads already sent to be discarded, so one upload is never discarded twice from this form.
  const discarded = useRef(new Set<string>());

  // Asks the server to delete an unsaved upload. The server deletes only the admin's own unused upload, so this can
  // never touch a poster that a course has. If it fails nothing is lost: the 24-hour cleanup removes the leftover.
  const discardUpload = (uploadId: string) => {
    if (discarded.current.has(uploadId)) return;
    discarded.current.add(uploadId);
    discardPosterUploadAction(uploadId).catch(() => undefined);
  };

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<CourseFormInput, unknown, CourseInput>({
    resolver: zodResolver(courseInputSchema),
    defaultValues: {
      code: course?.code ?? "",
      titleEn: course?.titleEn ?? "",
      titleKm: course?.titleKm ?? "",
      description: course?.description ?? "",
      credits: course?.credits,
    },
  });
  // The panel beside the form shows the card as it is typed, and the Automatic option the photo for the code as it is typed.
  const [watchedCode, watchedTitleEn, watchedTitleKm, watchedCredits] = useWatch({ control, name: ["code", "titleEn", "titleKm", "credits"] });
  const previewTitle = localizedTitle(watchedTitleEn?.trim() || tc("form.previewTitle"), watchedTitleKm?.trim() || null, locale);
  const [savedPoster] = useState(poster.choice);

  // Validation messages are keys under "validation"; two server codes are keys under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "COURSE_CODE_TAKEN" || key === "POSTER_UPLOAD_NOT_FOUND" ? te(key) : tv(key);
  };

  const onPosterChoice = (next: PosterChoice) => {
    setPoster((current) => choosePoster(current, next));
    clearErrors(["imageKey", "posterUploadId"]);
  };

  // "Cancel new image": the previous poster comes back at once, and the unsaved upload is discarded. Only the poster
  // changes; the other fields and the form are left alone.
  const onCancelUpload = () => {
    const uploadId = poster.unsaved?.uploadId;
    if (!uploadId) return;
    setPoster((current) => posterRemoved(current));
    clearErrors(["imageKey", "posterUploadId"]);
    discardUpload(uploadId);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    // Exactly one poster field goes out (or none, for an edit that left the poster alone: see poster-choice.ts).
    const payload: CourseInput = { ...values, ...posterFields(poster, { editing: Boolean(course) }) };
    const response = course ? await updateCourseAction(course.id, payload) : await createCourseAction(payload);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      if (code === "COURSE_CODE_TAKEN") {
        setError("code", { message: "COURSE_CODE_TAKEN" });
      } else if (code === "POSTER_UPLOAD_NOT_FOUND") {
        // The uploaded picture is gone (it expired, or was used already). Nothing was saved, so go back to the poster
        // the course has now and ask for a new upload. The rest of the form is kept.
        setPoster((current) => posterAfterSaveError(current, code, course));
        setError("posterUploadId", { message: "POSTER_UPLOAD_NOT_FOUND" });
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

      <FormLayout
        aside={
          <>
            <Card className="gap-0 overflow-hidden p-0 max-xl:hidden" data-testid="course-preview">
              <p className="px-5 py-3 text-sm font-semibold">{tc("form.preview")}</p>
              <CoursePoster
                posterUploadId={poster.choice.kind === "upload" ? poster.choice.uploadId : null}
                posterKey={poster.choice.kind === "builtin" ? poster.choice.key : null}
                courseCode={watchedCode ?? ""}
                sizes="(min-width: 1280px) 320px, 90vw"
              />
              <div className="space-y-2 p-5">
                <CourseCode code={watchedCode?.trim() || tc("form.previewCode")} />
                <p className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">{previewTitle}</p>
                {Number.isInteger(watchedCredits) && Number(watchedCredits) > 0 ? <p className="text-sm text-muted-foreground">{tc("creditsValue", { count: Number(watchedCredits) })}</p> : null}
              </div>
            </Card>
            {usage ? (
              <FormFacts
                title={tc("form.use")}
                facts={[
                  { label: tc("form.published"), value: usage.published },
                  { label: tc("form.drafts"), value: usage.total - usage.published },
                ]}
              />
            ) : null}
            <FormTips items={[course ? tc("form.tipLive") : tc("form.tipCode"), tc("form.tipKhmer")]} />
          </>
        }
      >
        <FormSection
          icon={BookOpen}
          title={tc("form.basics")}
          description={
            <>
              <p>{tc("form.basicsHint")}</p>
              <RequiredHint />
            </>
          }
        >
          <Field id="course-code" required label={t("fields.code")} error={text(errors.code?.message)}>
            <Input
              type="text"
              autoComplete="off"
              {...fieldAria("course-code", { error: text(errors.code?.message) })}
              {...register("code")}
            />
          </Field>

          <Field id="course-credits" required label={t("fields.credits")} error={text(errors.credits?.message)}>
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

          <Field id="course-title-en" required label={t("fields.titleEn")} error={text(errors.titleEn?.message)}>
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

          <div className="sm:col-span-2">
          <Field id="course-description" label={t("fields.description")} error={text(errors.description?.message)}>
            <Textarea
              rows={4}
              {...fieldAria("course-description", { error: text(errors.description?.message) })}
              {...register("description")}
            />
          </Field>
          </div>
        </FormSection>

        <FormSection icon={ImageIcon} tone="bg-tone-5" title={tc("form.photo")} grid={false}>
          <CoursePosterPicker
            value={poster.choice}
            onChange={onPosterChoice}
            uploadId={poster.uploadId}
            onUploaded={(uploadId) => {
              // A newer upload replaces an earlier unsaved one, which is then no longer needed.
              const earlier = poster.unsaved?.uploadId;
              setPoster((current) => posterUploaded(current, uploadId));
              clearErrors(["imageKey", "posterUploadId"]);
              if (earlier) discardUpload(earlier);
            }}
            canCancel={poster.unsaved !== null}
            onCancelUpload={onCancelUpload}
            onUploadingChange={setPosterUploading}
            courseCode={watchedCode ?? ""}
            disabled={isSubmitting || saved}
            error={text(errors.posterUploadId?.message ?? errors.imageKey?.message)}
          />
        </FormSection>
      </FormLayout>

      <FormActions
        submitLabel={isSubmitting ? t("actions.saving") : course ? t("actions.save") : t("actions.create")}
        disabled={isSubmitting || saved || posterUploading}
        dirty={isDirty || poster.choice !== savedPoster}
        backHref="/admin/courses"
        backLabel={tc("backToList")}
      />
    </form>
  );
}
