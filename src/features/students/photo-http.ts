import "server-only";
import { isPosterUploadError } from "@/features/catalog/poster-upload/errors";
import { jsonError, type PosterHttpErrorCode } from "@/features/catalog/poster-upload/http";
import { StudentError } from "./errors";

const PHOTO_CODES: Record<string, PosterHttpErrorCode> = {
  photoTooLarge: "TOO_LARGE",
  photoUnsupported: "UNSUPPORTED_TYPE",
  photoUnreadable: "UNREADABLE",
};

/**
 * The reply for a failed photo upload, shared by the administrator's route and the account route: only a typed code ever
 * leaves the server (never a path, a message or a stack), and anything unexpected is logged by its type alone.
 */
export function photoUploadError(error: unknown): Response {
  if (isPosterUploadError(error)) return jsonError(error.code === "PROCESSING_FAILED" ? "UNKNOWN" : error.code);
  if (error instanceof StudentError) {
    if (error.code === "FORBIDDEN") return jsonError("FORBIDDEN");
    if (error.code === "NOT_FOUND") return jsonError("NOT_FOUND");
    const key = error.fieldErrors?.photo;
    if (key && PHOTO_CODES[key]) return jsonError(PHOTO_CODES[key]!);
  }
  console.error("profile photo upload failed", error instanceof Error ? error.name : "unknown");
  return jsonError("UNKNOWN");
}
