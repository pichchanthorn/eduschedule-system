"use client";

import { useSyncExternalStore } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { cn } from "@/lib/utils";

interface TermTimelineProps {
  /** "YYYY-MM-DD", or empty while it has not been chosen. */
  startDate: string | undefined;
  endDate: string | undefined;
  /** Cambodia time as the field holds it, "YYYY-MM-DDTHH:mm", or empty. */
  registrationOpensAt: string | undefined;
  registrationClosesAt: string | undefined;
}

const never = () => () => undefined;

/** The four dates of a term in the order they happen, as they are typed. A date that has not been chosen yet comes last. */
export function TermTimeline({ startDate, endDate, registrationOpensAt, registrationClosesAt }: TermTimelineProps) {
  const t = useTranslations("terms");
  const locale = useLocale();
  const format = useFormatter();
  // The dates appear once the page runs in the browser: a browser without Khmer month names would write them differently from the server.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);

  // The typed text has no zone. It is read as UTC and shown as UTC, so what is shown is exactly what was typed.
  const show = (value: string, withTime: boolean): string | null => {
    const date = new Date(`${value}${withTime ? "" : "T00:00"}Z`);
    if (Number.isNaN(date.getTime())) return null;
    return format.dateTime(date, withTime ? { ...cambodiaMomentFormat(locale), timeZone: "UTC" } : { dateStyle: "medium", timeZone: "UTC" });
  };
  const steps = [
    { key: "opens", at: registrationOpensAt ?? "", withTime: true, dot: "bg-success" },
    { key: "closes", at: registrationClosesAt ?? "", withTime: true, dot: "bg-destructive" },
    { key: "starts", at: startDate ?? "", withTime: false, dot: "bg-primary" },
    { key: "ends", at: endDate ?? "", withTime: false, dot: "bg-primary" },
  ] as const;
  // The texts sort in date order because they start with the year.
  const ordered = [...steps].sort((a, b) => (a.at || "9999").localeCompare(b.at || "9999"));

  return (
    <Card className="gap-4 p-5" data-testid="term-timeline">
      <h2 className="text-sm font-semibold">{t("timeline.title")}</h2>
      <ol>
        {ordered.map((step, index) => {
          const shown = inBrowser && step.at ? show(step.at, step.withTime) : null;
          return (
            <li key={step.key} className="relative flex gap-3.5 pb-4 last:pb-0">
              {index < ordered.length - 1 ? <span aria-hidden="true" className="absolute start-[5px] top-4 bottom-0 w-0.5 bg-border" /> : null}
              <span aria-hidden="true" className={cn("relative mt-1 size-3 shrink-0 rounded-full border-2 border-white shadow-sm", shown ? step.dot : "bg-border-strong")} />
              <div className="min-w-0 text-sm">
                <p className="font-medium">{t(`timeline.${step.key}`)}</p>
                <p className="text-muted-foreground">{shown || (step.at ? "\u00a0" : t("timeline.notChosen"))}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
