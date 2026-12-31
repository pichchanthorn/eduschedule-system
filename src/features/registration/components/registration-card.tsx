import { Info } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { CourseCode } from "@/features/catalog/components/course-code";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import type { RegistrationDto } from "@/features/registration/registrations";
import { Link } from "@/i18n/navigation";
import { courseTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { CancelRegistrationButton } from "./cancel-registration-button";
import { SectionChip } from "./section-chip";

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
      className="group student-card student-lift flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card"
      data-testid="registration-card"
      data-status={registration.status}
    >
      {/* The same poster as on the browse cards, cropped short so that the details are in view without scrolling. */}
      <CoursePoster
        posterUploadId={section.course.posterUploadId}
        posterKey={section.course.imageKey}
        courseCode={section.course.code}
        alt={localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
        className="aspect-[5/2] [&_img]:transition-transform [&_img]:duration-300 motion-safe:group-hover:[&_img]:scale-[1.03]"
      />

      <div className="relative flex flex-1 flex-col gap-4 p-5">
      {/* A coloured edge backs up the status badge; the badge text is what carries the meaning. */}
      <span aria-hidden="true" className={active ? cn("absolute inset-y-0 start-0 w-1.5", courseTone(section.course.code)) : "absolute inset-y-0 start-0 w-1.5 bg-border"} />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
            <CourseCode code={section.course.code} /> <SectionChip code={section.sectionCode} />
            <span className="mt-1.5 block font-normal text-muted-foreground">
              {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
            </span>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {tb("fields.term")}: {section.term.code}
          </p>
        </div>
        <Badge variant={active ? "success" : "secondary"} data-testid="registration-status">
          {t(`status.${registration.status}`)}
        </Badge>
      </div>

      <dl className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.registeredOn")}</dt>
          <dd className="font-medium">{moment(registration.registeredAt)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.registeredBy")}</dt>
          <dd className="font-medium">{t(`registeredBy.${registration.source}`)}</dd>
        </div>
      </dl>

      <div className="mt-auto space-y-2.5 pt-1">
        {note ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground" data-testid="registration-note">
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
      </div>
      </div>
    </article>
  );
}
