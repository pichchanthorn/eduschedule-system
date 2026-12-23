"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, CheckCircle2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useErrorText } from "@/features/students/components/use-error-text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { checkRegistrationAction, registerForSectionAction } from "../actions";
import type { RegistrationErrorCode, ScheduleConflictInfo } from "../errors";

/** Where the student is: nothing pressed yet, checked with nothing in the way, or registered. */
type Phase = "chosen" | "checked" | "registered";
type Refusal = { code: RegistrationErrorCode; conflict?: ScheduleConflictInfo | undefined };

interface RegisterStepsProps {
  sectionId: string;
  termId: string;
  /** What the student chose, for the first step: the course code and section, and when it meets. */
  summary: ReactNode;
  /**
   * Whether the page found the section open for this student when it was drawn. It only decides whether the
   * steps are shown; the server actions re-check everything (who the student is, the window, the seats, both
   * duplicate rules and the schedule), so a stale page can never register anyone wrongly.
   */
  canRegister: boolean;
}

/** Failures that say nothing about the section: the same step can simply be tried again. */
const isPassing = (code: RegistrationErrorCode) => code === "BUSY" || code === "UNKNOWN";

/**
 * Registration for the signed-in student in three visible steps: the class they chose, the check (seats, dates
 * and clashes with their timetable), and the confirmation. Only the last one writes anything.
 *
 * The client sends only `{ sectionId }`. Who is registering, and every rule, is decided by the server
 * actions from the session, so nothing here can name a student, a role, a registrar or a source. The check is
 * a preview: confirming applies every rule again.
 *
 * Keep this component mounted when the section is not open: after a successful registration the page is
 * refreshed and no longer offers the steps, and the confirmation below must survive that refresh.
 */
