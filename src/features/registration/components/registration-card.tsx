import { Info } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
import type { RegistrationDto } from "@/features/registration/registrations";
import { Link } from "@/i18n/navigation";
import { CancelRegistrationButton } from "./cancel-registration-button";

interface RegistrationCardProps {
  registration: RegistrationDto;
  locale: string;
}

/**
 * One of the student's registrations: the section, when and by whom it was made, its state, and, for an
 * active one, the way to cancel it. A cancelled registration stays as history and says who ended it.
 * Render it inside a list item. Long titles and codes wrap, so the card never grows wider than its
 * container, even at 320px.
 *
 * The cancel control is rendered in the same place whatever the state, so that its confirmation survives
 * the page refresh that moves a cancelled registration from the active ones to the history.
 */
export async function RegistrationCard({ registration, locale }: RegistrationCardProps) {
  const t = await getTranslations("myRegistrations");
  const tb = await getTranslations("browse");
  const td = await getTranslations("sectionDetail");
  const te = await getTranslations("errors");
  const format = await getFormatter();

  const { section } = registration;
  const active = registration.status === "ACTIVE";
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

  // The one line under the details. An active registration the student can still cancel needs none.
  let note: string | null = null;
  if (active && !registration.canCancel) {
    // The window has closed: only an administrator can cancel now (the existing message says so).
    note = te("CANCELLATION_CLOSED");
  } else if (!active && registration.cancelReason && registration.cancelledAt) {
    note = t(`cancelledNote.${registration.cancelReason}`, { date: moment(registration.cancelledAt) });
  }

  return (
    <article
      className="flex h-full min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm"
      data-testid="registration-card"
      data-status={registration.status}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 basis-40 font-semibold [overflow-wrap:anywhere]">
          {section.course.code}{" "}
          <span className="font-normal text-muted-foreground">
            {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
          </span>
        </h3>
        <Badge variant={active ? "success" : "secondary"} data-testid="registration-status">
          {t(`status.${registration.status}`)}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-muted-foreground">{tb("fields.term")}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{section.term.code}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{tb("fields.section")}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{section.sectionCode}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.registeredOn")}</dt>
          <dd className="font-medium">{moment(registration.registeredAt)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.registeredBy")}</dt>
          <dd className="font-medium">{t(`registeredBy.${registration.source}`)}</dd>
        </div>
      </dl>

      {note ? (
        <p className="mt-auto flex items-start gap-2 text-sm text-muted-foreground" data-testid="registration-note">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{note}</span>
        </p>
      ) : null}

      {/* A cancelled section is no longer public, so its page would be a 404: link only to sections that are open. */}
      {section.status === "PUBLISHED" ? (
        <Button asChild variant="outline" className="w-full">
          <Link href={`/sections/${encodeURIComponent(section.id)}`} data-testid="registration-section-link">
            {td("title")}
            <span className="sr-only">
              {" "}
              {section.course.code} {section.sectionCode}
            </span>
          </Link>
        </Button>
      ) : null}

      <CancelRegistrationButton
        registrationId={registration.id}
        label={`${section.course.code} ${section.sectionCode}`}
        canCancel={registration.canCancel}
      />
    </article>
  );
}
