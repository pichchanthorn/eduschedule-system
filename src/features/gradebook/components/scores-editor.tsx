"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { FormActions } from "@/components/admin/form-layout";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parsePoints, SCORE_COMPONENTS, studentResult, type GradingRules, type ScoreComponent, type Scores } from "@/domain/gradebook";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { saveScoresAction } from "../actions";
import type { GradebookStudent, SessionDto } from "../gradebook";
import { SaveStatus, useLeaveWarning, type SaveOutcome } from "./save-status";
import { StandingBadge } from "./standing-badge";

interface ScoresEditorProps {
  sectionId: string;
  sessions: SessionDto[];
  students: GradebookStudent[];
  rules: GradingRules;
  backHref: string;
  backLabel: string;
}

const fieldKey = (studentId: string, part: ScoreComponent) => `${studentId} ${part}`;

/** The scores of one section: a table on a laptop, a card for each student on a phone. The totals follow while someone types. */
export function ScoresEditor({ sectionId, sessions, students, rules, backHref, backLabel }: ScoresEditorProps) {
  const t = useTranslations("gradebook");
  const router = useRouter();
  const { weights } = rules;
  const parts = SCORE_COMPONENTS.filter((part) => weights[part] > 0);

  // The text of the fields that were changed and are not saved yet, over the scores saved from here, over those the page arrived with.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [saved, setSaved] = useState<Readonly<Record<string, number | null>>>({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome>(null);

  const savedPoints = (student: GradebookStudent, part: ScoreComponent): number | null => {
    const key = fieldKey(student.id, part);
    return key in saved ? saved[key]! : (student.scores[part] ?? null);
  };
  const savedText = (student: GradebookStudent, part: ScoreComponent) => savedPoints(student, part)?.toString() ?? "";
  const textOf = (student: GradebookStudent, part: ScoreComponent) => drafts[fieldKey(student.id, part)] ?? savedText(student, part);
  const isWrong = (text: string, part: ScoreComponent) => text.trim() !== "" && parsePoints(text, weights[part]) === null;

  const dirty = Object.keys(drafts).length > 0;
  const wrong = Object.entries(drafts).some(([key, text]) => isWrong(text, key.split(" ")[1] as ScoreComponent));
  useLeaveWarning(dirty);

  function type(student: GradebookStudent, part: ScoreComponent, text: string) {
    setOutcome(null);
    setDrafts((current) => {
      const next = { ...current, [fieldKey(student.id, part)]: text };
      // Changed back to what is saved: nothing to save.
      if (text === savedText(student, part)) delete next[fieldKey(student.id, part)];
      return next;
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || wrong || !dirty) return;
    const changes = Object.entries(drafts).map(([key, text]) => {
      const [studentId, part] = key.split(" ") as [string, ScoreComponent];
      return { studentId, component: part, points: text.trim() === "" ? null : parsePoints(text, weights[part]) };
    });
    setBusy(true);
    setOutcome(null);
    try {
      const response = await saveScoresAction({ sectionId, changes });
      if (response.ok) {
        setSaved((current) => ({ ...current, ...Object.fromEntries(changes.map((change) => [fieldKey(change.studentId, change.component), change.points])) }));
        setDrafts({});
        setOutcome({ ok: true });
        router.refresh();
      } else setOutcome({ ok: false, code: response.error.code });
    } catch {
      setOutcome({ ok: false, code: "UNKNOWN" });
    } finally {
      setBusy(false);
    }
  }

  const heading = (part: keyof typeof weights) => `${t(`parts.${part}`)} (${weights[part]})`;
  const numeric = "tabular-nums md:text-end";
  // From 768px the table can be wider than its panel: the name and the total stay in view while the scores scroll between them.
  const firstColumn = "md:sticky md:start-0 md:z-10 md:border-e";
  const lastColumn = "md:sticky md:end-0 md:z-10 md:border-s";

  return (
    <form onSubmit={save} className="space-y-5" aria-busy={busy} noValidate>
      <p className="text-sm text-muted-foreground">{t("scoresHint", { planned: rules.plannedSessions, weight: weights.ATTENDANCE })}</p>
      <SaveStatus outcome={outcome} />
      <Table
        stackOnMobile
        labelsAbove
        data-testid="scores-table"
        className="max-md:[&_tr]:grid max-md:[&_tr]:grid-cols-2 max-md:[&_tr]:items-end max-md:[&_tr]:gap-x-3 min-[360px]:max-md:[&_tr]:grid-cols-3"
      >
        <TableCaption className="sr-only">{t("tabs.grades")}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead className={cn(firstColumn, "bg-secondary")}>{t("student")}</TableHead>
            {weights.ATTENDANCE > 0 ? <TableHead className="whitespace-normal md:text-end">{heading("ATTENDANCE")}</TableHead> : null}
            {parts.map((part) => (
              <TableHead key={part} className="whitespace-normal md:px-1.5">
                {heading(part)}
              </TableHead>
            ))}
            <TableHead className="whitespace-normal md:text-end">{t("deduction")}</TableHead>
            <TableHead className={cn(lastColumn, "bg-secondary whitespace-normal md:text-end")}>{t("total")} (100)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {students.map((student) => {
            const scores: Scores = {};
            for (const part of parts) {
              const points = parsePoints(textOf(student, part), weights[part]);
              if (points !== null) scores[part] = points;
            }
            const result = studentResult(sessions.map((session) => student.marks[session.id]), scores, rules);
            const noFinal = result.standing === "NO_FINAL";
            return (
              <TableRow key={student.id} data-testid="scores-row">
                <TableCell className={cn(firstColumn, "font-medium max-md:col-span-full md:bg-card")}>
                  <span className="[overflow-wrap:anywhere]">{student.name}</span>
                  <span className="block font-mono text-xs font-normal whitespace-nowrap text-muted-foreground">{student.systemStudentId}</span>
                  <StandingBadge standing={result.standing} />
                </TableCell>
                {weights.ATTENDANCE > 0 ? (
                  <TableCell label={heading("ATTENDANCE")} className={cn(numeric, "max-md:self-start")} data-testid="attendance-score">
                    {result.attendanceScore ?? "—"}
                  </TableCell>
                ) : null}
                {parts.map((part) => {
                  const text = textOf(student, part);
                  const invalid = isWrong(text, part);
                  const modified = fieldKey(student.id, part) in drafts;
                  return (
                    <TableCell key={part} label={heading(part)} className="md:px-1.5">
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        value={text}
                        disabled={part === "FINAL" && noFinal}
                        aria-label={`${student.name}, ${heading(part)}`}
                        aria-invalid={invalid || undefined}
                        onChange={(event) => type(student, part, event.target.value)}
                        className={cn("tabular-nums md:w-18", modified && !invalid && "border-amber-500/75 bg-amber-50/75")}
                      />
                    </TableCell>
                  );
                })}
                <TableCell label={t("deduction")} className={numeric}>
                  {result.deduction > 0 ? `−${result.deduction}` : "—"}
                </TableCell>
                <TableCell label={`${t("total")} (100)`} className={cn(numeric, lastColumn, "text-base font-semibold md:bg-card")} data-testid="total">
                  {result.total}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {wrong ? (
        <p role="alert" className="text-sm font-medium text-destructive" data-testid="scores-wrong">
          {t("scoreWrong")}
        </p>
      ) : null}
      <FormActions submitLabel={busy ? t("saving") : t("save")} disabled={busy || wrong || !dirty} dirty={dirty} backHref={backHref} backLabel={backLabel} submitTestId="save-scores" floatWhenDirty />
    </form>
  );
}