export function RegisterSteps({ sectionId, termId, summary, canRegister }: RegisterStepsProps) {
  const t = useTranslations("sectionDetail.register");
  const errorText = useErrorText();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("chosen");
  const [busy, setBusy] = useState<"check" | "confirm" | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // A ref, not just state: two clicks in the same tick both see the same `busy`, but never the same ref value.
  const inFlight = useRef(false);
  const areaRef = useRef<HTMLDivElement>(null);

  // A disabled button loses the keyboard focus, and after the refresh the button may be gone altogether:
  // move the focus to the result, so a keyboard or screen-reader user is not sent back to the top.
  useEffect(() => {
    if (phase !== "chosen" || refusal) areaRef.current?.focus({ preventScroll: true });
  }, [phase, refusal]);

  async function run(step: "check" | "confirm") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(step);
    setRefusal(null);
    let refused: Refusal | null = null;
    try {
      const response = await (step === "check" ? checkRegistrationAction : registerForSectionAction)({ sectionId });
      if (!response.ok) refused = { code: response.error.code, conflict: response.error.conflict };
    } catch {
      // The request itself failed (offline, server restarting): nothing is known about the registration.
      refused = { code: "UNKNOWN" };
    }
    // VALIDATION cannot come from a page that sends a real section id; if it ever did, "check the highlighted
    // fields" would point at nothing, so it reads as a general failure.
    if (refused?.code === "VALIDATION") refused = { code: "UNKNOWN" };
    setRefusal(refused);
    if (!refused) setPhase(step === "check" ? "checked" : "registered");
    // A rule refused it (the last seat went, another class was added meanwhile): the check no longer holds.
    else if (!isPassing(refused.code)) setPhase("chosen");
    inFlight.current = false;
    setBusy(null);
    // Success, or the section changed under the student (full, closed, already registered): either way, show
    // how things are now. Refreshing keeps this component's state, so the messages below stay.
    if (step === "confirm" || refused) router.refresh();
  }

  const registered = phase === "registered";
  const checked = phase !== "chosen";
  const error = refusal ? (
    <Alert variant="destructive" data-testid="register-error" data-code={refusal.code}>
      <AlertCircle aria-hidden="true" />
      <AlertDescription>{errorText(refusal.code, refusal.conflict)}</AlertDescription>
    </Alert>
  ) : null;

  return (
    <div ref={areaRef} tabIndex={-1} aria-busy={busy !== null} className="space-y-4 outline-none" data-testid="register-area">
      {/* Always in the page, so a screen reader is already listening when the text appears. */}
      <div role="status" data-testid="register-status">
        {registered ? (
          <p className="flex items-start gap-3 rounded-2xl border border-success/30 bg-green-50 p-4 text-success">
            <CheckCircle2 aria-hidden="true" className="size-7 shrink-0" />
            <span className="min-w-0 font-semibold">{t("success")}</span>
          </p>
        ) : null}
      </div>

      {canRegister || registered ? (
        <ol aria-label={t("stepsLabel")} className="space-y-0" data-testid="register-steps">
          <Step number={1} state="done" title={t("steps.choose")} stateText={t("state.done")}>
            {summary}
          </Step>
          <Step
            number={2}
            state={checked ? "done" : refusal && !isPassing(refusal.code) ? "problem" : "current"}
            title={t("steps.check")}
            stateText={t(checked ? "state.done" : refusal && !isPassing(refusal.code) ? "state.problem" : "state.current")}
          >
            {checked ? (
              <p data-testid="register-checked">{t("noConflict")}</p>
            ) : (
              <>
                {refusal ? null : <p>{t("checkHint")}</p>}
                {error}
                {refusal && !isPassing(refusal.code) ? (
                  <Button asChild className="w-full">
                    <Link href={`/sections?term=${encodeURIComponent(termId)}`} data-testid="register-choose-other">
                      {t("chooseOther")}
                    </Link>
                  </Button>
                ) : null}
                <Button type="button" onClick={() => run("check")} disabled={busy !== null} variant={refusal ? "outline" : "default"} className="w-full" data-testid="register-button">
                  {busy === "check" ? t("checking") : refusal ? t("checkAgain") : t("button")}
                </Button>
              </>
            )}
          </Step>
          <Step
            number={3}
            state={registered ? "done" : checked ? "current" : "upcoming"}
            title={t("steps.confirm")}
            stateText={t(registered ? "state.done" : checked ? "state.current" : "state.upcoming")}
            last
          >
            {phase === "checked" ? (
              <>
                {refusal ? null : <p>{t("confirmHint")}</p>}
                {error}
                <Button type="button" onClick={() => run("confirm")} disabled={busy !== null} className="w-full" data-testid="register-confirm">
                  {busy === "confirm" ? t("busy") : t("confirm")}
                </Button>
              </>
            ) : null}
          </Step>
        </ol>
      ) : (
        // The section stopped being open while the student was here: the steps are gone, the reason stays.
        error
      )}

      {registered ? (
        <div className="grid gap-2">
          <Button asChild className="w-full">
            <Link href={`/timetable?term=${encodeURIComponent(termId)}`} data-testid="register-see-timetable">
              {t("seeTimetable")}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link href={`/sections?term=${encodeURIComponent(termId)}`}>{t("chooseMore")}</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type StepState = "done" | "current" | "problem" | "upcoming";

const MARK: Record<StepState, string> = {
  done: "border-success bg-success text-white",
  current: "border-primary bg-primary text-primary-foreground",
  problem: "border-destructive bg-destructive text-white",
  upcoming: "border-border-strong bg-white text-muted-foreground",
};

/** One step: its mark (a number, a tick or a cross), its title, and what there is to read or press in it. */
function Step({ number, state, title, stateText, last = false, children }: { number: number; state: StepState; title: string; stateText: string; last?: boolean; children?: ReactNode }) {
  return (
    <li className={cn("relative flex gap-3", !last && "pb-5")} aria-current={state === "current" ? "step" : undefined} data-testid={`register-step-${number}`} data-state={state}>
      {last ? null : <span aria-hidden="true" className={cn("absolute top-8 bottom-0 start-[0.9375rem] w-0.5", state === "done" ? "bg-success" : "bg-border-strong")} />}
      <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold", MARK[state])}>
        {state === "done" ? <Check className="size-4" /> : state === "problem" ? <X className="size-4" /> : number}
      </span>
      <div className="min-w-0 flex-1 space-y-3 pt-0.5">
        <h3 className={cn("font-semibold", state === "upcoming" && "font-medium text-muted-foreground")}>
          {title}
          <span className="sr-only"> ({stateText})</span>
        </h3>
        {children ? <div className="space-y-3 text-sm text-muted-foreground">{children}</div> : null}
      </div>
    </li>
  );
}
