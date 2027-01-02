"use client";

import { CalendarPlus, CheckCheck, LayoutGrid, ListChecks, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { chipClass } from "@/components/admin/chip";
import { FormActions } from "@/components/admin/form-layout";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ATTENDANCE_CODES, CODE_SYMBOL, codeFromSymbol, studentResult, type AttendanceCode, type GradingRules } from "@/domain/gradebook";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { addSessionAction, removeSessionAction, saveMarksAction } from "../actions";
import type { GradebookActionResult } from "../errors";
import type { GradebookStudent, SessionDto } from "../gradebook";
import { CodeLegend } from "./code-legend";
import { CODE_STYLE } from "./code-style";
import { SaveStatus, useLeaveWarning, type SaveOutcome } from "./save-status";
import { StandingBadge } from "./standing-badge";

/** A session with its date in the reader's language, written on the server (a browser can lack Khmer month names). */
export type LabelledSession = SessionDto & { label: string };

interface AttendanceEditorProps {
  sectionId: string;
  sessions: LabelledSession[];
  students: GradebookStudent[];
  rules: GradingRules;
  /** The dates a new session may have, "YYYY-MM-DD". `max` is before `min` while the term has not started. */
  dates: { min: string; max: string };
  backHref: string;
  backLabel: string;
}

type Cells = Readonly<Record<string, AttendanceCode | null>>;
const cellKey = (sessionId: string, studentId: string) => `${sessionId} ${studentId}`;

