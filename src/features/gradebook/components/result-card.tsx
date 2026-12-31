import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import { ATTENDANCE_CODES, CODE_SYMBOL, ongoingWeight, SCORE_COMPONENTS } from "@/domain/gradebook";
import { CourseCode } from "@/features/catalog/components/course-code";
import { SectionChip } from "@/features/registration/components/section-chip";
import { cn } from "@/lib/utils";
import type { MyResult } from "../gradebook";
import { CODE_STYLE } from "./code-style";
import { StandingBadge } from "./standing-badge";

/** One class of the signed-in student: how often they came, their scores so far, and the mark of each class session. Read-only. */
export function ResultCard({ entry, locale, day }: { entry: MyResult; locale: string; day: (date: string) => string }) {
  const t = useTranslations("gradebook");
  const { section, rules, marks, scores, result } = entry;
  const { weights } = rules;
  const nothingYet = marks.length === 0 && Object.keys(scores).length === 0;
  const before = SCORE_COMPONENTS.filter((part) => part !== "FINAL" && weights[part] > 0);

  const lines: { label: string; value: number | null; max: number; strong?: boolean }[] = [
    ...(weights.ATTENDANCE > 0 ? [{ label: t("parts.ATTENDANCE"), value: result.attendanceScore, max: weights.ATTENDANCE }] : []),
    ...before.map((part) => ({ label: t(`parts.${part}`), value: scores[part] ?? null, max: weights[part] })),
    { label: t("ongoing"), value: result.ongoing, max: ongoingWeight(weights), strong: true },
    ...(weights.FINAL > 0 ? [{ label: t("parts.FINAL"), value: result.final, max: weights.FINAL }] : []),
  ];

  return (
    <article className="student-card rounded-2xl border border-border/60 bg-card" data-testid="result-card">
      <header className="flex flex-wrap items-start justify-between gap-2 p-5 pb-4">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
            <CourseCode code={section.course.code} /> <SectionChip code={section.sectionCode} />
            <span className="mt-1.5 block font-normal text-muted-foreground">{localizedTitle(section.course.titleEn, section.course.titleKm, locale)}</span>
          </h2>
          <p className="text-sm text-muted-foreground">{localizedTitle(section.term.nameEn, section.term.nameKm, locale)}</p>
        </div>
        <StandingBadge standing={result.standing} />
      </header>

      {nothingYet ? (
        <p className="border-t border-border/70 px-5 py-6 text-sm text-muted-foreground">{t("mine.nothingYet")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 px-5 pb-4">
            <div className="space-y-2 rounded-2xl bg-tone-3 p-4">
              <div>
                <dt className="text-sm">{t("attendanceRate")}</dt>
                <dd className="text-2xl font-semibold tabular-nums" data-testid="my-attendance">
                  {result.attendancePercent === null ? "—" : `${result.attendancePercent}%`}
                </dd>
              </div>
              {result.attendancePercent !== null ? (
                <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-black/10">
                  <div className="h-full rounded-full bg-foreground/75 transition-[width] duration-300" style={{ width: `${Math.min(100, Math.max(0, result.attendancePercent))}%` }} />
                </div>
              ) : null}
            </div>
            <div className="space-y-2 rounded-2xl bg-tone-1 p-4">
              <div>
                <dt className="text-sm">{t("mine.totalSoFar")}</dt>
                <dd className="text-2xl font-semibold tabular-nums" data-testid="my-total">
                  {result.total} <span className="text-base font-normal text-muted-foreground">/ 100</span>
                </dd>
              </div>
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-black/10">
                <div className="h-full rounded-full bg-foreground/75 transition-[width] duration-300" style={{ width: `${Math.min(100, Math.max(0, result.total))}%` }} />
              </div>
            </div>
          </dl>

          {result.standing === "NO_FINAL" || result.standing === "AT_RISK" ? (
            <p className="px-5 pb-4 text-sm text-muted-foreground">{t("standingRule", { absences: rules.absenceWarning, lates: rules.lateLimit })}</p>
          ) : null}

          <dl className="border-t border-border/70 px-5 py-3 text-sm" data-testid="my-scores">
            {lines.map(({ label, value, max, strong }) => (
              <div key={label} className={cn("flex items-baseline justify-between gap-4 py-1.5", strong && "font-semibold")}>
                <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
                <dd className="tabular-nums">
                  {value ?? "—"} <span className="font-normal text-muted-foreground">/ {max}</span>
                </dd>
              </div>
            ))}
            {result.deduction > 0 ? (
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-destructive">
                <dt>{t("deductionFor", { count: result.counts.DISCIPLINE })}</dt>
                <dd className="font-medium tabular-nums">−{result.deduction}</dd>
              </div>
            ) : null}
          </dl>

          {marks.length > 0 ? (
            <details className="group border-t border-border/70">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-b-2xl px-5 py-3 text-sm transition-colors outline-none hover:bg-white/60 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-medium">{t("mine.sessions")}</span>
                  {ATTENDANCE_CODES.filter((code) => result.counts[code] > 0).map((code) => (
                    <span key={code} className={cn("rounded-md border px-1.5 text-xs font-semibold tabular-nums", CODE_STYLE[code])}>
                      {t(`codes.${code}`)}: {result.counts[code]}
                    </span>
                  ))}
                </span>
                <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <ul className="divide-y divide-border/70 px-5 pb-3 text-sm" data-testid="my-marks">
                {marks.map((mark) => (
                  <li key={mark.id} className="flex items-center justify-between gap-4 py-2">
                    <span>{mark.slot === 1 ? day(mark.date) : t("sessionOfDay", { date: day(mark.date), slot: mark.slot })}</span>
                    <span className="flex items-center gap-2">
                      {t(`codes.${mark.code}`)}
                      <span aria-hidden="true" className={cn("grid size-6 place-items-center rounded-md border text-xs font-semibold", CODE_STYLE[mark.code])}>
                        {CODE_SYMBOL[mark.code]}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </article>
  );
}
