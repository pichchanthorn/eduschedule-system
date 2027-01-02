/**
 * Khmer is written without spaces, so a browser breaks a line wherever its dictionary sees two words. It cuts compounds and loan words in
 * the middle ("របាយ|ការណ៍", "ដេ|ប៉ាតឺ|ម៉ង់"), which shows on a phone. CSS cannot forbid only those breaks, so the words below are
 * joined with U+2060 WORD JOINER: invisible, with no width, and a line never breaks there. `|` marks where a browser would break.
 */
const WORDS = [
  "ដេ|ប៉ាតឺ|ម៉ង់",
  "សាកល|វិទ្យាល័យ",
  "សាស្ត្រា|ចារ្យ",
  "កាល|បរិច្ឆេទ",
  "កាល|វិភាគ",
  "របាយ|ការណ៍",
  "មុខ|វិជ្ជា",
  "ពាក្យ|សម្ងាត់",
  "អ្នក|គ្រប់|គ្រង",
  "សេចក្តី|ប្រកាស",
  "ចំណង|ជើង",
  "ចុះ|ឈ្មោះ",
  "វត្ត|មាន",
  "សកម្ម|ភាព",
  "បន្ទប់|រៀន",
  "មក|កាន់",
] as const;

const JOINER = "\u2060";
const JOINED = new Map(WORDS.map((word) => [word.replaceAll("|", ""), word.replaceAll("|", JOINER)]));
const PATTERN = new RegExp([...JOINED.keys()].join("|"), "g");

/** The text with the words above kept whole. Only for what people read: never for a value that is stored, compared or exported. */
export function keepKhmerWords(text: string): string {
  return text.replace(PATTERN, (word) => JOINED.get(word) ?? word);
}

/** The same for every text in a messages file. */
export function keepKhmerWordsIn<T>(messages: T): T {
  if (typeof messages === "string") return keepKhmerWords(messages) as T;
  if (Array.isArray(messages)) return messages.map(keepKhmerWordsIn) as T;
  if (messages && typeof messages === "object") return Object.fromEntries(Object.entries(messages).map(([key, value]) => [key, keepKhmerWordsIn(value)])) as T;
  return messages;
}
