/**
 * Optional, owner-supplied format rule for BBU student IDs.
 * No format is assumed. When no pattern is configured, any ID passes this check.
 */

/** Compiles a pattern that must match the WHOLE ID (anchors are added, so do not write ^ or $). */
export function compileStudentIdPattern(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`, "u");
}

export function matchesStudentIdPattern(id: string, pattern?: string | undefined): boolean {
  if (!pattern) return true;
  return compileStudentIdPattern(pattern).test(id);
}
