const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first letter of the first and last word of a name ("Sok Dara" -> "SD"). Whole characters, so Khmer marks stay attached. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const firstLetter = (word: string | undefined) => (word ? ([...graphemes.segment(word)][0]?.segment ?? "") : "");
  const letters = words.length > 1 ? firstLetter(words[0]) + firstLetter(words[words.length - 1]) : firstLetter(words[0]);
  return letters.toLocaleUpperCase() || "?";
}
