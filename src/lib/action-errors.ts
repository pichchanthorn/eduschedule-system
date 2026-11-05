/**
 * Turns zod issues into one message per form field, keyed by the first path segment.
 * The first issue for a field wins; an issue with no path is reported under "form".
 *
 * This lives in a plain module on purpose: a "use server" file may only export async
 * functions, and this one is synchronous, so it cannot be exported from an actions file.
 */
export function fieldErrorsOf(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
