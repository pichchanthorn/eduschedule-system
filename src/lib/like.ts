/**
 * Makes text safe to use inside a "contains" search. PostgreSQL's LIKE treats % (any text) and _ (any one character)
 * as wildcards and \ as the escape character, and Prisma's `contains` passes the text through unchanged: searching for
 * "%" would match everything and "_" would match any single character. Escaping them makes every character mean itself.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}