const WIDE = "(min-width: 1024px)";
const subscribeWide = (notify: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

const dayMonth = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;

/**
 * The attendance of one section, in two views of the same data: one class at a time with big buttons (a phone in the classroom), and the
 * whole sheet, where a code is typed in a cell as in Excel. Nothing is saved until Save is pressed, and only the changed cells are sent.
 */
export function AttendanceEditor({ sectionId, sessions, students, rules, dates, backHref, backLabel }: AttendanceEditorProps) {
  const t = useTranslations("gradebook");
  const router = useRouter();

  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
  const [chosenView, setView] = useState<"day" | "sheet" | null>(null);
  const view = chosenView ?? (wide ? "sheet" : "day");

  // What was changed here and not saved yet, over what was saved from here, over what the page arrived with.
  const [drafts, setDrafts] = useState<Cells>({});
  const [saved, setSaved] = useState<Cells>({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [newDate, setNewDate] = useState(dates.max);
  const [removing, setRemoving] = useState(false);

  const savedCode = (student: GradebookStudent, sessionId: string): AttendanceCode | null => {
    const key = cellKey(sessionId, student.id);
    return key in saved ? saved[key]! : (student.marks[sessionId] ?? null);
  };
  const codeOf = (student: GradebookStudent, sessionId: string): AttendanceCode | null => {
    const key = cellKey(sessionId, student.id);
    return key in drafts ? drafts[key]! : savedCode(student, sessionId);
  };
  const dirty = Object.keys(drafts).length > 0;
  useLeaveWarning(dirty);

  function setCode(changes: readonly { student: GradebookStudent; sessionId: string; code: AttendanceCode | null }[]) {
    setOutcome(null);
    setDrafts((current) => {
      const next = { ...current };
      for (const { student, sessionId, code } of changes) {
        const key = cellKey(sessionId, student.id);
        // Changed back to what is saved: nothing to save.
        if (code === savedCode(student, sessionId)) delete next[key];
        else next[key] = code;
      }
      return next;
    });
  }

  async function run<T>(work: () => Promise<GradebookActionResult<T>>, done: (data: T) => void) {
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const response = await work();
      if (response.ok) {
        done(response.data);
        router.refresh();
      } else setOutcome({ ok: false, code: response.error.code });
    } catch {
      setOutcome({ ok: false, code: "UNKNOWN" });
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    const sent = drafts;
    const changes = Object.entries(sent).map(([key, code]) => {
      const [sessionId, studentId] = key.split(" ");
      return { sessionId, studentId, code };
    });
    void run(() => saveMarksAction({ sectionId, changes }), () => {
      setSaved((current) => ({ ...current, ...sent }));
      setDrafts({});
      setOutcome({ ok: true });
    });
  }

  const addSession = () => run(() => addSessionAction({ sectionId, date: newDate }), (session) => setSelected(session.id));

  const current = sessions.find((session) => session.id === selected) ?? sessions.at(-1) ?? null;
  const removeCurrent = () =>
    current &&
    run(() => removeSessionAction({ sectionId, sessionId: current.id }), () => {
      setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith(`${current.id} `))));
      setSelected(null);
    }).finally(() => setRemoving(false));

  const nameOf = (session: LabelledSession) => (session.slot === 1 ? session.label : t("sessionOfDay", { date: session.label, slot: session.slot }));
  const resultOf = (student: GradebookStudent) => studentResult(sessions.map((session) => codeOf(student, session.id)), {}, rules);

  /** Enter and the arrow keys move between cells, as in a spreadsheet. */
  function moveInSheet(event: KeyboardEvent<HTMLInputElement>, row: number, column: number) {
    const step = { Enter: [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const target = event.currentTarget.closest("table")?.querySelector<HTMLInputElement>(`[data-cell="${row + step[0]!}-${column + step[1]!}"]`);
    target?.focus();
    target?.select();
  }

  const canAdd = dates.min <= dates.max;
  const markedNow = current ? students.filter((student) => codeOf(student, current.id) !== null).length : 0;

  return (
    <form onSubmit={save} className="space-y-5" aria-busy={busy}>
      <div className="student-card space-y-4 rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-40 space-y-1.5 sm:max-w-56">
            <Label htmlFor="session-date">{t("newSession")}</Label>
            <Input id="session-date" type="date" value={canAdd ? newDate : ""} min={dates.min} max={dates.max} disabled={!canAdd} onChange={(event) => setNewDate(event.target.value)} />
          </div>
          <Button type="button" variant="outline" disabled={busy || !canAdd || !newDate} onClick={addSession} data-testid="add-session">
            <CalendarPlus aria-hidden="true" />
            {t("addSession")}
          </Button>
          <div role="group" aria-label={t("view.label")} className="flex flex-wrap gap-2 sm:ms-auto">
            {(["day", "sheet"] as const).map((key) => {
              const Icon = key === "day" ? ListChecks : LayoutGrid;
              return (
                <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={cn(chipClass(view === key), "max-sm:px-3")} data-testid={`view-${key}`}>
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`view.${key}`)}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{canAdd ? t("newSessionHint") : t("termNotStarted")}</p>
        <CodeLegend />
      </div>

      <SaveStatus outcome={outcome} />

      {!current ? (
        <p className="student-card rounded-2xl border border-border/60 bg-card px-4 py-10 text-center text-muted-foreground" data-testid="no-sessions">
          {t("noSessions")}
        </p>
      ) : view === "day" ? (
        <section aria-label={t("view.day")} className="student-card rounded-2xl border border-border/60 bg-card" data-testid="day-view">
          <div className="flex flex-wrap items-end gap-3 border-b border-border/70 p-4 sm:p-5">
            <div className="min-w-0 flex-1 basis-52 space-y-1.5 sm:max-w-72">
              <Label htmlFor="session">{t("session")}</Label>
              <Select id="session" value={current.id} onChange={(event) => setSelected(event.target.value)}>
                {[...sessions].reverse().map((session) => (
                  <option key={session.id} value={session.id}>
                    {nameOf(session)}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={markedNow === students.length}
              onClick={() => setCode(students.filter((student) => codeOf(student, current.id) === null).map((student) => ({ student, sessionId: current.id, code: "PRESENT" })))}
              data-testid="rest-present"
            >
              <CheckCheck aria-hidden="true" />
              {t("restPresent")}
            </Button>
            <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t("removeSession")} title={t("removeSession")} onClick={() => setRemoving(true)} data-testid="remove-session">
              <Trash2 aria-hidden="true" />
            </Button>
            <div className="w-full space-y-1.5">
              <p className="text-sm text-muted-foreground tabular-nums" data-testid="marked-count">
                {t("markedCount", { marked: markedNow, total: students.length })}
              </p>
              {students.length > 0 ? (
                <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-300", markedNow === students.length ? "bg-success" : "bg-primary")}
                    style={{ width: `${Math.round((markedNow / students.length) * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
          </div>
          <ul className="divide-y divide-border/70">
            {students.map((student) => {
              const code = codeOf(student, current.id);
              return (
                <li key={student.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3 transition-colors hover:bg-white/60 sm:px-5" data-testid="day-row">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium [overflow-wrap:anywhere]">
                      {student.name} <StandingBadge standing={resultOf(student).standing} />
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">{student.systemStudentId}</p>
                  </div>
                  <div role="group" aria-label={student.name} className="grid w-full max-w-80 grid-cols-6 gap-1 sm:w-80 sm:gap-1.5">
                    {ATTENDANCE_CODES.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={code === option}
                        aria-label={t(`codes.${option}`)}
                        title={t(`codes.${option}`)}
                        // Pressing the chosen one again empties the cell.
                        onClick={() => setCode([{ student, sessionId: current.id, code: code === option ? null : option }])}
                        className={cn(
                          "min-h-11 rounded-xl border text-sm font-semibold outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-95",
                          code === option ? cn(CODE_STYLE[option], "border-current shadow-sm") : "border-border bg-white text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        {CODE_SYMBOL[option]}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <section aria-label={t("view.sheet")} className="space-y-2" data-testid="sheet-view">
          <p className="text-sm text-muted-foreground">{t("sheetHint")}</p>
          <div className="student-card overflow-x-auto rounded-2xl border border-border/60 bg-card">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <caption className="sr-only">{t("view.sheet")}</caption>
              <thead className="bg-secondary text-secondary-foreground">
                <tr>
                  <th scope="col" className="sticky start-0 z-10 min-w-36 border-e border-b bg-secondary px-3 py-2 text-start font-medium sm:min-w-52">
                    {t("student")}
                  </th>
                  {sessions.map((session) => (
                    <th key={session.id} scope="col" title={nameOf(session)} className="border-b px-0.5 py-2 text-center text-xs font-medium tabular-nums">
                      <span className="sr-only">{nameOf(session)}</span>
                      <span aria-hidden="true">
                        {dayMonth(session.date)}
                        {session.slot > 1 ? <span className="block text-[0.65rem] text-muted-foreground">({session.slot})</span> : null}
                      </span>
                    </th>
                  ))}
                  {ATTENDANCE_CODES.map((code, index) => (
                    <th key={code} scope="col" title={t(`codes.${code}`)} className={cn("w-9 border-b px-1 py-2 text-center font-semibold", index === 0 && "border-s")}>
                      <span className="sr-only">{t("totalOf", { code: t(`codes.${code}`) })}</span>
                      <span aria-hidden="true">{CODE_SYMBOL[code]}</span>
                    </th>
                  ))}
                  <th scope="col" className="border-b px-3 py-2 text-end font-medium">
                    %<span className="sr-only"> {t("attendanceRate")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((student, row) => {
                  const result = resultOf(student);
                  return (
                    <tr key={student.id} data-testid="sheet-row">
                      <th scope="row" className="sticky start-0 z-10 border-e border-b border-border/70 bg-card px-3 py-1.5 text-start font-medium">
                        <span className="[overflow-wrap:anywhere]">{student.name}</span>
                        {result.standing !== "OK" ? (
                          <span className="block">
                            <StandingBadge standing={result.standing} />
                          </span>
                        ) : null}
                      </th>
                      {sessions.map((session, column) => {
                        const code = codeOf(student, session.id);
                        return (
                          <td key={session.id} className="border-b border-border/70 p-0.5 text-center">
                            <input
                              data-cell={`${row}-${column}`}
                              aria-label={`${student.name}, ${nameOf(session)}`}
                              value={code ? CODE_SYMBOL[code] : ""}
                              autoComplete="off"
                              autoCapitalize="characters"
                              onFocus={(event) => event.currentTarget.select()}
                              onKeyDown={(event) => moveInSheet(event, row, column)}
                              onChange={(event) => {
                                // The newest character replaces the old one; anything that is not a code is ignored.
                                const typed = event.target.value.trim();
                                const next = typed === "" ? null : codeFromSymbol(typed.slice(-1));
                                if (typed === "" || next) setCode([{ student, sessionId: session.id, code: next }]);
                              }}
                              className={cn("size-9 rounded-lg border text-center text-base font-semibold uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm", code ? CODE_STYLE[code] : "border-border bg-white")}
                            />
                          </td>
                        );
                      })}
                      {ATTENDANCE_CODES.map((code, index) => (
                        <td key={code} className={cn("border-b border-border/70 px-1 text-center tabular-nums", index === 0 && "border-s", result.counts[code] === 0 && "text-muted-foreground")}>
                          {result.counts[code]}
                        </td>
                      ))}
                      <td className="border-b border-border/70 px-3 text-end font-medium tabular-nums" data-testid="sheet-percent">
                        {result.attendancePercent === null ? "—" : `${result.attendancePercent}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="text-sm text-muted-foreground">{t("standingRule", { absences: rules.absenceWarning, lates: rules.lateLimit })}</p>

      <FormActions submitLabel={busy ? t("saving") : t("save")} disabled={busy || !dirty} dirty={dirty} backHref={backHref} backLabel={backLabel} submitTestId="save-attendance" floatWhenDirty />

      <Dialog open={removing && current !== null} onClose={() => setRemoving(false)} dismissible={!busy} title={t("removeSession")} description={current ? t("removeSessionConfirm", { date: nameOf(current) }) : undefined} closeLabel={t("close")}>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setRemoving(false)}>
            {t("keep")}
          </Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={removeCurrent} data-testid="remove-session-yes">
            {t("removeSessionYes")}
          </Button>
        </div>
      </Dialog>
    </form>
  );
}
