import type { Metadata } from "next";
import { BookOpen, CheckCircle2, ClipboardList, LayoutDashboard, MinusCircle, UserPlus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountKind, isBbuDiscountEligible } from "@/domain/account";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: t("title") };
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser();

  const t = await getTranslations("account");
  const tc = await getTranslations("common");
  const tn = await getTranslations("studentNav");
  const format = await getFormatter();

  const kind = getAccountKind(user);
  const eligible = isBbuDiscountEligible(user);

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={user.name} />
      <main id="main" className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{user.name}</h2>
            </CardTitle>
            <CardDescription>{user.email}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-[14rem_1fr]">
              <dt className="text-sm text-muted-foreground">{t("accountType")}</dt>
              <dd data-testid="account-kind" className="font-medium">
                {t(`kind.${kind}`)}
              </dd>

              {user.bbuStudentId ? (
                <>
                  <dt className="text-sm text-muted-foreground">{t("bbuStudentId")}</dt>
                  <dd className="font-medium">{user.bbuStudentId}</dd>
                </>
              ) : null}

              <dt className="text-sm text-muted-foreground">{t("bbuStatus")}</dt>
              <dd data-testid="bbu-status" className="font-medium">
                {user.bbuVerifiedAt
                  ? t("verified", {
                      date: format.dateTime(user.bbuVerifiedAt, { dateStyle: "long", timeZone: "Asia/Phnom_Penh" }),
                    })
                  : t("notVerified")}
              </dd>

              <dt className="text-sm text-muted-foreground">{t("discount")}</dt>
              <dd data-testid="discount-eligibility" className="space-y-1">
                <span
                  className={
                    eligible
                      ? "inline-flex items-center gap-1.5 font-medium text-success"
                      : "inline-flex items-center gap-1.5 font-medium text-muted-foreground"
                  }
                >
                  {eligible ? (
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                  ) : (
                    <MinusCircle aria-hidden="true" className="size-4" />
                  )}
                  {eligible ? t("eligible") : t("notEligible")}
                </span>
                <p className="text-sm text-muted-foreground">{t("discountNote")}</p>
              </dd>
            </dl>
          </CardContent>
        </Card>

        {user.role === "STUDENT" ? (
          <Card data-testid="student-registration-card">
            <CardHeader>
              <CardTitle>
                <h2>{t("registrationTitle")}</h2>
              </CardTitle>
              <CardDescription>{t("registrationDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/sections">
                  <BookOpen aria-hidden="true" />
                  {tn("browse")}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/registrations">
                  <ClipboardList aria-hidden="true" />
                  {tn("registrations")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {user.role === "ADMIN" ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("adminTools")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/admin/students/new">
                  <UserPlus aria-hidden="true" />
                  {t("addStudent")}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/admin">
                  <LayoutDashboard aria-hidden="true" />
                  {t("openAdmin")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </main>
    </>
  );
}
