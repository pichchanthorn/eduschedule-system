"use client";

import { AlertCircle, Archive, CalendarClock, Send, Undo2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Field, fieldAria } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { useErrorText } from "@/features/students/components/use-error-text";
import { useRouter } from "@/i18n/navigation";
import { archiveAnnouncementAction, publishAnnouncementAction, scheduleAnnouncementAction, unscheduleAnnouncementAction } from "../actions";

export interface PreviewValue {
  title: string;
  content: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  audiences: { kind: "ALL" | "BBU" | "EXTERNAL" | "DEPARTMENT"; departmentName: string | null }[];
  /** ISO text of the moment it would go out: now, or the scheduled time. */
  publishTime: string;
  recipientCount: number;
  ready: boolean;
}

type Which = "publish" | "schedule" | "unschedule" | "archive" | null;

/**
 * What an administrator can do to an announcement, by its status. Publishing always asks first, in a dialog that shows
 * the title, the text, who will get it, how many students that is, its priority and when it goes out. Nothing is sent
 * until it is confirmed.
 */
export function AnnouncementActions({ id, status, preview }: { id: string; status: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED"; preview: PreviewValue | null }) {
  const t = useTranslations("announcements.actions");
  const [open, setOpen] = useState<Which>(null);
  const close = () => setOpen(null);

  if (status === "ARCHIVED") return null;
  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" || status === "SCHEDULED" ? (
        <>
          <Button type="button" onClick={() => setOpen("publish")} data-testid="ann-publish">
            <Send aria-hidden="true" />
            {t("publishNow")}
          </Button>
          <Button type="button" variant="outline" onClick={() => setOpen("schedule")} data-testid="ann-schedule">
            <CalendarClock aria-hidden="true" />
            {status === "SCHEDULED" ? t("reschedule") : t("schedule")}
          </Button>
        </>
      ) : null}
      {status === "SCHEDULED" ? (
        <Button type="button" variant="outline" onClick={() => setOpen("unschedule")} data-testid="ann-unschedule">
          <Undo2 aria-hidden="true" />
          {t("unschedule")}
        </Button>
      ) : null}
      <Button type="button" variant="outline" onClick={() => setOpen("archive")} data-testid="ann-archive">
        <Archive aria-hidden="true" />
        {t("archive")}
      </Button>

      <PublishDialog id={id} preview={preview} scheduled={status === "SCHEDULED"} open={open === "publish"} onClose={close} />
      <ScheduleDialog id={id} open={open === "schedule"} onClose={close} />
      <SimpleDialog kind="unschedule" id={id} open={open === "unschedule"} onClose={close} />
      <SimpleDialog kind="archive" id={id} open={open === "archive"} onClose={close} />
    </div>
  );
}

function useRun(onDone: () => void) {
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const run = async (work: () => Promise<{ ok: true } | { ok: false; error: { code: string; fieldErrors?: Record<string, string> } }>) => {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await work();
      if (result.ok) {
        onDone();
        router.refresh();
      } else {
        if (result.error.fieldErrors) setFieldErrors(result.error.fieldErrors);
        if (result.error.code !== "VALIDATION" || !result.error.fieldErrors) setError(errorText(result.error.code));
      }
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, fieldErrors, run };
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

function PublishDialog({ id, preview, scheduled, open, onClose }: { id: string; preview: PreviewValue | null; scheduled: boolean; open: boolean; onClose: () => void }) {
  const t = useTranslations("announcements.publishDialog");
  const ta = useTranslations("announcements");
  const tc = useTranslations("students.dialog");
  const locale = useLocale();
  const format = useFormatter();
  const { busy, error, run } = useRun(onClose);

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")} wide>
      {preview ? (
        <div className="space-y-4">
          <ErrorBox message={error} />
          {!preview.ready ? (
            <Alert variant="warning">
              <AlertDescription>{t("notReady")}</AlertDescription>
            </Alert>
          ) : null}
          <dl className="space-y-3">
            <div>
              <dt className="text-sm text-muted-foreground">{t("announcementTitle")}</dt>
              <dd className="font-semibold [overflow-wrap:anywhere]" data-testid="publish-title">
                {preview.title}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t("content")}</dt>
              <dd className="max-h-48 overflow-y-auto rounded-md border bg-secondary p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.content}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t("audience")}</dt>
              <dd className="flex flex-wrap gap-2">
                {preview.audiences.length === 0
                  ? "-"
                  : preview.audiences.map((a, index) => (
                      <Badge key={`${a.kind}-${index}`} variant="info">
                        {a.kind === "DEPARTMENT" ? (a.departmentName ?? ta("audience.DEPARTMENT")) : ta(`audience.${a.kind}`)}
                      </Badge>
                    ))}
              </dd>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-muted-foreground">{t("recipients")}</dt>
                <dd className="font-semibold" data-testid="publish-recipients">
                  {preview.recipientCount}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{t("priority")}</dt>
                <dd>
                  <Badge variant={preview.priority === "HIGH" ? "destructive" : preview.priority === "MEDIUM" ? "warning" : "secondary"}>{ta(`priority.${preview.priority}`)}</Badge>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">{scheduled ? t("scheduledFor") : t("publishTime")}</dt>
                <dd className="text-sm font-medium">{scheduled ? format.dateTime(new Date(preview.publishTime), cambodiaMomentFormat(locale)) : t("now")}</dd>
              </div>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">{t("inAppOnly")}</p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button type="button" disabled={busy || !preview.ready} onClick={() => void run(() => publishAnnouncementAction(id))} data-testid="publish-confirm">
              {busy ? t("working") : t("confirm")}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

function ScheduleDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const t = useTranslations("announcements.scheduleDialog");
  const tc = useTranslations("students.dialog");
  const tv = useTranslations("validation");
  const [when, setWhen] = useState("");
  const [clientError, setClientError] = useState<string | undefined>();
  const { busy, error, fieldErrors, run } = useRun(onClose);
  const serverError = fieldErrors.publishAt ?? fieldErrors.expiresAt;
  const message = clientError ?? (serverError ? (tv.has(serverError as never) ? tv(serverError as never) : serverError) : undefined);

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!when) {
            setClientError(tv("required"));
            return;
          }
          setClientError(undefined);
          void run(() => scheduleAnnouncementAction(id, { publishAt: when }));
        }}
      >
        <ErrorBox message={error} />
        <Field id="schedule-when" label={t("when")} error={message} hint={t("hint")}>
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} {...fieldAria("schedule-when", { error: message, hint: "x" })} data-testid="schedule-when" />
        </Field>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={busy} data-testid="schedule-confirm">
            {busy ? t("working") : t("confirm")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SimpleDialog({ kind, id, open, onClose }: { kind: "unschedule" | "archive"; id: string; open: boolean; onClose: () => void }) {
  const t = useTranslations(`announcements.${kind}Dialog`);
  const tc = useTranslations("students.dialog");
  const { busy, error, run } = useRun(onClose);
  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={t("title")} description={t("description")}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button
            type="button"
            variant={kind === "archive" ? "destructive" : "default"}
            disabled={busy}
            onClick={() => void run(() => (kind === "archive" ? archiveAnnouncementAction(id) : unscheduleAnnouncementAction(id)))}
            data-testid={`${kind}-confirm`}
          >
            {busy ? t("working") : t("confirm")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
