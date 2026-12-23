/** One comparable form of a text: composed Unicode (Khmer and accented letters can be typed in more than one way), lower case. */
const comparable = (text: string) => text.normalize("NFKC").toLowerCase();

/** Does the text hold every word of the query, in any order? An empty query matches everything. */
export function matchesSearch(text: string, query: string): boolean {
  const target = comparable(text);
  return comparable(query)
    .split(/\s+/)
    .every((word) => target.includes(word));
}
