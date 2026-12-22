import { CheckCircle2, MinusCircle } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { getAccountKind, isBbuDiscountEligible } from "@/domain/account";
import { cn } from "@/lib/utils";
import type { CurrentUser } from "@/server/session";

/**
 * The account facts, as one description list. Shared by the student's profile and the administrator's page. `schoolEmail` is given only
 * to a learner who can verify a school email.
 */
export async function AccountFacts({ user, schoolEmail = null }: { user: CurrentUser; schoolEmail?: { verifiedAt: Date | null } | null }) {
  const t = await getTranslations("account");
  const format = await getFormatter();
  const kind = getAccountKind(user);
  const eligible = isBbuDiscountEligible({ ...user, bbuEmailVerifiedAt: schoolEmail?.verifiedAt ?? null });

  const day = (date: Date) => format.dateTime(date, { dateStyle: "long", timeZone: "Asia/Phnom_Penh" });

  // The layout follows the width of the card holding the list (a container query), not the width of the
  // screen: a wide card (the administrator's page or the profile) shows label and value
  // side by side, and a narrow one (a side card) stacks each label above its value.
  return (
    <div className="@container">
      <dl className="space-y-4">
        <Fact label={t("accountType")} testId="account-kind">
          {t(`kind.${kind}`)}
        </Fact>

        {user.systemStudentId ? (
          <Fact label={t("studentId")} testId="account-student-id" className="[overflow-wrap:anywhere]">
            {user.systemStudentId}
          </Fact>
        ) : null}

        {user.universityStudentId ? (
          <Fact label={t("universityStudentId")} testId="account-university-id" className="[overflow-wrap:anywhere]">
            {user.universityStudentId}
          </Fact>
        ) : null}

        <Fact label={t("bbuStatus")} testId="bbu-status" className="text-pretty">
          {user.bbuVerifiedAt
            ? t("verified", { date: day(user.bbuVerifiedAt) })
            : schoolEmail?.verifiedAt
              ? t("verifiedBySchoolEmail", { date: day(schoolEmail.verifiedAt) })
              : t("notVerified")}
        </Fact>

        <Fact label={t("discount")} testId="discount-eligibility" className="space-y-1 font-normal">
          <span
            className={
              eligible
                ? "inline-flex items-center gap-1.5 font-medium text-success"
                : "inline-flex items-center gap-1.5 font-medium text-muted-foreground"
            }
          >
            {eligible ? <CheckCircle2 aria-hidden="true" className="size-4" /> : <MinusCircle aria-hidden="true" className="size-4" />}
            {eligible ? t("eligible") : t("notEligible")}
          </span>
          <p className="text-sm text-pretty text-muted-foreground">{schoolEmail ? t("discountNoteSchoolEmail") : t("discountNote")}</p>
        </Fact>
      </dl>
    </div>
  );
}

/** One label and its value. Also used by the instructor's page. Stacked while the card is narrow; label column plus value column once it is wide. */
export function Fact({
  label,
  testId,
  className,
  children,
}: {
  label: string;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-1 @md:grid-cols-[14rem_minmax(0,1fr)] @md:gap-x-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-testid={testId} className={cn("min-w-0 font-medium", className)}>
        {children}
      </dd>
    </div>
  );
}
