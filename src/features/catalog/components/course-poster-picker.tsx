"use client";

import { useId, useRef, useState, type ChangeEvent } from "react";
import { AlertCircle, Check, Loader2, Upload, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { COURSE_POSTER_KEYS, type CoursePosterKey } from "../course-poster-keys";
import { AUTOMATIC, type PosterChoice } from "../poster-choice";
import { checkPosterFile, uploadPosterFile, type PosterUploadFailure } from "../poster-upload/client";
import {
  POSTER_ACCEPT_ATTRIBUTE,
  POSTER_MAX_UPLOAD_BYTES,
  POSTER_MIN_HEIGHT,
  POSTER_MIN_WIDTH,
} from "../poster-upload/limits";
import { CoursePoster } from "./course-poster";

/** How wide the large preview is drawn: up to 448px, and a little under the screen width when that is narrower. */
const PREVIEW_SIZES = "(min-width: 520px) 448px, 90vw";

/** The numbers the upload hint and some error messages quote, taken from the same limits the server uses. */
const LIMIT_TEXT = {
  maxMb: POSTER_MAX_UPLOAD_BYTES / (1024 * 1024),
  minWidth: POSTER_MIN_WIDTH,
  minHeight: POSTER_MIN_HEIGHT,
};

interface CoursePosterPickerProps {
  /** The current choice: a built-in poster (or Automatic), or an uploaded picture. */
  value: PosterChoice;
  onChange: (next: PosterChoice) => void;
  /**
   * The uploaded picture offered as the "Custom poster" option: the one the course already has, or the one just
   * uploaded. Null when there is none. Kept by the form, so it survives choosing a built-in poster and choosing back.
   */
  uploadId: string | null;
  /** A new picture was uploaded. The form keeps its id and selects it. Nothing is saved to the course yet. */
  onUploaded: (uploadId: string) => void;
  /** True when an upload made in this form has not been saved yet. Only then is "Cancel new image" offered. */
  canCancel: boolean;
  /** "Cancel new image": the form puts the previous poster back and discards the unsaved upload. */
  onCancelUpload: () => void;
  /** True while a picture is being sent, so the form can hold its Save button until it is done. */
  onUploadingChange?: ((uploading: boolean) => void) | undefined;
  /** The course code, which decides what the Automatic option and its preview look like. */
  courseCode: string;
  /** The radio group's name. Give each picker on a page its own; the default is unique per instance. */
  name?: string;
  disabled?: boolean;
  /** A validation message for this field, already translated. Shown under the options and read out with the group. */
  error?: string | undefined;
}

/**
 * One option in the poster grid: a native radio (so the keyboard works the way it does everywhere) drawn as a card.
 * The chosen card has a ring, a check mark and bold text, so colour is never the only signal.
 */
function PosterTile({
  groupName,
  value,
  label,
  selected,
  onSelect,
  children,
}: {
  groupName: string;
  value: string;
  label: string;
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <label className="group relative block min-w-0 cursor-pointer has-[:disabled]:cursor-not-allowed">
      <input type="radio" name={groupName} value={value} checked={selected} onChange={onSelect} className="peer sr-only" />
      <span
        className={cn(
          "block overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow group-hover:shadow-md",
          "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-60",
          selected ? "border-primary ring-2 ring-primary" : "border-border",
        )}
      >
        <span className="relative block">
          {children}
          {selected ? (
            <span aria-hidden="true" className="absolute end-2 top-2 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground shadow">
              <Check className="size-4" />
            </span>
          ) : null}
        </span>
        <span className={cn("block px-3 py-2 text-sm leading-normal [overflow-wrap:break-word]", selected ? "font-semibold" : "font-medium")}>
          {label}
        </span>
      </span>
    </label>
  );
}

/**
 * A visual picker for a course's poster, with three ways to choose:
 *  1. Automatic: the neutral design picked from the course code;
 *  2. one of the 12 built-in posters;
 *  3. the administrator's own picture: "Upload custom poster" sends the file to the server, which checks and converts
 *     it, and then offers it as a "Custom poster" option.
 * A larger preview shows the current choice, using the same picture students will see.
 *
 * It is a plain controlled component: the course form owns the choice and the uploaded picture's id. Uploading a
 * picture does not save anything to the course; the course form's Save does that. A failed upload changes nothing,
 * so the previous choice stays.
 *
 * Accessibility: native radio inputs in a fieldset, so Tab enters the group once and the arrow keys move between the
 * options (the browser does this). The file chooser is a real button. Upload progress and results are announced
 * through a status line, and a failure through an alert. A validation error is shown as text with an icon under the
 * options, and the group is described by it (error first, then the hint), the same way the other form fields do it.
 */
export function CoursePosterPicker({
  value,
  onChange,
  uploadId,
  onUploaded,
  canCancel,
  onCancelUpload,
  onUploadingChange,
  courseCode,
  name,
  disabled = false,
  error,
}: CoursePosterPickerProps) {
  const t = useTranslations("coursePoster");
  const generatedName = useId();
  const hintId = useId();
  const errorId = useId();
  const uploadHintId = useId();
  const statusId = useId();
  const groupName = name ?? `poster-${generatedName}`;

  const fileInput = useRef<HTMLInputElement>(null);
  // A second picture cannot be started while one is being sent. The ref answers at once; the state drives the screen.
  const sending = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<PosterUploadFailure | null>(null);
  // The picture uploaded in this visit, so the status can say "ready to save" for it (and not for a saved one).
  const [justUploaded, setJustUploaded] = useState<string | null>(null);
  // Was the new image just cancelled? Only for the status line; cleared by the next upload.
  const [justCancelled, setJustCancelled] = useState(false);

  const labelOf = (key: CoursePosterKey | null) => (key ? t(`options.${key}`) : t("automatic"));
  const isBuiltin = (key: CoursePosterKey | null) => value.kind === "builtin" && value.key === key;
  const previewName = value.kind === "upload" ? t("custom") : labelOf(value.key);

  async function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ""; // so choosing the same file again still triggers this
    if (!file || sending.current) return;

    setFailure(null);
    setJustCancelled(false);
    const refused = checkPosterFile(file);
    if (refused) {
      setFailure(refused);
      return;
    }

    sending.current = true;
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const outcome = await uploadPosterFile(file);
      if (outcome.ok) {
        setJustUploaded(outcome.uploadId);
        onUploaded(outcome.uploadId);
      } else {
        setFailure(outcome.code);
      }
    } finally {
      sending.current = false;
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  function cancelNewImage() {
    setJustCancelled(true);
    setFailure(null);
    onCancelUpload();
  }

  const status = uploading
    ? t("upload.uploading")
    : uploadId && justUploaded === uploadId
      ? t("upload.ready")
      : justCancelled
        ? t("upload.cancelled")
        : uploadId
          ? t("upload.available")
          : t("upload.none");

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4" aria-describedby={error ? `${errorId} ${hintId}` : hintId}>
      <legend className="text-sm font-medium">{t("legend")}</legend>
      <p id={hintId} className="text-sm text-muted-foreground">
        {t("hint")}
      </p>

      <div className="max-w-md">
        {/* Drawn up to 28rem (448px) wide, or the width of the form on a narrow screen, so it gets its own size hint
            instead of the card's. An uploaded picture is the large one: the same file the detail page shows. */}
        <CoursePoster
          posterUploadId={value.kind === "upload" ? value.uploadId : null}
          uploadSize="large"
          alt={t("upload.previewAlt")}
          posterKey={value.kind === "builtin" ? value.key : null}
          courseCode={courseCode}
          sizes={PREVIEW_SIZES}
          className="rounded-2xl border border-border shadow-sm"
        />
        <p aria-live="polite" className="mt-2 text-sm text-muted-foreground" data-testid="poster-preview-caption">
          {t("preview", { name: previewName })}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <PosterTile groupName={groupName} value="" label={t("automatic")} selected={isBuiltin(null)} onSelect={() => onChange(AUTOMATIC)}>
          <CoursePoster posterKey={null} courseCode={courseCode} variant="thumb" />
        </PosterTile>
        {uploadId ? (
          <PosterTile
            groupName={groupName}
            value="custom"
            label={t("custom")}
            selected={value.kind === "upload"}
            onSelect={() => onChange({ kind: "upload", uploadId })}
          >
            <CoursePoster posterUploadId={uploadId} alt={t("upload.previewAlt")} courseCode={courseCode} variant="thumb" />
          </PosterTile>
        ) : null}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("builtinHeading")}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {COURSE_POSTER_KEYS.map((key) => (
            <PosterTile
              key={key}
              groupName={groupName}
              value={key}
              label={labelOf(key)}
              selected={isBuiltin(key)}
              onSelect={() => onChange({ kind: "builtin", key })}
            >
              <CoursePoster posterKey={key} courseCode={courseCode} variant="thumb" />
            </PosterTile>
          ))}
        </div>
      </div>

      <div className="max-w-md space-y-2 rounded-xl border border-border bg-secondary/40 p-4">
        <p className="text-sm font-medium">{t("upload.heading")}</p>
        <p id={uploadHintId} className="text-sm text-muted-foreground">
          {t("upload.hint", LIMIT_TEXT)}
        </p>
        {/* The real file input stays out of sight; the button below opens it, so the control is an ordinary button
            for keyboard and screen-reader users. The type and size are only checked quickly here: the server decides. */}
        <input
          ref={fileInput}
          type="file"
          accept={POSTER_ACCEPT_ATTRIBUTE}
          onChange={onFileChosen}
          className="hidden"
          data-testid="poster-file-input"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={uploading}
            aria-describedby={`${uploadHintId} ${statusId}`}
            onClick={() => fileInput.current?.click()}
          >
            {uploading ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Upload aria-hidden="true" />}
            {uploadId ? t("upload.replace") : t("upload.choose")}
          </Button>
          {/* Only for a picture uploaded in this form and not saved yet. A poster the course already has is never
              cancelled from here: to clear it, choose Automatic (or a built-in poster) and save. */}
          {canCancel ? (
            <Button type="button" variant="outline" disabled={uploading} onClick={cancelNewImage} data-testid="poster-cancel-new">
              <X aria-hidden="true" />
              {t("upload.cancelNew")}
            </Button>
          ) : null}
        </div>
        <p id={statusId} role="status" className="text-sm text-muted-foreground" data-testid="poster-upload-status">
          {status}
        </p>
        {failure ? (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive" data-testid="poster-upload-error">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{t(`upload.errors.${failure}`, LIMIT_TEXT)}</span>
          </p>
        ) : null}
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
