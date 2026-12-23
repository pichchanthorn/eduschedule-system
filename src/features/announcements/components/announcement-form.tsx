"use client";

import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useErrorText } from "@/features/students/components/use-error-text";
import { Link, useRouter } from "@/i18n/navigation";
import { createAnnouncementAction, updateAnnouncementAction } from "../actions";
import { CONTENT_MAX, PRIORITIES, TITLE_MAX } from "../schemas";

export interface AnnouncementFormValue {
  id: string;
  title: string;
  content: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  /** Cambodia local time "YYYY-MM-DDTHH:mm" for the field, or "". */
  expiresAtLocal: string;
  published: boolean;
  kinds: ("ALL" | "BBU" | "EXTERNAL")[];
  departmentIds: string[];
}

/**
 * Write or edit an announcement. The audience is any mix of All, BBU, External and one or more departments; a student who
 * matches several is still told once. Once an announcement is published its audience is fixed (the boxes are locked), and
 * saving a change records a revision and tells the students it was sent to.
 */
export function AnnouncementForm({ announcement, departments }: { announcement?: AnnouncementFormValue; departments: { id: string; name: string }[] }) {
  const t = useTranslations("announcements.form");
  const ta = useTranslations("announcements");
  const tv = useTranslations("validation");
  const errorText = useErrorText();
  const router = useRouter();
  const locked = announcement?.published ?? false;

  const [title, setTitle] = useState(announcement?.title ?? "");
  const [content, setContent] = useState(announcement?.content ?? "");
  const [priority, setPriority] = useState<string>(announcement?.priority ?? "LOW");
  const [expiresAt, setExpiresAt] = useState(announcement?.expiresAtLocal ?? "");
  const [kinds, setKinds] = useState<Set<string>>(new Set(announcement?.kinds ?? []));
  const [deptIds, setDeptIds] = useState<Set<string>>(new Set(announcement?.departmentIds ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (set: Set<string>, value: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return next;
  };

  const message = (key?: string) => {
    if (!key) return undefined;
    return tv.has(key as never) ? tv(key as never) : key;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    const audiences = [
      ...[...kinds].map((kind) => ({ kind })),
      ...[...deptIds].map((departmentId) => ({ kind: "DEPARTMENT", departmentId })),
    ];
    const input = { title, content, priority, audiences, expiresAt };
    setBusy(true);
    try {
      const result = announcement ? await updateAnnouncementAction(announcement.id, input) : await createAnnouncementAction(input);
      if (result.ok) {
        router.push(`/admin/announcements/${encodeURIComponent(result.data.id)}`);
        router.refresh();
        return;
      }
      const { code, fieldErrors } = result.error;
      if (fieldErrors && Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      if (!fieldErrors || code !== "VALIDATION") setFormError(errorText(code));
    } catch {
      setFormError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6" aria-label={announcement ? t("editTitle") : t("createTitle")}>
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      {locked ? (
        <Alert variant="info">
          <AlertDescription>{t("publishedNote")}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="space-y-5">
          <RequiredHint />
          <Field id="ann-title" required label={t("title")} error={message(errors.title)}>
            <Input value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} {...fieldAria("ann-title", { error: message(errors.title) })} data-testid="ann-title" />
          </Field>
          <Field id="ann-content" required label={t("content")} error={message(errors.content)} hint={t("contentHint", { max: CONTENT_MAX })}>
            <Textarea rows={8} value={content} maxLength={CONTENT_MAX} onChange={(e) => setContent(e.target.value)} {...fieldAria("ann-content", { error: message(errors.content), hint: "x" })} data-testid="ann-content" />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="ann-priority" label={t("priority")} error={message(errors.priority)}>
              <Select value={priority} onChange={(e) => setPriority(e.target.value)} {...fieldAria("ann-priority", { error: message(errors.priority) })}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {ta(`priority.${p}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="ann-expires" label={t("expiresAt")} error={message(errors.expiresAt)} hint={t("expiresHint")}>
              <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} {...fieldAria("ann-expires", { error: message(errors.expiresAt), hint: "x" })} />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("audience")}</h2>
          </CardTitle>
          <CardDescription>{locked ? t("audienceLocked") : t("audienceHint")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errors.audiences ? (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{errors.audiences === "required" ? t("audienceRequired") : message(errors.audiences)}</span>
            </p>
          ) : null}
          <fieldset className="grid gap-2 sm:grid-cols-3" disabled={locked}>
            <legend className="sr-only">{t("audience")}</legend>
            {(["ALL", "BBU", "EXTERNAL"] as const).map((kind) => (
              <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70">
                <input type="checkbox" className="size-4" checked={kinds.has(kind)} onChange={(e) => setKinds(toggle(kinds, kind, e.target.checked))} data-testid={`audience-${kind}`} />
                <span className="font-medium">{ta(`audience.${kind}`)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset disabled={locked} className="space-y-2">
            <legend className="text-sm font-medium">{t("departments")}</legend>
            {departments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noDepartments")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {departments.map((d) => (
                  <label key={d.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70">
                    <input type="checkbox" className="size-4" checked={deptIds.has(d.id)} onChange={(e) => setDeptIds(toggle(deptIds, d.id, e.target.checked))} data-testid={`audience-dept-${d.id}`} />
                    <span className="[overflow-wrap:anywhere]">{d.name}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy} data-testid="ann-save">
          {busy ? t("saving") : announcement ? t("save") : t("create")}
        </Button>
        <Button asChild variant="outline">
          <Link href={announcement ? `/admin/announcements/${encodeURIComponent(announcement.id)}` : "/admin/announcements"}>{t("cancel")}</Link>
        </Button>
      </div>
    </form>
  );
}
