import { getFormatter, getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cambodiaMomentFormat } from "@/domain/timezone";
import type { StudentProfileDto } from "../students";
import { AccountStatusBadge, StudentTypeBadge } from "./badges";
import { StudentAvatar } from "./student-avatar";

/**
 * A student's own profile, read-only: they can see everything the administration holds about them, and cannot change any
 * of it here (only an administrator can). Nothing about other students is ever on this card.
 */
export async function MyProfileCard({ profile, locale }: { profile: StudentProfileDto; locale: string }) {
  const t = await getTranslations("studentProfile");
  const ts = await getTranslations("students");
  const format = await getFormatter();
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

  const rows: { label: string; value: React.ReactNode; testId?: string }[] = [
    { label: t("name"), value: profile.name },
    { label: t("email"), value: profile.email },
    { label: t("phone"), value: profile.phone ?? "-" },
    { label: t("gender"), value: profile.gender ? ts(`gender.${profile.gender}`) : "-" },
    { label: t("dateOfBirth"), value: profile.dateOfBirth ?? "-" },
    { label: t("address"), value: profile.address ?? "-" },
    { label: t("studentId"), value: profile.systemStudentId ?? "-", testId: "my-student-id" },
    ...(profile.universityStudentId ? [{ label: t("universityStudentId"), value: profile.universityStudentId, testId: "my-university-id" }] : []),
    ...(profile.legacyStudentId ? [{ label: t("legacyStudentId"), value: profile.legacyStudentId, testId: "my-legacy-id" }] : []),
    { label: t("type"), value: <StudentTypeBadge type={profile.studentType} /> },
    { label: t("department"), value: profile.department?.name ?? "-" },
    { label: t("status"), value: <AccountStatusBadge status={profile.accountStatus} /> },
    { label: t("emailVerification"), value: profile.emailVerified ? t("verified") : t("notVerified") },
    { label: t("created"), value: moment(profile.createdAt) },
    { label: t("updated"), value: moment(profile.updatedAt) },
  ];

  return (
    <Card className="student-card student-rise rounded-2xl border-border/60" data-testid="my-profile">
      <CardHeader>
        <div className="flex items-center gap-4">
          <StudentAvatar studentId={profile.id} name={profile.name} hasPhoto={Boolean(profile.photoFile)} size="md" />
          <div className="min-w-0">
            <CardTitle>
              <h2>{t("title")}</h2>
            </CardTitle>
            <CardDescription>{t("readOnly")}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <dl className="space-y-3">
          {rows.map((row) => (
            <div key={row.label} className="grid min-w-0 gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="text-sm text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]" data-testid={row.testId}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
