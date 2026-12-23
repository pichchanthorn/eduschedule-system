import Image, { type StaticImageData } from "next/image";
import accounting from "@/assets/course-posters/accounting.webp";
import businessManagement from "@/assets/course-posters/business-management.webp";
import computerScience from "@/assets/course-posters/computer-science.webp";
import databaseSystems from "@/assets/course-posters/database-systems.webp";
import englishLanguage from "@/assets/course-posters/english-language.webp";
import informationSystems from "@/assets/course-posters/information-systems.webp";
import marketing from "@/assets/course-posters/marketing.webp";
import mathematics from "@/assets/course-posters/mathematics.webp";
import networking from "@/assets/course-posters/networking.webp";
import programming from "@/assets/course-posters/programming.webp";
import softwareEngineering from "@/assets/course-posters/software-engineering.webp";
import webDevelopment from "@/assets/course-posters/web-development.webp";
import classroom from "@/assets/course-posters/neutral/classroom.webp";
import lectureHall from "@/assets/course-posters/neutral/lecture-hall.webp";
import libraryAisle from "@/assets/course-posters/neutral/library-aisle.webp";
import libraryShelves from "@/assets/course-posters/neutral/library-shelves.webp";
import readingRoom from "@/assets/course-posters/neutral/reading-room.webp";
import seminarRoom from "@/assets/course-posters/neutral/seminar-room.webp";
import { cn } from "@/lib/utils";
import { fallbackVariant, type CoursePosterKey } from "../course-poster-keys";
import { choosePosterSource } from "../course-poster-source";
import type { PosterVariantName } from "../poster-upload/http";

/**
 * The only place a poster key becomes an image: a fixed map of static imports. Nothing is built from the key
 * (no path, no URL), so a value that is not one of the 12 keys can only ever lead to the neutral fallback.
 * `Record<CoursePosterKey, ...>` makes it a compile error to add a key without its artwork.
 */
const ART: Record<CoursePosterKey, StaticImageData> = {
  programming,
  "database-systems": databaseSystems,
  "web-development": webDevelopment,
  networking,
  "software-engineering": softwareEngineering,
  "information-systems": informationSystems,
  "business-management": businessManagement,
  accounting,
  marketing,
  "english-language": englishLanguage,
  mathematics,
  "computer-science": computerScience,
};

/**
 * The neutral photos, for a course without a chosen poster: classrooms and libraries. They are about the university in general, not
 * about any subject, so a course never shows a picture that belongs to a different subject. Sources: assets/course-posters/CREDITS.md.
 */
const NEUTRAL: readonly StaticImageData[] = [libraryAisle, lectureHall, classroom, readingRoom, libraryShelves, seminarRoom];

// Roughly how wide the poster is drawn at each size, so the browser can ask for a file that is not larger than needed.
const SIZES = {
  card: "(min-width: 1280px) 360px, (min-width: 768px) 45vw, 92vw",
  thumb: "(min-width: 640px) 160px, 50vw",
} as const;

interface CoursePosterProps {
  /**
   * The id of the course's uploaded poster, if it has one. It wins over `posterKey`. Anything that is not a uuid is
   * ignored. The picture is fetched from the signed-in image route, never from a path built from anything else.
   */
  posterUploadId?: unknown;
  /** Which uploaded picture to ask for: "small" (the default) for cards and thumbnails, "large" for the detail page. */
  uploadSize?: PosterVariantName;
  /** Alt text for an uploaded picture, normally the course title. The built-in posters and the fallback stay decorative. */
  alt?: string;
  /**
   * The chosen poster key, if the course has one. Anything that is not exactly one of the 12 keys (null,
   * undefined, a wrong-case name, a path, a URL) is ignored and the neutral photo is shown instead.
   */
  posterKey?: unknown;
  /** The course code. Picks the neutral photo, so a course looks the same everywhere. */
  courseCode: string;
  /** "card" for course cards and the detail page; "thumb" for small previews. Changes only the size hint. */
  variant?: keyof typeof SIZES;
  /** Layout classes from the caller (width, rounding). The poster itself is always 16:9. */
  className?: string;
  /** Overrides the size hint when the poster is drawn at an unusual width. */
  sizes?: string;
  /** Only for a poster that is the largest thing visible when the page opens. */
  priority?: boolean;
}

/**
 * A course poster at 16:9. It reserves its space before the image arrives (so the page does not jump).
 *
 * Which picture: an uploaded poster if the course has one, else its built-in poster, else a neutral photo
 * (see `choosePosterSource`). An uploaded picture is not optimised by Next.js (`unoptimized`): the optimiser fetches
 * images on the server without the visitor's cookie, so the signed-in image route would refuse it. The route already
 * serves two small WebP sizes, so nothing is lost. The built-in posters and the fallback are decorative (the course
 * title is always next to them, so they have empty alt text); an uploaded picture gets the caller's alt text.
 */
export function CoursePoster({
  posterUploadId,
  uploadSize,
  alt = "",
  posterKey,
  courseCode,
  variant = "card",
  className,
  sizes,
  priority = false,
}: CoursePosterProps) {
  const source = choosePosterSource({ posterUploadId, posterKey, uploadSize });
  return (
    <div
      className={cn("relative aspect-video w-full overflow-hidden bg-secondary", className)}
      data-testid="course-poster"
      data-poster={source.kind === "builtin" ? source.key : source.kind === "upload" ? "custom" : "fallback"}
    >
      {source.kind === "upload" ? (
        <Image src={source.src} alt={alt} fill sizes={sizes ?? SIZES[variant]} unoptimized priority={priority} className="object-cover" />
      ) : source.kind === "builtin" ? (
        <Image
          src={ART[source.key]}
          alt=""
          fill
          sizes={sizes ?? SIZES[variant]}
          placeholder="blur"
          priority={priority}
          className="object-cover"
        />
      ) : (
        <Image src={NEUTRAL[fallbackVariant(courseCode)]!} alt="" fill sizes={sizes ?? SIZES[variant]} priority={priority} className="object-cover" />
      )}
    </div>
  );
}
