"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import { createStudentAction, updateStudentAction } from "../actions";
import {
  ADDRESS_MAX,
  createStudentSchema,
  GENDERS,
  PHONE_MAX,
  updateStudentSchema,
  type CreateStudentFormInput,
  type CreateStudentInput,
  type UpdateStudentInput,
} from "../schemas";
import { TemporaryPassword } from "./temporary-password";
import { useErrorText } from "./use-error-text";

export interface DepartmentOption {
  id: string;
  name: string;
  active: boolean;
}

export interface EditableStudent {
  id: string;
  type: "BBU" | "EXTERNAL";
  name: string;
  email: string;
  phone: string | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  dateOfBirth: string | null;
  address: string | null;
  universityStudentId: string | null;
  departmentId: string | null;
  /** The EduSchedule ID: shown read-only on the edit form, never an input. */
  systemStudentId: string | null;
}

type FormShape = CreateStudentFormInput & { departmentReason?: string | null };

const FIELDS = ["name", "email", "phone", "gender", "dateOfBirth", "address", "departmentId", "universityStudentId", "type", "departmentReason"] as const;
type FieldName = (typeof FIELDS)[number];

/**
 * One page, four sections. Creating: Student Type, Personal, Academic, Account; on success a dialog shows the new
 * student's name, ID and email with the one-time temporary password. Editing: the same fields (the type and the ID of an
 * existing student are not changed here); a department change asks for an optional reason, which goes in the history.
 */
