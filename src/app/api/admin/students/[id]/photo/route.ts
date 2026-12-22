import { isSameOriginRequest, isUuid, jsonError, jsonOk } from "@/features/catalog/poster-upload/http";
import { readLimitedBody } from "@/features/catalog/poster-upload/read-limited-body";
import { photoUploadError } from "@/features/students/photo-http";
import { setStudentPhoto } from "@/features/students/photos";
import { PHOTO_MAX_BYTES } from "@/features/students/schemas";
import { getCurrentUser } from "@/server/session";

/**
 * POST /api/admin/students/<id>/photo: an administrator sets a student's profile photo. The body is the picture itself
 * (JPEG, PNG or WebP, up to 4 MB); the real type is judged from the bytes. The administrator is the signed-in user,
 * re-checked in the database; nothing in the request names who is acting. Reply: { ok: true, data: { photoFile } } or
 * { ok: false, error: { code } }. (A person's own photo goes through POST /api/account/photo instead.)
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
    return photoUploadError(error);
  }
}
