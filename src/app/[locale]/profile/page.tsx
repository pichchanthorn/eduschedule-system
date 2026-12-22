import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountKind } from "@/domain/account";
import { SchoolEmailCard } from "@/features/bbu-email/components/school-email-card";
import { schoolEmailFeature } from "@/features/bbu-email/settings";
import { getSchoolEmailState } from "@/features/bbu-email/verification";
import { AccountFacts } from "@/features/students/components/account-facts";
import { ContactForm } from "@/features/students/components/contact-form";
import { MyProfileCard } from "@/features/students/components/my-profile-card";
import { PhotoCard, SecurityCard } from "@/features/students/components/profile-cards";
import { getMyProfile } from "@/features/students/students";
import { redirect } from "@/i18n/navigation";
import { requireUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "profile" });
  return { title: t("title") };
}

/** A student's own profile: what they can change (photo, contact details, password) and what the administration holds about them. */
export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser();
  // Administrators and instructors have their profile on My account.
  if (user.role !== "STUDENT") return redirect({ href: "/account", locale });

  const t = await getTranslations("profile");
  const ta = await getTranslations("account");
  const profile = await getMyProfile(user.id);
  // Null while the feature is off, and then nothing on the page mentions it.
  const feature = schoolEmailFeature();
  const schoolEmail = await getSchoolEmailState(user);

  return (
    <StudentShell current="profile" userName={user.name}>
      <StudentPageHeader title={t("title")} description={t("description")}>
        <p className="flex flex-wrap items-center gap-2 pt-1 font-medium [overflow-wrap:anywhere]">
          {user.name}
          <Badge variant="info">{ta(`kind.${getAccountKind(user)}`)}</Badge>
          {schoolEmail?.verified ? <Badge variant="success">{t("schoolEmailBadge")}</Badge> : null}
        </p>
      </StudentPageHeader>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <PhotoCard user={user} />
          {profile ? (
            <Card className="student-card student-rise" data-testid="contact-card">
              <CardHeader>
                <CardTitle>
                  <h2>{t("contactTitle")}</h2>
                </CardTitle>
                <CardDescription>{t("contactDescription")}</CardDescription>
              </CardHeader>
              <CardContent>
                <ContactForm phone={profile.phone ?? ""} address={profile.address ?? ""} />
              </CardContent>
            </Card>
          ) : null}
          {feature.on && schoolEmail ? <SchoolEmailCard state={schoolEmail} domains={feature.domains} /> : null}
          <SecurityCard />
        </div>
        <div className="min-w-0 space-y-6">
          {profile ? <MyProfileCard profile={profile} locale={locale} /> : null}
          <Card className="student-card student-rise">
            <CardHeader>
              <CardTitle>
                <h2>{ta("detailsTitle")}</h2>
              </CardTitle>
              <CardDescription className="[overflow-wrap:anywhere]">
                {user.name} · {user.email}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <AccountFacts user={user} schoolEmail={schoolEmail && { verifiedAt: schoolEmail.verified?.at ?? null }} />
            </CardContent>
          </Card>
        </div>
      </div>
    </StudentShell>
  );
}