export function StudentForm({ student, departments }: { student?: EditableStudent; departments: DepartmentOption[] }) {
  const editing = Boolean(student);
  const t = useTranslations("students.form");
  const tv = useTranslations("validation");
  const te = useTranslations("errors");
  const tg = useTranslations("students.gender");
  const errorText = useErrorText();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; name: string; email: string; systemStudentId: string; temporaryPassword: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormShape, unknown, CreateStudentInput | UpdateStudentInput>({
    resolver: zodResolver(editing ? updateStudentSchema : createStudentSchema) as never,
    defaultValues: {
      type: student?.type ?? "BBU",
      name: student?.name ?? "",
      email: student?.email ?? "",
      phone: student?.phone ?? "",
      gender: student?.gender ?? "",
      dateOfBirth: student?.dateOfBirth ?? "",
      address: student?.address ?? "",
      universityStudentId: student?.universityStudentId ?? "",
      departmentId: student?.departmentId ?? "",
      departmentReason: "",
    },
  });

  const type = useWatch({ control, name: "type" });
  const departmentId = useWatch({ control, name: "departmentId" });
  const isBbu = type === "BBU";
  const departmentChanged = editing && (departmentId || "") !== (student?.departmentId ?? "");

  // A validation message is a key under "validation"; two server codes are keys under "errors".
  const text = (key?: string) => {
    if (!key) return undefined;
    return key === "EMAIL_TAKEN" || key === "STUDENT_ID_TAKEN" || key === "DEPARTMENT_INACTIVE" || key === "DEPARTMENT_REQUIRED" ? te(key) : tv(key as never);
  };
  const err = (name: FieldName) => text((errors as Record<string, { message?: string } | undefined>)[name]?.message);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const payload = { ...values } as Record<string, unknown>;
    if (!isBbu) payload.universityStudentId = null;
    const response = student ? await updateStudentAction(student.id, payload) : await createStudentAction(payload);
    if (response.ok) {
      if (student) {
        setSaved(true);
        router.push(`/admin/students/${encodeURIComponent(student.id)}`);
        router.refresh();
      } else {
        setCreated(response.data as typeof created);
      }
      return;
    }
    const { code, fieldErrors } = response.error;
    if (code === "EMAIL_TAKEN") setError("email", { message: "EMAIL_TAKEN" });
    else if (code === "STUDENT_ID_TAKEN") setError("universityStudentId", { message: "STUDENT_ID_TAKEN" });
    else if (code === "INVALID_STUDENT_ID") setError("universityStudentId", { message: "invalidStudentId" });
    else if (code === "DEPARTMENT_INACTIVE" || code === "DEPARTMENT_REQUIRED") setError("departmentId", { message: code });
    else if (code === "VALIDATION" && fieldErrors) {
      let placed = false;
      for (const field of FIELDS) {
        const message = fieldErrors[field];
        if (message) {
          setError(field, { message });
          placed = true;
        }
      }
      if (!placed) setFormError(errorText(code));
    } else setFormError(errorText(code));
  });

  const busy = isSubmitting || saved;
  const departmentOptions = departments.filter((d) => d.active || d.id === student?.departmentId);

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="space-y-6" aria-label={editing ? t("editTitle") : t("createTitle")}>
        {formError ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <RequiredHint />

        {!editing ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("sections.type")}</h2>
              </CardTitle>
              <CardDescription>{t("sections.typeHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="sr-only">{t("sections.type")}</legend>
                {(["BBU", "EXTERNAL"] as const).map((value) => (
                  <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-accent">
                    <input type="radio" value={value} className="mt-1 size-4" {...register("type")} data-testid={`type-${value}`} />
                    <span>
                      <span className="block font-medium">{t(`typeOptions.${value}`)}</span>
                      <span className="block text-sm text-muted-foreground">{t(`typeOptions.${value}Hint`)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("sections.personal")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="student-name" required label={t("name")} error={err("name")}>
                <Input autoComplete="off" {...fieldAria("student-name", { error: err("name") })} {...register("name")} />
              </Field>
            </div>
            <Field id="student-email" required label={t("email")} error={err("email")} hint={editing ? t("emailChangeHint") : undefined}>
              <Input type="email" inputMode="email" autoComplete="off" {...fieldAria("student-email", { error: err("email"), hint: editing ? "x" : undefined })} {...register("email")} />
            </Field>
            <Field id="student-phone" label={t("phone")} error={err("phone")}>
              <Input type="tel" inputMode="tel" maxLength={PHONE_MAX} autoComplete="off" {...fieldAria("student-phone", { error: err("phone") })} {...register("phone")} />
            </Field>
            <Field id="student-gender" label={t("gender")} error={err("gender")}>
              <Select {...fieldAria("student-gender", { error: err("gender") })} {...register("gender")}>
                <option value="">{t("notSpecified")}</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {tg(g)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="student-dob" label={t("dateOfBirth")} error={err("dateOfBirth")}>
              <Input type="date" {...fieldAria("student-dob", { error: err("dateOfBirth") })} {...register("dateOfBirth")} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="student-address" label={t("address")} error={err("address")}>
                <Textarea rows={3} maxLength={ADDRESS_MAX} {...fieldAria("student-address", { error: err("address") })} {...register("address")} />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("sections.academic")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            {editing ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("studentId")}</p>
                <p className="min-h-11 rounded-md border bg-secondary px-3 py-2.5 text-sm [overflow-wrap:anywhere]" data-testid="student-code">
                  {student?.systemStudentId ?? "-"}
                </p>
                <p className="text-sm text-muted-foreground">{t("studentIdLocked")}</p>
              </div>
            ) : null}
            {!editing ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("studentId")}</p>
                <p className="min-h-11 rounded-md border bg-secondary px-3 py-2.5 text-sm text-muted-foreground" data-testid="system-id-auto">
                  {t("systemIdAuto")}
                </p>
              </div>
            ) : null}
            {isBbu ? (
              <Field id="student-university-id" label={t("universityStudentId")} error={err("universityStudentId")} hint={t("universityStudentIdHint")}>
                <Input autoComplete="off" {...fieldAria("student-university-id", { error: err("universityStudentId"), hint: t("universityStudentIdHint") })} {...register("universityStudentId")} />
              </Field>
            ) : null}
            <Field id="student-department" required={isBbu} label={isBbu ? t("department") : t("departmentOptional")} error={err("departmentId")}>
              <Select {...fieldAria("student-department", { error: err("departmentId") })} {...register("departmentId")}>
                <option value="">{isBbu ? t("chooseDepartment") : t("noDepartment")}</option>
                {departmentOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.active ? d.name : `${d.name} (${t("inactive")})`}
                  </option>
                ))}
              </Select>
            </Field>
            {departmentChanged ? (
              <div className="sm:col-span-2">
                <Field id="student-department-reason" label={t("departmentReason")} hint={t("departmentReasonHint")} error={err("departmentReason")}>
                  <Input autoComplete="off" {...fieldAria("student-department-reason", { error: err("departmentReason"), hint: "x" })} {...register("departmentReason")} />
                </Field>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {!editing ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("sections.account")}</h2>
              </CardTitle>
              <CardDescription>{t("accountHint")}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy} data-testid="student-submit">
            {busy ? t("saving") : editing ? t("save") : t("create")}
          </Button>
          <Button asChild variant="outline">
            <Link href={editing && student ? `/admin/students/${encodeURIComponent(student.id)}` : "/admin/students"}>{t("cancel")}</Link>
          </Button>
        </div>
      </form>

      <Dialog
        open={created !== null}
        onClose={() => {
          if (created) router.push(`/admin/students/${encodeURIComponent(created.id)}`);
        }}
        closeLabel={t("close")}
        title={t("createdTitle")}
        description={t("createdDescription")}
      >
        {created ? (
          <>
            <TemporaryPassword
              password={created.temporaryPassword}
              details={[
                { label: t("name"), value: created.name },
                { label: t("studentId"), value: created.systemStudentId },
                { label: t("email"), value: created.email },
              ]}
            />
            <div className="flex justify-end">
              <Button type="button" onClick={() => router.push(`/admin/students/${encodeURIComponent(created.id)}`)} data-testid="created-done">
                {t("viewStudent")}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
