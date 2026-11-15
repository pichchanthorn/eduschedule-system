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
import { cn } from "@/lib/utils";
import { fallbackDesign, type CoursePosterKey } from "../course-poster-keys";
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
 * The neutral fallback: one of the designs in `FALLBACK_DESIGNS` (chosen from the course code), with a graduation
 * cap on top. It is about the university in general, not about any subject, so a course without a poster never
 * shows artwork that belongs to a different subject.
 */
function Fallback({ courseCode }: { courseCode: string }) {
  const v = fallbackDesign(courseCode);
  return (
    <div className="absolute inset-0" style={{ backgroundImage: `linear-gradient(135deg, ${v.from}, ${v.to})` }} aria-hidden="true">
      <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" className="size-full">
        <circle cx={v.halo[0]} cy={v.halo[1]} r={v.halo[2]} fill="#FFFFFF" opacity="0.5" />
        <circle cx={v.ring[0]} cy={v.ring[1]} r={v.ring[2]} fill="none" stroke="#BFD4FA" strokeWidth="9" opacity="0.8" />
        {[0, 1, 2, 3, 4].flatMap((col) =>
          [0, 1, 2].map((row) => <circle key={`${col}-${row}`} cx={v.dots[0] + col * 8} cy={v.dots[1] + row * 8} r="1.3" fill="#A9C4F5" />),
        )}
        {/* A graduation cap: the university, not a subject. */}
        <path d="M80 26 L114 41 L80 56 L46 41 Z" fill="#2563EB" />
        <path d="M62 50 V62 C72 70 88 70 98 62 V50 L80 58 Z" fill="#1E3A8A" />
        <path d="M114 41 V62" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <circle cx="114" cy="64" r="3.4" fill="#F59E0B" />
      </svg>
    </div>
  );
}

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
   * undefined, a wrong-case name, a path, a URL) is ignored and the neutral fallback is shown instead.
   */
  posterKey?: unknown;
  /** The course code. Picks the neutral fallback design, so a course looks the same everywhere. */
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
 * Which picture: an uploaded poster if the course has one, else its built-in poster, else the neutral fallback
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
        <Fallback courseCode={courseCode} />
      )}
    </div>
  );
}
