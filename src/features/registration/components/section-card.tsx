import { CheckCircle2, Info } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { sectionAvailability, type SectionAvailability } from "@/features/registration/browse";
import type { BrowsableSectionDto } from "@/features/registration/registrations";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** The colour of the one-line status under a card. The words always carry the meaning; colour only backs them up. */
const NOTE_TONE: Record<SectionAvailability, string> = {
  AVAILABLE: "text-success",
  REGISTERED: "text-success",
  SAME_COURSE_REGISTERED: "text-warning",
  NOT_OPEN_YET: "text-muted-foreground",
  CLOSED: "text-muted-foreground",
  FULL: "text-warning",
};

interface SectionCardProps {
  section: BrowsableSectionDto;
  /** The moment the page was rendered, taken once per request, so every card agrees on the window state. */
  now: Date;
  locale: string;
}

/**
 * One published section for the student browse page: course, term, section code, free seats and
 * what the student can do with it right now, with a link to the section's detail page, where registering
 * happens. Render it inside a list item. Long course titles and codes wrap, so the card
 * never grows wider than its container, even at 320px.
 */
export async function SectionCard({ section, now, locale }: SectionCardProps) {
  const t = await getTranslations("browse");
  const td = await getTranslations("sectionDetail");
  const format = await getFormatter();

  const availability = sectionAvailability(section, now);
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));
  // "Opens on" before the window, "closed on" after it; the other states do not mention a date.
  const date = availability === "NOT_OPEN_YET" ? moment(section.registrationOpensAt) : moment(section.registrationClosesAt);
  const Icon = availability === "AVAILABLE" || availability === "REGISTERED" ? CheckCircle2 : Info;

  return (
    <article className="flex h-full min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm" data-testid="section-card" data-availability={availability}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 basis-40 font-semibold [overflow-wrap:anywhere]">
          {section.course.code}{" "}
          <span className="font-normal text-muted-foreground">
            {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
          </span>
        </h3>
        {section.myRegistrationId !== null || section.seatsRemaining === 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {section.myRegistrationId !== null ? (
              <Badge variant="success" data-testid="registered-badge">
                {t("registered")}
              </Badge>
            ) : null}
            {section.seatsRemaining === 0 ? <Badge variant="warning">{t("full")}</Badge> : null}
          </div>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.term")}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{section.term.code}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.section")}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{section.sectionCode}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{t("fields.seats")}</dt>
          <dd className="font-medium" data-testid="seats-left">
            {t("seatsValue", { remaining: section.seatsRemaining, capacity: section.capacity })}
          </dd>
        </div>
      </dl>

      <p className={cn("mt-auto flex items-start gap-2 text-sm", NOTE_TONE[availability])} data-testid="availability-note">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0">{t(`availability.${availability}`, { date })}</span>
      </p>

      <Button asChild variant="outline" className="w-full">
        {/* The link's name includes the course and section code: the same label would otherwise repeat on every card. */}
        <Link href={`/sections/${encodeURIComponent(section.id)}`} data-testid="section-detail-link">
          {td("title")}
          <span className="sr-only">
            {" "}
            {section.course.code} {section.sectionCode}
          </span>
        </Link>
      </Button>
    </article>
  );
}
