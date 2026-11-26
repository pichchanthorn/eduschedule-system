import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

export function AccountStatusBadge({ status }: { status: "ACTIVE" | "SUSPENDED" }) {
  const t = useTranslations("students.status");
  return <Badge variant={status === "ACTIVE" ? "success" : "destructive"}>{t(status)}</Badge>;
}

export function StudentTypeBadge({ type }: { type: "BBU" | "EXTERNAL" | null }) {
  const t = useTranslations("students.type");
  if (!type) return <span className="text-muted-foreground">-</span>;
  return <Badge variant={type === "BBU" ? "info" : "secondary"}>{t(type)}</Badge>;
}

const EMAIL_VARIANT = { PENDING: "secondary", SENDING: "info", RETRYING: "warning", SENT: "success", FAILED: "destructive" } as const;

/** How an email (a suspension or a password-reset notice) is doing. Never "sent" unless it really was. */
export function EmailStatusBadge({ status }: { status: keyof typeof EMAIL_VARIANT }) {
  const t = useTranslations("students.email.status");
  return <Badge variant={EMAIL_VARIANT[status]}>{t(status)}</Badge>;
}
