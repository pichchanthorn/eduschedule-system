"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { editableSectionFields } from "@/domain/catalog";
import { Link, useRouter } from "@/i18n/navigation";
import { createSectionAction, updateSectionAction } from "../actions";
import { sectionInputSchema, type SectionFormInput, type SectionInput } from "../schemas";
import type { SectionOption } from "../section-options";
import type { SectionDto } from "../sections";

const FIELDS = ["courseId", "termId", "sectionCode", "capacity"] as const;

interface SectionFormProps {
  /** Present when editing a DRAFT or PUBLISHED section; absent when creating. (A cancelled section has no form.) */
  section?: SectionDto;
  courses: SectionOption[];
  terms: SectionOption[];
  /** Pre-selects a term when creating (for example the one the list was filtered by). */
  defaultTermId?: string;
}

export function SectionForm({ section, courses, terms, defaultTermId }: SectionFormProps) {
  const t = useTranslations("catalog");
  const ts = useTranslations("sections");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);

  // Which fields this section's status allows to change. A new section is a draft, so all of them.
  const editable = editableSectionFields(section?.status ?? "DRAFT");
  const locked = (field: (typeof FIELDS)[number]) => !editable.includes(field);

  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SectionFormInput, unknown, SectionInput>({
    resolver: zodResolver(sectionInputSchema),
    defaultValues: {
      courseId: section?.courseId ?? "",
      termId: section?.termId ?? defaultTermId ?? "",
      sectionCode: section?.sectionCode ?? "",
      capacity: section?.capacity,
    },
  });

  // Validation messages are keys under "validation"; one server code is a key under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "SECTION_CODE_TAKEN" ? te(key) : tv(key);
  };

  // The handler's own argument would be the PARSED values; the server wants the raw text the admin typed and
  // validates it itself. getValues() returns it. Locked fields keep their saved values (they are not inputs
  // here), so the request is always complete, and the server still refuses any change to a locked field.
  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const raw = getValues();
    const response = section ? await updateSectionAction(section.id, raw) : await createSectionAction(raw);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      if (code === "SECTION_CODE_TAKEN") {
        setError("sectionCode", { message: "SECTION_CODE_TAKEN" });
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
        // The section was changed by someone else in the meantime: reload so the page shows how it is now.
        if (code === "PUBLISHED_LOCKED" || code === "SECTION_CANCELLED" || code === "INVALID_TRANSITION") router.refresh();
      }
      return;
    }

    setSaved(true);
    router.push("/admin/sections");
    router.refresh();
  });

  const title = section ? ts("editTitle") : ts("createTitle");

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={title}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      {section && locked("courseId") ? (
        <Alert variant="info" role="status">
          <Lock aria-hidden="true" />
          <AlertDescription>{ts("lockedNotice")}</AlertDescription>
        </Alert>
      ) : null}

      {locked("courseId") && section ? (
        // Locked fields are plain text, not disabled inputs: a disabled control would not be submitted, and
        // there is nothing to edit. The server enforces the lock regardless of what a browser sends.
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]" data-testid="section-locked-fields">
          <dt className="text-sm text-muted-foreground">{t("fields.course")}</dt>
          <dd className="font-medium">{courses.find((c) => c.id === section.courseId)?.label ?? section.course.code}</dd>
          <dt className="text-sm text-muted-foreground">{t("fields.term")}</dt>
          <dd className="font-medium">{terms.find((x) => x.id === section.termId)?.label ?? section.term.code}</dd>
          <dt className="text-sm text-muted-foreground">{t("fields.sectionCode")}</dt>
          <dd className="font-medium">{section.sectionCode}</dd>
        </dl>
      ) : (
        <>
          <Field id="section-course" label={t("fields.course")} error={text(errors.courseId?.message)}>
            <Select {...fieldAria("section-course", { error: text(errors.courseId?.message) })} {...register("courseId")}>
              <option value="">{ts("choose")}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field id="section-term" label={t("fields.term")} error={text(errors.termId?.message)}>
            <Select {...fieldAria("section-term", { error: text(errors.termId?.message) })} {...register("termId")}>
              <option value="">{ts("choose")}</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field id="section-code" label={t("fields.sectionCode")} error={text(errors.sectionCode?.message)}>
            <Input
              type="text"
              autoComplete="off"
              {...fieldAria("section-code", { error: text(errors.sectionCode?.message) })}
              {...register("sectionCode")}
            />
          </Field>
        </>
      )}

      <Field id="section-capacity" label={t("fields.capacity")} error={text(errors.capacity?.message)}>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          autoComplete="off"
          {...fieldAria("section-capacity", { error: text(errors.capacity?.message) })}
          {...register("capacity", { valueAsNumber: true })}
        />
      </Field>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting || saved}>
          {isSubmitting ? t("actions.saving") : section ? t("actions.save") : t("actions.create")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/sections">{ts("backToList")}</Link>
        </Button>
      </div>
    </form>
  );
}
