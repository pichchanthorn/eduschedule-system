"use client";

import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CalendarClock, Layers, Lock, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { FormActions, FormLayout, FormSection, FormTips } from "@/components/admin/form-layout";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { editableSectionFields, localizedTitle, scheduleEditable } from "@/domain/catalog";
import { MAX_MEETINGS_PER_SECTION, WEEKDAYS } from "@/domain/schedule";
import { useRouter } from "@/i18n/navigation";
import { createSectionAction, updateSectionAction } from "../actions";
import { sectionInputSchema, type SectionFormInput, type SectionInput } from "../schemas";
import type { CoursePhoto, SectionOption } from "../section-options";
import type { SectionDto } from "../sections";
import { CoursePoster } from "./course-poster";
import { useClashText } from "./use-clash-text";

const FIELDS = ["courseId", "termId", "sectionCode", "capacity", "instructorId", "instructorName"] as const;

interface SectionFormProps {
  /** Present when editing a DRAFT or PUBLISHED section; absent when creating. (A cancelled section has no form.) */
  section?: SectionDto;
  courses: SectionOption[];
  /** The photo of each course, by course id. */
  photos: Record<string, CoursePhoto>;
  terms: SectionOption[];
  /** The classrooms that can be chosen for a meeting. With none, a place can only be typed. */
  classrooms: SectionOption[];
  /** The instructors that can be chosen. With none, a name can only be typed. */
  instructors: SectionOption[];
  /** Pre-selects a term when creating (for example the one the list was filtered by). */
  defaultTermId?: string;
}

