import { isPosterUploadError } from "@/features/catalog/poster-upload/errors";
import { isSameOriginRequest, isUuid, jsonError, jsonOk, type PosterHttpErrorCode } from "@/features/catalog/poster-upload/http";
import { readLimitedBody } from "@/features/catalog/poster-upload/read-limited-body";
import { StudentError } from "@/features/students/errors";
import { setStudentPhoto } from "@/features/students/photos";
import { PHOTO_MAX_BYTES } from "@/features/students/schemas";
import { getCurrentUser } from "@/server/session";

const PHOTO_CODES: Record<string, PosterHttpErrorCode> = {
  photoTooLarge: "TOO_LARGE",
  photoUnsupported: "UNSUPPORTED_TYPE",
  photoUnreadable: "UNREADABLE",
};

/**
 * POST /api/admin/students/<id>/photo: an administrator sets a student's profile photo. The body is the picture itself
 * (JPEG, PNG or WebP, up to 5 MB); the real type is judged from the bytes. The administrator is the signed-in user,
 * re-checked in the database; nothing in the request names who is acting. Reply: { ok: true, data: { photoFile } } or
 * { ok: false, error: { code } }.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOriginRequest(request)) return jsonError("FORBIDDEN");
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");
    const { id } = await context.params;
    if (!isUuid(id) && !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return jsonError("NOT_FOUND");

    const bytes = await readLimitedBody(request.body, { maxBytes: PHOTO_MAX_BYTES, contentLength: request.headers.get("content-length") });
    const { photoFile } = await setStudentPhoto(user.id, id, bytes);
    return jsonOk({ photoFile }, 201);
  } catch (error) {
    if (isPosterUploadError(error)) return jsonError(error.code === "PROCESSING_FAILED" ? "UNKNOWN" : error.code);
    if (error instanceof StudentError) {
      if (error.code === "FORBIDDEN") return jsonError("FORBIDDEN");
      if (error.code === "NOT_FOUND") return jsonError("NOT_FOUND");
      const key = error.fieldErrors?.photo;
      if (key && PHOTO_CODES[key]) return jsonError(PHOTO_CODES[key]!);
    }
    console.error("student photo upload failed", error instanceof Error ? error.name : "unknown");
    return jsonError("UNKNOWN");
  }
}
