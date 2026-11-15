import { errorResponse, isPosterVariant, isUuid, jsonError, posterImageResponse } from "@/features/catalog/poster-upload/http";
import { readPosterForViewer } from "@/features/catalog/poster-upload/posters";
import { getCurrentUser } from "@/server/session";

/**
 * GET /api/course-posters/<upload id>/<large|small>: one picture of an uploaded course poster, as WebP.
 *
 * Only for signed-in users, and the check comes first: a visitor who is not signed in learns nothing about which ids
 * exist. An administrator may see any upload (the preview before a course is saved); a student only an upload that a
 * course uses. Anything that is not there for this viewer is a plain 404, whatever the reason.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string; variant: string }> }): Promise<Response> {
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");

    const { id, variant } = await context.params;
    if (!isUuid(id) || !isPosterVariant(variant)) return jsonError("NOT_FOUND");

    // The viewer's role is read from the database in here, not taken from the session object.
    const poster = await readPosterForViewer(user.id, id, variant);
    if (!poster) return jsonError("NOT_FOUND");
    return posterImageResponse(poster.bytes);
  } catch (error) {
    return errorResponse(error, "poster read failed");
  }
}
