import { KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { CurrentUser } from "@/server/session";
import { PhotoUploader } from "./photo-uploader";

/** A person's own photo, on a student's profile and an instructor's account page. */
export async function PhotoCard({ user }: { user: CurrentUser }) {
  const t = await getTranslations("account");
  return (
    <Card className="student-card student-rise" data-testid="profile-photo-card">
      <CardHeader>
        <CardTitle>
          <h2>{t("photoTitle")}</h2>
        </CardTitle>
        <CardDescription>{t("photoDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <PhotoUploader mode="own" userId={user.id} name={user.name} photoFile={user.photoFile} />
      </CardContent>
    </Card>
  );
}

export async function SecurityCard() {
  const t = await getTranslations("profile");
  return (
    <Card className="student-card student-rise">
      <CardHeader>
        <CardTitle>
          <h2>{t("securityTitle")}</h2>
        </CardTitle>
        <CardDescription>{t("securityDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link href="/change-password">
            <KeyRound aria-hidden="true" />
            {t("changePassword")}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