export function SectionForm({ section, courses, photos, terms, classrooms, instructors, defaultTermId }: SectionFormProps) {
  const t = useTranslations("catalog");
  const ts = useTranslations("sections");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const tsc = useTranslations("schedule");
  const locale = useLocale();
  const clashText = useClashText();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // The form is long and its buttons are at the bottom: a refusal shown at the top is brought into view, and read out.
  const formErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (formError) formErrorRef.current?.focus();
  }, [formError]);
  // Stays true once a save succeeded, so the button cannot be pressed again while navigating away.
  const [saved, setSaved] = useState(false);

  // Which fields this section's status allows to change. A new section is a draft, so all of them.
  const editable = editableSectionFields(section?.status ?? "DRAFT");
  const locked = (field: (typeof FIELDS)[number]) => !editable.includes(field);
  // The days and times of the meetings can change in a draft, and once in a published section that has none yet; their rooms and
  // buildings can change after publishing too.
  const scheduleOpen = scheduleEditable(section?.status ?? "DRAFT", section?.meetings.length ?? 0);
  const firstSchedule = section?.status === "PUBLISHED" && scheduleOpen;

  const {
    register,
    handleSubmit,
    getValues,
    setError,
    control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<SectionFormInput, unknown, SectionInput>({
    resolver: zodResolver(sectionInputSchema),
    defaultValues: {
      courseId: section?.courseId ?? "",
      termId: section?.termId ?? defaultTermId ?? "",
      sectionCode: section?.sectionCode ?? "",
      capacity: section?.capacity,
      instructorId: section?.instructorId ?? "",
      instructorName: section?.instructorId ? "" : (section?.instructorName ?? ""),
      meetings: (section?.meetings ?? []).map((m) => ({ day: m.day, startTime: m.startTime, endTime: m.endTime, classroomId: m.classroomId ?? "", room: m.classroomId ? "" : (m.room ?? ""), building: m.classroomId ? "" : (m.building ?? "") })),
    },
  });
  const { fields: meetingRows, append, remove } = useFieldArray({ control, name: "meetings" });
  // Which classroom each row has now: the typed place is offered only while a row has none.
  const watchedMeetings = useWatch({ control, name: "meetings" });
  // The same for the instructor: a name can be typed only while nobody is chosen from the list.
  const chosenInstructor = useWatch({ control, name: "instructorId" });
  // The panel beside the form shows the course as soon as one is chosen.
  const [courseId, termId] = useWatch({ control, name: ["courseId", "termId"] });
  const chosenPhoto = courseId ? photos[courseId] : undefined;
  const instructorListHint = instructors.length > 0 ? tsc("instructorListHint") : undefined;
  const meetingErrors = errors.meetings as unknown as { root?: { message?: string }; message?: string } | undefined;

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
      const { code, fieldErrors, clash } = response.error;
      const clashMessage = clashText(response.error);
      if (code === "STUDENT_SCHEDULE_CONFLICT" && clash) {
        setFormError(
          te("STUDENT_SCHEDULE_CONFLICT", {
            count: clash.studentCount,
            student: clash.studentName,
            course: `${clash.courseCode} ${localizedTitle(clash.courseTitleEn, clash.courseTitleKm, locale)}`,
            section: clash.sectionCode,
            day: tsc(`days.${clash.day}`),
            start: clash.startTime,
            end: clash.endTime,
          }),
        );
      } else if (clashMessage) {
        setFormError(clashMessage);
      } else if (code === "SECTION_CODE_TAKEN") {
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
        // The meetings are one block on the server's side: its message is shown above the rows.
        if (fieldErrors.meetings) {
          setFormError(tv(fieldErrors.meetings));
          placed = true;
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
        <div ref={formErrorRef} tabIndex={-1} className="scroll-mt-24 outline-none">
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {section && locked("courseId") ? (
        <Alert variant="info" role="status">
          <Lock aria-hidden="true" />
          <AlertDescription>{ts("lockedNotice")}</AlertDescription>
        </Alert>
      ) : null}

      <FormLayout
        aside={
          <>
            {chosenPhoto ? (
              <Card className="gap-0 overflow-hidden p-0 max-xl:hidden" data-testid="section-preview">
                <CoursePoster posterUploadId={chosenPhoto.posterUploadId} posterKey={chosenPhoto.imageKey} courseCode={chosenPhoto.code} sizes="(min-width: 1280px) 320px, 90vw" />
                <div className="space-y-1 p-5">
                  <p className="leading-snug font-semibold [overflow-wrap:anywhere]">{courses.find((course) => course.id === courseId)?.label}</p>
                  <p className="text-sm text-muted-foreground">{terms.find((term) => term.id === termId)?.label}</p>
                </div>
              </Card>
            ) : null}
            <FormTips items={section?.status === "PUBLISHED" ? [ts("form.tipCapacity"), ts("form.tipClash")] : [ts("form.tipDraft"), ts("form.tipLock"), ts("form.tipClash")]} />
          </>
        }
      >
        <FormSection icon={Layers} tone="bg-tone-4" title={ts("form.details")} description={<RequiredHint />}>
          {locked("courseId") && section ? (
            // Locked fields are plain text, not disabled inputs: a disabled control would not be submitted, and
            // there is nothing to edit. The server enforces the lock regardless of what a browser sends.
            <dl className="grid gap-x-6 sm:col-span-2 gap-y-3 sm:grid-cols-[10rem_1fr]" data-testid="section-locked-fields">
              <dt className="text-sm text-muted-foreground">{t("fields.course")}</dt>
              <dd className="font-medium">{courses.find((c) => c.id === section.courseId)?.label ?? section.course.code}</dd>
              <dt className="text-sm text-muted-foreground">{t("fields.term")}</dt>
              <dd className="font-medium">{terms.find((x) => x.id === section.termId)?.label ?? section.term.code}</dd>
              <dt className="text-sm text-muted-foreground">{t("fields.sectionCode")}</dt>
              <dd className="font-medium">{section.sectionCode}</dd>
            </dl>
          ) : (
            <>
              <Field id="section-course" required label={t("fields.course")} error={text(errors.courseId?.message)}>
                <Select {...fieldAria("section-course", { error: text(errors.courseId?.message) })} {...register("courseId")}>
                  <option value="">{ts("choose")}</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field id="section-term" required label={t("fields.term")} error={text(errors.termId?.message)}>
                <Select {...fieldAria("section-term", { error: text(errors.termId?.message) })} {...register("termId")}>
                  <option value="">{ts("choose")}</option>
                  {terms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field id="section-code" required label={t("fields.sectionCode")} error={text(errors.sectionCode?.message)}>
                <Input
                  type="text"
                  autoComplete="off"
                  {...fieldAria("section-code", { error: text(errors.sectionCode?.message) })}
                  {...register("sectionCode")}
                />
              </Field>
            </>
          )}

          <Field id="section-capacity" required label={t("fields.capacity")} error={text(errors.capacity?.message)}>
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

          {instructors.length > 0 ? (
            <Field id="section-instructor" label={tsc("instructor")} hint={instructorListHint} error={text(errors.instructorId?.message)}>
              <Select {...fieldAria("section-instructor", { error: text(errors.instructorId?.message), hint: instructorListHint })} {...register("instructorId")}>
                <option value="">{tsc("instructorOther")}</option>
                {instructors.map((instructor) => (
                  <option key={instructor.id} value={instructor.id}>
                    {instructor.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {chosenInstructor ? null : (
            <Field id="section-instructor-name" label={tsc("instructorName")} hint={tsc("instructorHint")} error={text(errors.instructorName?.message)}>
              <Input
                type="text"
                autoComplete="off"
                maxLength={100}
                {...fieldAria("section-instructor-name", { error: text(errors.instructorName?.message), hint: tsc("instructorHint") })}
                {...register("instructorName")}
              />
            </Field>
          )}
        </FormSection>

        <FormSection
          icon={CalendarClock}
          tone="bg-tone-1"
          title={tsc("heading")}
          description={
            <>
              <p>{tsc("hint")}</p>
              {classrooms.length > 0 ? <p>{tsc("classroomHint")}</p> : null}
            </>
          }
          grid={false}
          testId="section-meetings"
        >
          {section && !scheduleOpen ? (
            <Alert variant="info" role="status">
              <Lock aria-hidden="true" />
              <AlertDescription>{tsc("lockedNotice")}</AlertDescription>
            </Alert>
          ) : null}
          {firstSchedule ? (
            <Alert variant="info" role="status" data-testid="first-schedule-notice">
              <Lock aria-hidden="true" />
              <AlertDescription>{tsc("firstScheduleNotice")}</AlertDescription>
            </Alert>
          ) : null}
          {meetingErrors?.root?.message || meetingErrors?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {text(meetingErrors.root?.message ?? meetingErrors.message)}
            </p>
          ) : null}

          {meetingRows.map((row, index) => {
            const n = index + 1;
            const rowErrors = errors.meetings?.[index];
            const dayError = text(rowErrors?.day?.message);
            const startError = text(rowErrors?.startTime?.message);
            const endError = text(rowErrors?.endTime?.message);
            return (
              <fieldset key={row.id} className="relative space-y-4 rounded-2xl bg-foreground/[0.03] p-4" data-testid={`meeting-row-${index}`}>
                {/* Floated, so it sits inside the box and not on its edge. */}
                <legend className="float-start flex h-9 w-full items-center pe-12 text-sm font-semibold [&+*]:clear-both">{tsc("meetingLabel", { n })}</legend>
                {scheduleOpen ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field id={`meeting-${index}-day`} required label={tsc("day")} error={dayError}>
                      <Select {...fieldAria(`meeting-${index}-day`, { error: dayError })} {...register(`meetings.${index}.day` as const, { valueAsNumber: true })}>
                        {WEEKDAYS.map((day) => (
                          <option key={day} value={day}>
                            {tsc(`days.${day}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`meeting-${index}-start`} required label={tsc("startTime")} error={startError}>
                      <Input type="time" {...fieldAria(`meeting-${index}-start`, { error: startError })} {...register(`meetings.${index}.startTime` as const)} />
                    </Field>
                    <Field id={`meeting-${index}-end`} required label={tsc("endTime")} error={endError}>
                      <Input type="time" {...fieldAria(`meeting-${index}-end`, { error: endError })} {...register(`meetings.${index}.endTime` as const)} />
                    </Field>
                  </div>
                ) : (
                  // Locked: plain text, not inputs (a locked value is not editable, and the saved value is sent back unchanged).
                  <p className="text-sm font-medium" data-testid={`meeting-${index}-locked`}>
                    {tsc(`days.${row.day as 1}`)} · {tsc("timeRange", { start: row.startTime, end: row.endTime })}
                  </p>
                )}
                {classrooms.length > 0 ? (
                  <Field id={`meeting-${index}-classroom`} label={tsc("classroom")}>
                    <Select {...fieldAria(`meeting-${index}-classroom`, {})} {...register(`meetings.${index}.classroomId` as const)}>
                      <option value="">{tsc("classroomOther")}</option>
                      {classrooms.map((classroom) => (
                        <option key={classroom.id} value={classroom.id}>
                          {classroom.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                {watchedMeetings?.[index]?.classroomId ? null : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id={`meeting-${index}-room`} label={tsc("room")}>
                      <Input type="text" autoComplete="off" maxLength={100} {...fieldAria(`meeting-${index}-room`, {})} {...register(`meetings.${index}.room` as const)} />
                    </Field>
                    <Field id={`meeting-${index}-building`} label={tsc("building")}>
                      <Input type="text" autoComplete="off" maxLength={100} {...fieldAria(`meeting-${index}-building`, {})} {...register(`meetings.${index}.building` as const)} />
                    </Field>
                  </div>
                )}
                {scheduleOpen ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={tsc("removeMeeting", { n })}
                    onClick={() => remove(index)}
                    data-testid={`meeting-remove-${index}`}
                    className="absolute end-3 top-3 mt-0 w-9 px-0 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                  >
                    <Trash2 aria-hidden="true" />
                    <span className="sr-only">{tsc("removeMeeting", { n })}</span>
                  </Button>
                ) : null}
              </fieldset>
            );
          })}

          {scheduleOpen ? (
            <Button
              type="button"
              variant="outline"
              disabled={meetingRows.length >= MAX_MEETINGS_PER_SECTION}
              onClick={() => append({ day: WEEKDAYS.find((d) => !getValues("meetings")?.some((m) => m.day === d)) ?? 1, startTime: "", endTime: "", classroomId: "", room: "", building: "" })}
              data-testid="meeting-add"
            >
              <Plus aria-hidden="true" />
              {tsc("addMeeting")}
            </Button>
          ) : null}
        </FormSection>
      </FormLayout>

      <FormActions
        submitLabel={isSubmitting ? t("actions.saving") : section ? t("actions.save") : t("actions.create")}
        disabled={isSubmitting || saved}
        dirty={isDirty}
        backHref="/admin/sections"
        backLabel={ts("backToList")}
      />
    </form>
  );
}
