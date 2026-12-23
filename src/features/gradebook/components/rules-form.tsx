"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEIGHT_KEYS, type GradingRules } from "@/domain/gradebook";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { saveRulesAction } from "../actions";
import { SaveStatus, type SaveOutcome } from "./save-status";

const LIMITS = ["plannedSessions", "absenceWarning", "lateLimit", "disciplinePoints"] as const;
type Field = (typeof WEIGHT_KEYS)[number] | (typeof LIMITS)[number];

const whole = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : Number.NaN);

/** How the section is scored: the weights (together 100) and the limits. Closed until it is needed, because the usual values are filled in. */
export function RulesForm({ sectionId, rules }: { sectionId: string; rules: GradingRules }) {
  const t = useTranslations("gradebook");
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState<Record<Field, string>>(() => {
    const { weights, ...limits } = rules;
    return Object.fromEntries(Object.entries({ ...weights, ...limits }).map(([key, value]) => [key, String(value)])) as Record<Field, string>;
  });
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome>(null);

  const sum = WEIGHT_KEYS.reduce((total, key) => total + whole(text[key]), 0);
  const complete = LIMITS.every((key) => !Number.isNaN(whole(text[key])));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const values = (keys: readonly Field[]) => Object.fromEntries(keys.map((key) => [key, whole(text[key])]));
      const response = await saveRulesAction({ sectionId, rules: { weights: values(WEIGHT_KEYS), ...values(LIMITS) } });
      setOutcome(response.ok ? { ok: true } : { ok: false, code: response.error.code });
      if (response.ok) router.refresh();
    } catch {
      setOutcome({ ok: false, code: "UNKNOWN" });
    } finally {
      setBusy(false);
    }
  }

  const field = (key: Field, label: string) => (
    <div key={key} className="space-y-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input
        id={`${id}-${key}`}
        inputMode="numeric"
        autoComplete="off"
        value={text[key]}
        aria-invalid={Number.isNaN(whole(text[key])) || undefined}
        onChange={(event) => {
          setOutcome(null);
          setText({ ...text, [key]: event.target.value });
        }}
        className="tabular-nums"
      />
    </div>
  );

  return (
    <details className="group student-card rounded-2xl border border-border/60 bg-card" data-testid="grading-rules">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
        {t("rules.title")}
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <form onSubmit={save} className="space-y-5 border-t border-border/70 p-4 sm:p-5" noValidate>
        <p className="text-sm text-muted-foreground">{t("rules.hint")}</p>
        <div className="grid grid-cols-2 items-end gap-4 sm:grid-cols-4">{WEIGHT_KEYS.map((key) => field(key, t(`parts.${key}`)))}</div>
        <p className={cn("text-sm font-medium", sum === 100 ? "text-success" : "text-destructive")} data-testid="weights-sum">
          {t("rules.sum", { sum: Number.isNaN(sum) ? "—" : sum })}
        </p>
        <div className="grid grid-cols-2 items-end gap-4 sm:grid-cols-4">{LIMITS.map((key) => field(key, t(`rules.${key}`)))}</div>
        <SaveStatus outcome={outcome} />
        <Button type="submit" disabled={busy || sum !== 100 || !complete} data-testid="save-rules">
          {busy ? t("saving") : t("rules.save")}
        </Button>
      </form>
    </details>
  );
}
