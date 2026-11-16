"use client";

import { AlertCircle, ImageUp, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { removePhotoAction } from "../actions";
import { PHOTO_MAX_BYTES } from "../schemas";
import { StudentAvatar } from "./student-avatar";
import { useErrorText } from "./use-error-text";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * Upload, preview, change and remove a student's profile photo. The browser checks the type and the size first (so a wrong
 * file is refused at once), but that is only a convenience: the server checks the real bytes again and is the only judge.
 * With no photo the student's initials are shown.
 */
export function PhotoUploader({ studentId, name, hasPhoto }: { studentId: string; name: string; hasPhoto: boolean }) {
  const t = useTranslations("students.photo");
  const errorText = useErrorText();
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The preview is a temporary address for the chosen file; it is released when it is replaced or the page closes.
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const chosen = event.target.files?.[0] ?? null;
    if (!chosen) {
      setFile(null);
      return;
    }
    if (!(ACCEPTED as readonly string[]).includes(chosen.type)) {
      setError(t("unsupported"));
      setFile(null);
      event.target.value = "";
      return;
    }
    if (chosen.size > PHOTO_MAX_BYTES) {
      setError(t("tooLarge"));
      setFile(null);
      event.target.value = "";
      return;
    }
    setFile(chosen);
  };

  const reset = () => {
    setFile(null);
    if (input.current) input.current.value = "";
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/photo`, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const body = (await response.json().catch(() => null)) as { ok: boolean; error?: { code?: string } } | null;
      if (response.ok && body?.ok) {
        reset();
        router.refresh();
        return;
      }
      const code = body?.error?.code ?? "UNKNOWN";
      if (code === "TOO_LARGE") setError(t("tooLarge"));
      else if (code === "UNSUPPORTED_TYPE") setError(t("unsupported"));
      else if (code === "UNREADABLE") setError(t("unreadable"));
      else setError(errorText(code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await removePhotoAction(studentId);
      if (result.ok) router.refresh();
      else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="photo-uploader">
      <div className="flex flex-wrap items-center gap-4">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- a temporary local preview (blob:) of the chosen file; nothing to optimise
          <img src={preview} alt={t("previewAlt")} className="size-24 rounded-full border object-cover" data-testid="photo-preview" />
        ) : (
          <StudentAvatar studentId={studentId} name={name} hasPhoto={hasPhoto} size="lg" />
        )}
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>{t("rules")}</p>
          {file ? <p className="font-medium text-foreground [overflow-wrap:anywhere]">{file.name}</p> : null}
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={inputId} className="sr-only">
          {t("choose")}
        </label>
        <input ref={input} id={inputId} type="file" accept={ACCEPTED.join(",")} onChange={choose} disabled={busy} className="sr-only" data-testid="photo-input" />
        <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
          <ImageUp aria-hidden="true" />
          {hasPhoto || file ? t("change") : t("choose")}
        </Button>
        {file ? (
          <>
            <Button type="button" onClick={upload} disabled={busy} data-testid="photo-upload">
              {busy ? t("uploading") : t("upload")}
            </Button>
            <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
              {t("cancel")}
            </Button>
          </>
        ) : null}
        {hasPhoto && !file ? (
          <Button type="button" variant="ghost" onClick={remove} disabled={busy} data-testid="photo-remove">
            <Trash2 aria-hidden="true" />
            {t("remove")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
