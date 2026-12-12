import { jsonError } from "@/features/catalog/poster-upload/http";
import { readUserPhoto } from "@/features/students/photos";
import { getCurrentUser } from "@/server/session";

/**
 * GET /api/students/<id>/photo: a profile photo as WebP (the name is from when only students had a photo; the route also serves
 * an administrator's own). Only for a signed-in user: everyone may see their own photo, and an administrator may see any
 * student's. Anything else (including no photo) is a plain 404.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return jsonError("NOT_FOUND");
    const bytes = await readUserPhoto(user.id, id);
    if (!bytes) return jsonError("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { "Content-Type": "image/webp", "Content-Length": String(bytes.byteLength), "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    console.error("student photo read failed", error instanceof Error ? error.name : "unknown");
    return jsonError("UNKNOWN");
  }
}
