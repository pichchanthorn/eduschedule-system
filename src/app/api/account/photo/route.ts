import { isSameOriginRequest, jsonError, jsonOk } from "@/features/catalog/poster-upload/http";
import { readLimitedBody } from "@/features/catalog/poster-upload/read-limited-body";
import { photoUploadError } from "@/features/students/photo-http";
import { setOwnPhoto } from "@/features/students/photos";
import { PHOTO_MAX_BYTES } from "@/features/students/schemas";
import { getCurrentUser } from "@/server/session";

/**
 * POST /api/account/photo: the signed-in user sets their OWN profile photo (a student or an administrator). The body is the
 * picture itself (JPEG, PNG or WebP, up to 5 MB); the real type is judged from the bytes. There is no id in the address and
 * none in the body: the account that is changed is always the signed-in one, re-checked in the database, so nobody can use this
 * route to change someone else's photo. Reply: { ok: true, data: { photoFile } } or { ok: false, error: { code } }.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return jsonError("FORBIDDEN");
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");

    const bytes = await readLimitedBody(request.body, { maxBytes: PHOTO_MAX_BYTES, contentLength: request.headers.get("content-length") });
    const { photoFile } = await setOwnPhoto(user.id, bytes);
    return jsonOk({ photoFile }, 201);
  } catch (error) {
    return photoUploadError(error);
  }
}
