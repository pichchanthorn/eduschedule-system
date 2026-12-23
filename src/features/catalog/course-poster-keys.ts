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

/** How many neutral photos exist: each has `src/assets/course-posters/neutral/<name>.webp`, listed in `components/course-poster.tsx`. */
export const FALLBACK_VARIANT_COUNT = 6;

/**
 * The course code in its one comparable form: Unicode-normalised, with runs of whitespace collapsed, trimmed and
 * upper-cased. "cs 101", " CS  101 " and "CS 101" are the same course for the fallback.
 */
export function normalizeCourseCode(code: unknown): string {
  return typeof code === "string" ? code.normalize("NFKC").replace(/\s+/g, " ").trim().toUpperCase() : "";
}

/**
 * Which of the {@link FALLBACK_VARIANT_COUNT} neutral photos a course gets, from its code alone: 0 to 5.
 * A fixed hash (32-bit FNV-1a) of the normalised code, with no randomness and no clock, so the same course
 * always gets the same photo on every page and every reload, on the server and in the browser.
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
