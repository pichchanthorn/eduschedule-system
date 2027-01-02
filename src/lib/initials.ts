const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Titles written before a name, with or without a full stop ("Dr. ", "Prof. Dr. ", "Mrs "). */
const TITLES = /^(?:(?:dr|mr|mrs|ms|prof)(?:\.\s*|\s+))+/i;

/** The first letter of the first and last word of a name, without its title ("Dr. Sok Dara" -> "SD"). Whole characters, so Khmer marks stay attached. */
export function initialsOf(name: string): string {
  // A name that is nothing but a title keeps it, so there is still a letter to show.
  const bare = name.trim().replace(TITLES, "") || name.trim();
  const words = bare.split(/\s+/).filter(Boolean);
  const firstLetter = (word: string | undefined) => (word ? ([...graphemes.segment(word)][0]?.segment ?? "") : "");
  const letters = words.length > 1 ? firstLetter(words[0]) + firstLetter(words[words.length - 1]) : firstLetter(words[0]);
  return letters.toLocaleUpperCase() || "?";
}
