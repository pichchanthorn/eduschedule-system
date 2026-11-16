"use client";

import { Check, Copy, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * Shows a one-time temporary password with a Copy button. The password lives only in this component's props, which are
 * dropped when the dialog closes; the server keeps no copy of it. The text is selectable so it can also be copied by hand.
 */
export function TemporaryPassword({ password, details }: { password: string; details?: { label: string; value: string }[] }) {
  const t = useTranslations("students.temporaryPassword");
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied("yes");
    } catch {
      // Clipboard access can be refused (an insecure page, a permission): say so, and the text can still be selected.
      setCopied("no");
    }
  };

  return (
    <div className="space-y-4">
      {details && details.length > 0 ? (
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)]">
          {details.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="space-y-2">
        <p className="text-sm text-muted-foreground" id="temporary-password-label">
          {t("label")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <code aria-labelledby="temporary-password-label" data-testid="temporary-password" className="rounded-md border bg-secondary px-3 py-2 font-mono text-base break-all select-all">
            {password}
          </code>
          <Button type="button" variant="outline" onClick={copy} data-testid="copy-temporary-password">
            {copied === "yes" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied === "yes" ? t("copied") : t("copy")}
          </Button>
        </div>
        <p role="status" className="min-h-5 text-sm text-muted-foreground">
          {copied === "no" ? t("copyFailed") : ""}
        </p>
      </div>

      <Alert variant="warning">
        <TriangleAlert aria-hidden="true" />
        <AlertDescription>{t("once")}</AlertDescription>
      </Alert>
    </div>
  );
}
