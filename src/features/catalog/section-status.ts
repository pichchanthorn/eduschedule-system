import type { SectionStatus } from "@/domain/catalog";

/** The badge colour for each section status (Badge variants). Shared by the list and the edit page. */
export const SECTION_STATUS_VARIANT = {
  DRAFT: "secondary",
  PUBLISHED: "success",
  CANCELLED: "destructive",
} as const satisfies Record<SectionStatus, "secondary" | "success" | "destructive">;
