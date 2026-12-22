/**
 * Course posters: the fixed list of poster keys, a safe parser, and the neutral fallback.
 *
 * Pure TypeScript: no database, no framework, no images. That keeps it safe to import from anywhere (a form
 * schema, a client component, a test). The artwork itself is mapped to these keys in
 * `components/course-poster.tsx`, from a fixed list of static imports, so a key coming from outside is only
 * ever compared with this list and is never turned into a file path or URL.
 */

/** The 12 posters, in the order the admin picker shows them. Each has `src/assets/course-posters/<key>.webp`. */
export const COURSE_POSTER_KEYS = [
  "programming",
  "database-systems",
  "web-development",
  "networking",
  "software-engineering",
  "information-systems",
  "business-management",
  "accounting",
  "marketing",
  "english-language",
  "mathematics",
  "computer-science",
] as const;

export type CoursePosterKey = (typeof COURSE_POSTER_KEYS)[number];

/** The shape every key has: lowercase words joined by single hyphens. Also the shape a future database CHECK can enforce. */
export const COURSE_POSTER_KEY_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const KEY_SET: ReadonlySet<string> = new Set(COURSE_POSTER_KEYS);

/**
 * Returns the key if, and only if, it is exactly one of the 12 known keys; otherwise null.
 * Exact match, so wrong casing ("Programming"), surrounding spaces, an empty string, a non-string, a path
 * ("../x", "/etc/passwd") or a URL are all rejected. Nothing is trimmed, lower-cased or "fixed up".
 */
export function toPosterKey(value: unknown): CoursePosterKey | null {
  return typeof value === "string" && KEY_SET.has(value) ? (value as CoursePosterKey) : null;
}

// --- Neutral fallback -------------------------------------------------------------------------------------------

/**
 * One neutral fallback design: a soft gradient, a ring, a halo and a dot grid, all in the 160 x 90 units of the
 * fallback drawing (see course-poster.tsx, which draws them with a graduation cap). The designs are about the
 * university in general and imply no subject. Every value is a constant; none comes from a course.
 */
export interface FallbackDesign {
  from: string;
  to: string;
  /** Centre x, centre y and radius of the ring. */
  ring: readonly [x: number, y: number, r: number];
  /** Centre x, centre y and radius of the soft white halo. */
  halo: readonly [x: number, y: number, r: number];
  /** Top-left corner of the dot grid. */
  dots: readonly [x: number, y: number];
}

/**
 * The six designs, in the six course colours of `globals.css` (`--tone-1` to `--tone-6`), and the single source of
 * truth for how many there are: the count below is this list's length, so the two can never disagree. The type says
 * the list has at least one design, which is what lets {@link fallbackDesign} always return one without a non-null
 * assertion. To add a design, add it here (and its pinned entry in the unit test); nothing else needs to change.
 */
export const FALLBACK_DESIGNS: readonly [FallbackDesign, ...FallbackDesign[]] = [
  { from: "#EEF0FD", to: "#D5D9FB", ring: [26, 12, 30], halo: [118, 70, 40], dots: [112, 52] },
  { from: "#FDF7EA", to: "#FBECCB", ring: [140, 82, 30], halo: [34, 24, 36], dots: [10, 8] },
  { from: "#ECF8F1", to: "#CFEEDD", ring: [136, 14, 28], halo: [30, 72, 38], dots: [14, 56] },
  { from: "#FCEFED", to: "#F8D8D2", ring: [18, 76, 30], halo: [128, 22, 34], dots: [114, 56] },
  { from: "#F1F9FE", to: "#DCF0FC", ring: [30, 20, 24], halo: [128, 74, 30], dots: [100, 8] },
  { from: "#F3EFFD", to: "#E2D8FA", ring: [128, 76, 26], halo: [30, 66, 40], dots: [10, 10] },
];

/** How many neutral fallback designs exist: always the length of {@link FALLBACK_DESIGNS}. */
export const FALLBACK_VARIANT_COUNT: number = FALLBACK_DESIGNS.length;

/**
 * The course code in its one comparable form: Unicode-normalised, with runs of whitespace collapsed, trimmed and
 * upper-cased. "cs 101", " CS  101 " and "CS 101" are the same course for the fallback.
 */
export function normalizeCourseCode(code: unknown): string {
  return typeof code === "string" ? code.normalize("NFKC").replace(/\s+/g, " ").trim().toUpperCase() : "";
}

/**
 * Which of the {@link FALLBACK_VARIANT_COUNT} neutral designs a course gets, from its code alone: 0 to 5.
 * A fixed hash (32-bit FNV-1a) of the normalised code, with no randomness and no clock, so the same course
 * always gets the same design on every page and every reload, on the server and in the browser.
 */
export function fallbackVariant(code: unknown): number {
  let hash = 0x811c9dc5;
  for (const char of normalizeCourseCode(code)) {
    for (let i = 0; i < char.length; i++) {
      hash ^= char.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash % FALLBACK_VARIANT_COUNT;
}

/** The neutral design a course gets: the one at {@link fallbackVariant}'s index. Always a real design, never undefined. */
export function fallbackDesign(code: unknown): FallbackDesign {
  return FALLBACK_DESIGNS[fallbackVariant(code)] ?? FALLBACK_DESIGNS[0];
}
