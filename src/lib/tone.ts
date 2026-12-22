// The six soft colours behind class blocks, course codes and icon tiles. They are decoration: the course code is always
// written next to them, and text on them uses the ordinary text colours (contrast checked in globals.css).
// Literal class names, so Tailwind finds them.
export const TONES = ["bg-tone-1", "bg-tone-2", "bg-tone-3", "bg-tone-4", "bg-tone-5", "bg-tone-6"] as const;

/** Chosen so that the demo's six courses get six different tones. */
const MULTIPLIER = 147;

/** The tone at a position in a row of tiles. */
export function toneAt(index: number): string {
  return TONES[index % TONES.length]!;
}

/** The tone of a course: worked out from its code, so a course has the same colour on every page. Two courses can share one. */
export function courseTone(code: string): string {
  let hash = 0;
  for (const char of code) hash = (hash * MULTIPLIER + char.codePointAt(0)!) % 65521;
  return TONES[hash % TONES.length]!;
}
