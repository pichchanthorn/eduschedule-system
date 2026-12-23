/** Every code has a message under the "errors" namespace in messages/{km,en}.json. */
export type MaterialErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "NOT_FOUND"
  | "SECTION_CANCELLED"
  /** The section already has as many materials as it can hold. */
  | "MATERIALS_FULL"
  /** This site's database has no table for materials yet: its migration has not been run. */
  | "MATERIALS_NOT_READY"
  | "BUSY"
  | "UNKNOWN";

export class MaterialError extends Error {
  constructor(
    public readonly code: MaterialErrorCode,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(code);
    this.name = "MaterialError";
  }
}

export type MaterialActionResult = { ok: true } | { ok: false; error: { code: MaterialErrorCode; fieldErrors?: Record<string, string> } };
