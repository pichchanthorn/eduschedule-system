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
import { MEETING_TEXT_MAX } from "@/domain/schedule";
import { Link, useRouter } from "@/i18n/navigation";
import { createClassroomAction, updateClassroomAction } from "../actions";
import type { ClassroomDto } from "../classrooms";
import { classroomInputSchema, type ClassroomFormInput, type ClassroomInput } from "../schemas";

const FIELDS = ["name", "building", "capacity", "isActive"] as const;

/** `classroom` is present when editing an existing classroom; absent when adding one. */
export function ClassroomForm({ classroom }: { classroom?: ClassroomDto }) {
  const t = useTranslations("catalog");
  const tr = useTranslations("classrooms");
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
  } = useForm<ClassroomFormInput, unknown, ClassroomInput>({
    resolver: zodResolver(classroomInputSchema),
    defaultValues: {
      name: classroom?.name ?? "",
      building: classroom?.building ?? "",
      capacity: classroom?.capacity ?? null,
      isActive: classroom?.isActive ?? true,
    },
  });

  // Validation messages are keys under "validation"; one server code is a key under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "CLASSROOM_TAKEN" ? te(key) : tv(key);
  };

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const raw = getValues();
    const response = classroom ? await updateClassroomAction(classroom.id, raw) : await createClassroomAction(raw);

    if (!response.ok) {
      const { code, fieldErrors } = response.error;
      if (code === "CLASSROOM_TAKEN") {
        setError("name", { message: "CLASSROOM_TAKEN" });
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
    router.push("/admin/classrooms");
    router.refresh();
  });

  const nameError = text(errors.name?.message);
  const buildingError = text(errors.building?.message);
  const capacityError = text(errors.capacity?.message);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={classroom ? tr("editTitle") : tr("createTitle")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <RequiredHint />

      <Field id="classroom-name" required label={tr("name")} error={nameError}>
        <Input type="text" autoComplete="off" maxLength={MEETING_TEXT_MAX} {...fieldAria("classroom-name", { error: nameError })} {...register("name")} />
      </Field>

      <Field id="classroom-building" label={tr("building")} hint={tr("buildingHint")} error={buildingError}>
        <Input
          type="text"
          autoComplete="off"
          maxLength={MEETING_TEXT_MAX}
          {...fieldAria("classroom-building", { error: buildingError, hint: tr("buildingHint") })}
          {...register("building")}
        />
      </Field>

      <Field id="classroom-seats" label={tr("seats")} hint={tr("seatsHint")} error={capacityError}>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          autoComplete="off"
          {...fieldAria("classroom-seats", { error: capacityError, hint: tr("seatsHint") })}
          // An empty box means "not set", not zero.
          {...register("capacity", { setValueAs: (value: unknown) => (value === "" || value === null ? null : Number(value)) })}
        />
      </Field>

      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input type="checkbox" className="size-5 accent-primary" aria-describedby="classroom-active-hint" {...register("isActive")} />
          {tr("activeLabel")}
        </label>
        <p id="classroom-active-hint" className="text-sm text-muted-foreground">
          {tr("activeHint")}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting || saved}>
          {isSubmitting ? t("actions.saving") : classroom ? t("actions.save") : t("actions.create")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/classrooms">{tr("backToList")}</Link>
        </Button>
      </div>
    </form>
  );
}
