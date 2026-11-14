"use client";

import { useId } from "react";
import { AlertCircle, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { COURSE_POSTER_KEYS, toPosterKey, type CoursePosterKey } from "../course-poster-keys";
import { CoursePoster } from "./course-poster";

/** How wide the large preview is drawn: up to 448px, and a little under the screen width when that is narrower. */
const PREVIEW_SIZES = "(min-width: 520px) 448px, 90vw";

interface CoursePosterPickerProps {
  /** The chosen poster, or null for "Automatic" (the neutral design picked from the course code). */
  value: CoursePosterKey | null;
  onChange: (next: CoursePosterKey | null) => void;
  /** The course code, which decides what the Automatic option and its preview look like. */
  courseCode: string;
  /** The radio group's name. Give each picker on a page its own; the default is unique per instance. */
  name?: string;
  disabled?: boolean;
  /** A validation message for this field, already translated. Shown under the options and read out with the group. */
  error?: string | undefined;
}

/**
 * A visual picker for a course's poster: "Automatic" plus the 12 posters, and a larger preview of the current
 * choice. It is a plain controlled component: it keeps no choice of its own, and the course form owns the value.
 *
 * Accessibility: native radio inputs in a fieldset, so Tab enters the group once and the arrow keys move
 * between the options (the browser does this). The selected option has a ring, a check mark and bold text,
 * so colour is never the only signal; the keyboard focus ring is separate and always visible. A validation
 * error is shown as text with an icon under the options, and the group is described by it (error first, then the
 * hint), the same way the other form fields do it.
 */
export function CoursePosterPicker({ value, onChange, courseCode, name, disabled = false, error }: CoursePosterPickerProps) {
  const t = useTranslations("coursePoster");
  const generatedName = useId();
  const hintId = useId();
  const errorId = useId();
  const groupName = name ?? `poster-${generatedName}`;

  const options: (CoursePosterKey | null)[] = [null, ...COURSE_POSTER_KEYS];
  const labelOf = (key: CoursePosterKey | null) => (key ? t(`options.${key}`) : t("automatic"));
  const current = toPosterKey(value);

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4" aria-describedby={error ? `${errorId} ${hintId}` : hintId}>
      <legend className="text-sm font-medium">{t("legend")}</legend>
      <p id={hintId} className="text-sm text-muted-foreground">
        {t("hint")}
      </p>

      <div className="max-w-md">
        {/* Drawn up to 28rem (448px) wide, or the width of the form on a narrow screen, so it gets its own size hint
            instead of the card's. */}
        <CoursePoster
          posterKey={current}
          courseCode={courseCode}
          sizes={PREVIEW_SIZES}
          className="rounded-2xl border border-border shadow-sm"
        />
        <p aria-live="polite" className="mt-2 text-sm text-muted-foreground" data-testid="poster-preview-caption">
          {t("preview", { name: labelOf(current) })}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {options.map((key) => {
          const selected = key === current;
          return (
            <label key={key ?? "automatic"} className="group relative block min-w-0 cursor-pointer has-[:disabled]:cursor-not-allowed">
              <input
                type="radio"
                name={groupName}
                value={key ?? ""}
                checked={selected}
                onChange={() => onChange(key)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "block overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow group-hover:shadow-md",
                  "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-60",
                  selected ? "border-primary ring-2 ring-primary" : "border-border",
                )}
              >
                <span className="relative block">
                  <CoursePoster posterKey={key} courseCode={courseCode} variant="thumb" />
                  {selected ? (
                    <span aria-hidden="true" className="absolute end-2 top-2 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground shadow">
                      <Check className="size-4" />
                    </span>
                  ) : null}
                </span>
                <span className={cn("block px-3 py-2 text-sm leading-normal [overflow-wrap:break-word]", selected ? "font-semibold" : "font-medium")}>
                  {labelOf(key)}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-destructive" data-testid="poster-error">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </fieldset>
  );
}
