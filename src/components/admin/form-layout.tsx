"use client";

import { Lightbulb, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { IconTile } from "./icon-tile";

/**
 * The parts every admin form is built from: sections with an icon and a title, a panel beside them (a preview, facts, tips) from
 * 1280px up and under them below that, and a bar with the buttons that stays in view while the form scrolls.
 */
export function FormLayout({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("grid items-start gap-5", aside && "xl:grid-cols-[minmax(0,1fr)_20rem]")}>
      <div className="min-w-0 space-y-5">{children}</div>
      {aside ? <div className="min-w-0 space-y-5 xl:sticky xl:top-24">{aside}</div> : null}
    </div>
  );
}

interface FormSectionProps {
  icon: LucideIcon;
  tone?: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** The fields sit two to a row from 640px; false leaves the layout to the content. */
  grid?: boolean;
  testId?: string;
}

export function FormSection({ icon, tone, title, description, children, grid = true, testId }: FormSectionProps) {
  return (
    <Card className="gap-5 p-5 sm:p-6" data-testid={testId}>
      <div className="flex items-start gap-3.5">
        <IconTile icon={icon} {...(tone ? { tone } : {})} />
        <div className="min-w-0 self-center">
          <h2 className="text-base leading-snug font-semibold">{title}</h2>
          {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
        </div>
      </div>
      <div className={grid ? "grid items-start gap-5 sm:grid-cols-2" : "space-y-5"}>{children}</div>
    </Card>
  );
}

/** A short list of things worth knowing, beside the form. */
export function FormTips({ items }: { items: string[] }) {
  const t = useTranslations("adminForm");
  return (
    <Card className="gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Lightbulb aria-hidden="true" className="size-4 text-warning" />
        {t("tips")}
      </h2>
      <ul className="space-y-2.5 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-border-strong" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Facts about the record being edited. */
export function FormFacts({ title, facts }: { title: string; facts: { label: string; value: ReactNode }[] }) {
  return (
    <Card className="gap-3 p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      <dl className="divide-y divide-border/70 text-sm">
        {facts.map((fact) => (
          <div key={fact.label} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
            <dt className="text-muted-foreground">{fact.label}</dt>
            <dd className="min-w-0 text-end font-medium [overflow-wrap:anywhere]">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** A yes/no setting: the name and what it means on the left, a switch on the right. It is an ordinary checkbox underneath. */
export function FormSwitch({ id, label, hint, ...input }: { id: string; label: string; hint: string } & Omit<ComponentProps<"input">, "id" | "type" | "className">) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-2xl bg-foreground/[0.03] p-4 sm:col-span-2">
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={id} className="cursor-pointer text-sm font-medium">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      </div>
      <input
        id={id}
        type="checkbox"
        aria-describedby={`${id}-hint`}
        className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-border-strong transition-colors outline-none before:absolute before:start-1 before:top-1 before:size-5 before:rounded-full before:bg-white before:shadow-sm before:transition-transform checked:bg-primary checked:before:translate-x-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 forced-colors:appearance-auto"
        {...input}
      />
    </div>
  );
}

interface FormActionsProps {
  submitLabel: string;
  disabled: boolean;
  /** Has anything been changed since the form opened? */
  dirty: boolean;
  backHref: string;
  backLabel: string;
  submitTestId?: string;
  /** On a phone, float only once something was changed: for a long list that is also read, where the bar would cover the rows. */
  floatWhenDirty?: boolean;
}

/** The form's buttons. The bar floats above the end of the screen (and above the phone's tab bar) until the form's end is reached. */
export function FormActions({ submitLabel, disabled, dirty, backHref, backLabel, submitTestId, floatWhenDirty = false }: FormActionsProps) {
  const t = useTranslations("adminForm");
  return (
    <div
      className={cn(
        "form-actions glass-bar sticky z-20 flex items-center justify-end gap-2 rounded-full border p-2 transition-shadow sm:gap-3 sm:ps-5",
        dirty && "ring-2 ring-amber-500/35",
        floatWhenDirty && !dirty && "max-md:static",
      )}
    >
      <p className="me-auto hidden items-center gap-2 text-sm text-muted-foreground sm:flex">
        <span aria-hidden="true" className={cn("size-2 rounded-full transition-colors", dirty ? "bg-amber-500 ring-4 ring-amber-500/20" : "bg-border-strong")} />
        {t(dirty ? "unsaved" : "unchanged")}
      </p>
      <Button asChild variant="outline" className="max-sm:flex-1">
        <Link href={backHref}>{backLabel}</Link>
      </Button>
      <Button type="submit" disabled={disabled} data-testid={submitTestId} className="max-sm:flex-1 sm:min-w-32">
        {submitLabel}
      </Button>
    </div>
  );
}
