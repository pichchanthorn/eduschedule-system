import { CheckCircle2 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SchoolEmailState } from "../verification";
import { SchoolEmailForm } from "./school-email-form";

/** On a learner's profile: prove that they study at BBU with their school email, or see that it is done. */
export async function SchoolEmailCard({ state, domains }: { state: SchoolEmailState; domains: readonly string[] }) {
  const t = await getTranslations("schoolEmail");
  return (
    <Card className="student-card student-rise" data-testid="school-email-card">
      <CardHeader>
        <CardTitle>
          <h2>{t("title")}</h2>
        </CardTitle>
        {state.verified ? null : <CardDescription className="text-pretty">{t("description")}</CardDescription>}
      </CardHeader>
      <CardContent>
        {state.verified ? (
          <p className="flex items-start gap-2 font-medium text-success [overflow-wrap:anywhere]" data-testid="school-email-verified">
            <CheckCircle2 aria-hidden="true" className="mt-1 size-4 shrink-0" />
            {t("verified", { email: state.verified.email })}
          </p>
        ) : (
          <SchoolEmailForm domains={domains} pendingEmail={state.pendingEmail} />
        )}
      </CardContent>
    </Card>
  );
}
