"use client";

import { AlertCircle, ArrowRightLeft, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { localizedTitle } from "@/domain/catalog";
import type { SectionChoiceDto, StudentRegistrationDto } from "@/features/registration/admin";
import type { ScheduleConflictInfo } from "@/features/registration/errors";
import { useRouter } from "@/i18n/navigation";
import { addRegistrationAction, cancelRegistrationAction, changeSectionAction } from "../actions";
import { NOTE_MAX, SECTION_CHANGE_REASONS } from "../schemas";
import { useErrorText } from "./use-error-text";

/**
 * A registration with its times already written as text. The server writes them: Khmer dates are formatted slightly
 * differently by Node and by a browser, and a client component that wrote them itself would not match the server's page.
 */
export type PanelRegistration = StudentRegistrationDto & { registeredAtText: string; cancelledAtText: string | null };

type Mode = { kind: "add" } | { kind: "cancel"; registration: StudentRegistrationDto } | { kind: "change"; registration: StudentRegistrationDto } | null;

/**
 * A student's registrations, with the administrator's three tools: add a registration, cancel one, and change its section.
 * The screen only offers what could work (published sections, a free seat, no duplicate); the server decides again when it
 * saves, and its answer is shown in plain words. Nothing here changes seat counts by itself.
 */
export function RegistrationPanel({
  studentId,
  suspended,
  registrations,
  choices,
}: {
  studentId: string;
  suspended: boolean;
  registrations: PanelRegistration[];
  choices: SectionChoiceDto[];
}) {
  const t = useTranslations("students.registrations");
  const locale = useLocale();
  const [mode, setMode] = useState<Mode>(null);
  const close = () => setMode(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <Button type="button" onClick={() => setMode({ kind: "add" })} disabled={suspended} data-testid="add-registration">
          <Plus aria-hidden="true" />
          {t("add")}
        </Button>
      </div>
      {suspended ? <p className="text-sm text-destructive">{t("suspendedNote")}</p> : null}

      {registrations.length === 0 ? (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground" data-testid="registrations-empty">
          {t("empty")}
        </p>
      ) : (
        // One card per registration (not a table): six columns never fit a tablet or a phone, and a card fits every width.
        <ul className="space-y-3" data-testid="registrations-table">
          {registrations.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-lg border bg-card p-4" data-testid={`registration-${r.id}`}>
              <div className="min-w-0 flex-1 basis-64 space-y-1 [overflow-wrap:anywhere]">
                <p>
                  <span className="font-semibold">{r.section.course.code}</span> {localizedTitle(r.section.course.titleEn, r.section.course.titleKm, locale)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("columns.term")}: {r.section.term.code} · {t("columns.section")}: {r.section.sectionCode}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("columns.registered")}: {r.registeredAtText} · {t(`source.${r.source}`)} · {r.registeredBy.name}
                </p>
              </div>
              <div className="flex min-w-0 flex-1 basis-52 flex-col items-start gap-2 sm:items-end">
                <div className="space-y-1 sm:text-end">
                  <Badge variant={r.status === "ACTIVE" ? "success" : "secondary"}>{t(`status.${r.status}`)}</Badge>
                  {r.status === "CANCELLED" ? (
                    <span className="block text-xs text-muted-foreground">
                      {r.replacedByRegistrationId ? t("replaced") : t(`cancelReason.${r.cancelReason ?? "ADMIN"}`)}
                      {r.cancelledAtText ? ` · ${r.cancelledAtText}` : ""}
                    </span>
                  ) : null}
                  {r.replacesRegistrationId ? <span className="block text-xs text-muted-foreground">{t("moved")}</span> : null}
                </div>
                {r.status === "ACTIVE" ? (
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    <Button type="button" size="sm" variant="outline" disabled={suspended} onClick={() => setMode({ kind: "change", registration: r })} data-testid={`change-${r.id}`}>
                      <ArrowRightLeft aria-hidden="true" />
                      {t("change")}
                      <span className="sr-only"> {r.section.course.code}</span>
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setMode({ kind: "cancel", registration: r })} data-testid={`cancel-${r.id}`}>
                      <X aria-hidden="true" />
                      {t("cancel")}
                      <span className="sr-only"> {r.section.course.code}</span>
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <AddDialog studentId={studentId} choices={choices} open={mode?.kind === "add"} onClose={close} />
      <CancelDialog registration={mode?.kind === "cancel" ? mode.registration : null} onClose={close} />
      <ChangeDialog registration={mode?.kind === "change" ? mode.registration : null} choices={choices} onClose={close} />
    </div>
  );
}

function useRun(onDone: () => void) {
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<{ ok: true } | { ok: false; error: { code: string; conflict?: ScheduleConflictInfo | undefined } }>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (result.ok) {
        onDone();
        router.refresh();
      } else setError(errorText(result.error.code, result.error.conflict));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

function sectionLabel(c: SectionChoiceDto, locale: string, seats: string) {
  return `${c.course.code} ${localizedTitle(c.course.titleEn, c.course.titleKm, locale)} · ${c.term.code} · ${c.sectionCode} (${seats})`;
}

function AddDialog({ studentId, choices, open, onClose }: { studentId: string; choices: SectionChoiceDto[]; open: boolean; onClose: () => void }) {
  const t = useTranslations("students.registrations.addDialog");
  const tc = useTranslations("students.dialog");
  const tv = useTranslations("validation");
  const locale = useLocale();
  const [sectionId, setSectionId] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const { busy, error, run } = useRun(onClose);

  // Only what could work: not already in the course this term, and a free seat. The server still decides.
  const options = useMemo(() => choices.filter((c) => !c.studentInCourseTerm && c.seatsRemaining > 0), [choices]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFieldError(undefined);
    if (!sectionId) {
      setFieldError(tv("required"));
      return;
    }
    void run(() => addRegistrationAction(studentId, sectionId));
  };

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorBox message={error} />
        {options.length === 0 ? <p className="text-sm text-muted-foreground">{t("none")}</p> : null}
        <Field id="add-section" label={t("section")} error={fieldError}>
          <Select {...fieldAria("add-section", { error: fieldError })} value={sectionId} onChange={(e) => setSectionId(e.target.value)} data-testid="add-section">
            <option value="">{t("choose")}</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {sectionLabel(c, locale, t("seats", { remaining: c.seatsRemaining, capacity: c.capacity }))}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={busy || options.length === 0} data-testid="add-confirm">
            {busy ? t("working") : t("confirm")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CancelDialog({ registration, onClose }: { registration: StudentRegistrationDto | null; onClose: () => void }) {
  const t = useTranslations("students.registrations.cancelDialog");
  const tc = useTranslations("students.dialog");
  const locale = useLocale();
  const { busy, error, run } = useRun(onClose);
  return (
    <Dialog open={registration !== null} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")}>
      {registration ? (
        <div className="space-y-4">
          <ErrorBox message={error} />
          <p className="font-medium [overflow-wrap:anywhere]">
            {registration.section.course.code} {localizedTitle(registration.section.course.titleEn, registration.section.course.titleKm, locale)} · {registration.section.term.code} · {registration.section.sectionCode}
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void run(() => cancelRegistrationAction(registration.id))} data-testid="cancel-confirm">
              {busy ? t("working") : t("confirm")}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

function ChangeDialog({ registration, choices, onClose }: { registration: StudentRegistrationDto | null; choices: SectionChoiceDto[]; onClose: () => void }) {
  const t = useTranslations("students.registrations.changeDialog");
  const tr = useTranslations("students.reasons.sectionChange");
  const tc = useTranslations("students.dialog");
  const tv = useTranslations("validation");
  const locale = useLocale();
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ target?: string; reason?: string }>({});
  const { busy, error, run } = useRun(onClose);

  // The same course and term, another section that is published and has room.
  const options = useMemo(() => {
    if (!registration) return [];
    return choices.filter(
      (c) => c.id !== registration.section.id && c.course.code === registration.section.course.code && c.term.code === registration.section.term.code && c.seatsRemaining > 0,
    );
  }, [choices, registration]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!registration) return;
    const next = { ...(target ? {} : { target: tv("required") }), ...(reason ? {} : { reason: tv("required") }) };
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    void run(() => changeSectionAction(registration.id, { newSectionId: target, reason, note }));
  };

  return (
    <Dialog open={registration !== null} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")}>
      {registration ? (
        <form onSubmit={submit} noValidate className="space-y-4">
          <ErrorBox message={error} />
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {t("from")}: {registration.section.course.code} {localizedTitle(registration.section.course.titleEn, registration.section.course.titleKm, locale)} · {registration.section.sectionCode}
          </p>
          {options.length === 0 ? <p className="text-sm text-muted-foreground">{t("none")}</p> : null}
          <Field id="change-target" label={t("newSection")} error={errors.target}>
            <Select {...fieldAria("change-target", { error: errors.target })} value={target} onChange={(e) => setTarget(e.target.value)} data-testid="change-target">
              <option value="">{t("choose")}</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.sectionCode} (${t("seats", { remaining: c.seatsRemaining, capacity: c.capacity })})`}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="change-reason" label={tc("reason")} error={errors.reason}>
            <Select {...fieldAria("change-reason", { error: errors.reason })} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="change-reason">
              <option value="">{tc("chooseReason")}</option>
              {SECTION_CHANGE_REASONS.map((key) => (
                <option key={key} value={key}>
                  {tr(key)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="change-note" label={tc("note")} hint={tc("noteHint", { max: NOTE_MAX })}>
            <Textarea id="change-note" rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={busy || options.length === 0} data-testid="change-confirm">
              {busy ? t("working") : t("confirm")}
            </Button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
