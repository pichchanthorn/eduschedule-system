/**
 * The title to show for a locale. Khmer is shown when a Khmer title exists, otherwise the
 * English title is the fallback. English never shows the Khmer title.
 */
export function localizedTitle(titleEn: string, titleKm: string | null | undefined, locale: string): string {
  if (locale === "km") {
    const khmer = titleKm?.trim();
    if (khmer) return khmer;
  }
  return titleEn;
}

// --- Section lifecycle ---------------------------------------------------------------------------

export type SectionStatus = "DRAFT" | "PUBLISHED" | "CANCELLED";

export const SECTION_STATUSES: readonly SectionStatus[] = ["DRAFT", "PUBLISHED", "CANCELLED"];

/**
 * Every allowed status change, and nothing else:
 *   DRAFT -> PUBLISHED, DRAFT -> CANCELLED, PUBLISHED -> CANCELLED.
 * There is no way back to DRAFT (no unpublish), and CANCELLED is final.
 * The database does not enforce this; the data layer applies it, and the tests pin it.
 */
const ALLOWED_TRANSITIONS: Readonly<Record<SectionStatus, readonly SectionStatus[]>> = {
  DRAFT: ["PUBLISHED", "CANCELLED"],
  PUBLISHED: ["CANCELLED"],
  CANCELLED: [],
};

export function canTransition(from: SectionStatus, to: SectionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** The statuses a section may currently have for a change to `to` to be allowed. */
export function sourcesFor(to: SectionStatus): SectionStatus[] {
  return SECTION_STATUSES.filter((from) => canTransition(from, to));
}

export type SectionField = "courseId" | "termId" | "sectionCode" | "capacity";

/**
 * The fields an admin may change on a section in each status.
 * A draft is fully editable. A published section may change its capacity only: course, term and
 * section code are locked. A cancelled section is read-only. Status itself never changes through an
 * edit; only the publish and cancel actions move it.
 */
export function editableSectionFields(status: SectionStatus): readonly SectionField[] {
  switch (status) {
    case "DRAFT":
      return ["courseId", "termId", "sectionCode", "capacity"];
    case "PUBLISHED":
      return ["capacity"];
    case "CANCELLED":
      return [];
  }
}

// --- List filters --------------------------------------------------------------------------------

const MAX_FILTER_ID_LENGTH = 100;

/**
 * Reads an id from a URL query value. Anything that is not one plain, non-empty, reasonably short
 * string (missing, repeated, blank) means "no filter". It is only ever used as a database query
 * value, never trusted or echoed, so an unknown id simply matches nothing.
 */
export function parseIdFilter(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_FILTER_ID_LENGTH) return undefined;
  return trimmed;
}
