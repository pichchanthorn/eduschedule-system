/** Class materials: links a section's students can open. The limits and the rule for an address; no database and no session here. */

export const MATERIAL_KINDS = ["SLIDES", "VIDEO", "READING", "OTHER"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

// The database holds the same three lengths (the CHECKs in the section_materials migration).
export const MATERIAL_TITLE_MAX = 120;
export const MATERIAL_NOTE_MAX = 300;
export const MATERIAL_URL_MAX = 2000;
/** More than a term needs; it only keeps one section from being filled without end. */
export const MATERIALS_PER_SECTION = 30;

/**
 * The address to store for what somebody typed, or null when it is not a link that is safe to give to students: https only (so never
 * javascript:, data: or file:), a real host name, and no user name or password inside, which can make one site look like another.
 * The result is the browser's own reading of the text, so what is checked here is exactly what is opened later.
 */
export function readMaterialUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(url.hostname)) return null;
  return url.href;
}

/** The site a stored link goes to, shown beside it so that people know where they are going. */
export function materialHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/** One line of plain text: control and direction-changing characters are dropped (they can disguise a name), and spaces are single. */
export function cleanLine(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, "").trim();
}
