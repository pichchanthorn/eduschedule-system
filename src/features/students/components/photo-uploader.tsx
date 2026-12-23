"use client";

import { AlertCircle, CheckCircle2, ImageUp, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { useRouter } from "@/i18n/navigation";
import { removeOwnPhotoAction, removePhotoAction } from "../actions";
import { PHOTO_MAX_BYTES } from "../schemas";
import { useErrorText } from "./use-error-text";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * Upload, preview, change and remove a profile photo. Two uses, one screen:
 *  - "admin": an administrator managing a student's photo (the student's profile page);
 *  - "own": a signed-in student or administrator managing their OWN photo (My account). It sends the picture to the account
 *    route, which takes the account from the session, so the screen never names whose photo it is.
 * The browser checks the type and the size first (so a wrong file is refused at once), but that is only a convenience: the
 * server checks the real bytes again and is the only judge. With no photo the person's initials are shown. After a save or a
 * removal the page is refreshed, so every avatar on it (the top bar included) shows the new state at once.
 */
export function PhotoUploader({ mode, userId, name, photoFile }: { mode: "admin" | "own"; userId: string; name: string; photoFile: string | null }) {
  const t = useTranslations("students.photo");
  const errorText = useErrorText();
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"saved" | "removed" | null>(null);
  const [busy, setBusy] = useState(false);
  const hasPhoto = Boolean(photoFile);

  // The preview is a temporary address for the chosen file; it is released when it is replaced or the page closes.
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setDone(null);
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
    setDone(null);
    try {
      const address = mode === "own" ? "/api/account/photo" : `/api/admin/students/${encodeURIComponent(userId)}/photo`;
      const response = await fetch(address, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      const body = (await response.json().catch(() => null)) as { ok: boolean; error?: { code?: string } } | null;
      if (response.ok && body?.ok) {
        reset();
        setDone("saved");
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
    setDone(null);
    try {
      const result = mode === "own" ? await removeOwnPhotoAction() : await removePhotoAction(userId);
      if (result.ok) {
        setDone("removed");
        router.refresh();
      } else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="photo-uploader">
      <div className="flex items-center gap-4">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- a temporary local preview (blob:) of the chosen file; nothing to optimise
          <img src={preview} alt={t("previewAlt")} className="size-20 shrink-0 rounded-full border object-cover object-top sm:size-24" data-testid="photo-preview" />
        ) : (
          <UserAvatar userId={userId} name={name} photoFile={photoFile} size="lg" className="max-sm:size-20 max-sm:text-2xl" />
        )}
        <div className="min-w-0 space-y-3">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>{t("rules")}</p>
            {file ? <p className="font-medium text-foreground [overflow-wrap:anywhere]">{file.name}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={inputId} className="sr-only">
              {t("choose")}
            </label>
            <input ref={input} id={inputId} type="file" accept={ACCEPTED.join(",")} onChange={choose} disabled={busy} className="sr-only" data-testid="photo-input" />
            <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy} data-testid="photo-choose">
              <ImageUp aria-hidden="true" />
              {hasPhoto || file ? t("change") : t("choose")}
            </Button>
            {file ? (
              <>
                <Button type="button" onClick={upload} disabled={busy} aria-busy={busy} data-testid="photo-upload">
                  {busy ? t("uploading") : t("upload")}
                </Button>
                <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
                  {t("cancel")}
                </Button>
              </>
            ) : null}
            {hasPhoto && !file ? (
              <Button type="button" variant="ghost" onClick={remove} disabled={busy} aria-busy={busy} data-testid="photo-remove">
                <Trash2 aria-hidden="true" />
                {busy ? t("removing") : t("remove")}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive" data-testid="photo-error">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {done && !error ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-success" data-testid="photo-success">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          {done === "saved" ? t("saved") : t("removed")}
        </p>
      ) : null}
    </div>
  );
}
