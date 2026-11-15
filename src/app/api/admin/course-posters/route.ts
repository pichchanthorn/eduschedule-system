import { assertAdmin } from "@/features/catalog/authorization";
import { errorResponse, isSameOriginRequest, jsonError, jsonOk, posterUrl } from "@/features/catalog/poster-upload/http";
import { POSTER_MAX_UPLOAD_BYTES } from "@/features/catalog/poster-upload/limits";
import { createPosterUpload } from "@/features/catalog/poster-upload/posters";
import { processPosterImage } from "@/features/catalog/poster-upload/process-image";
import { readLimitedBody } from "@/features/catalog/poster-upload/read-limited-body";
import { getCurrentUser } from "@/server/session";

/**
 * POST /api/admin/course-posters: an administrator uploads a picture for a course poster.
 *
 * The body is the picture itself (JPEG, PNG or WebP, up to 3 MiB). Nothing in the request is trusted except the bytes:
 * the owner is the signed-in administrator, found from the session cookie and re-checked in the database, never a
 * field, header or query value from the client. The real file type is judged from the bytes, not from Content-Type.
 *
 * The reply is { ok: true, data: { uploadId, largeUrl, smallUrl, width, height } } with status 201, or
 * { ok: false, error: { code } } with the matching status. The upload is not attached to a course yet: the course
 * form claims it when the course is saved.
 */
export async function POST(request: Request): Promise<Response> {
  // Another website must not be able to make an administrator's browser upload for them.
  if (!isSameOriginRequest(request)) return jsonError("FORBIDDEN");

  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");
    // The role comes from the database, not from the session object. A student never gets as far as sending a picture.
    await assertAdmin(user.id);

    const bytes = await readLimitedBody(request.body, {
      maxBytes: POSTER_MAX_UPLOAD_BYTES,
      contentLength: request.headers.get("content-length"),
    });
    const poster = await processPosterImage(bytes);
    const { id } = await createPosterUpload(user.id, poster);

    return jsonOk(
      {
        uploadId: id,
        largeUrl: posterUrl(id, "large"),
        smallUrl: posterUrl(id, "small"),
        width: poster.large.width,
        height: poster.large.height,
      },
      201,
    );
  } catch (error) {
    return errorResponse(error, "poster upload failed");
  }
}
