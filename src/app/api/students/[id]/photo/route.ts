import { jsonError } from "@/features/catalog/poster-upload/http";
import { readStudentPhoto } from "@/features/students/photos";
import { getCurrentUser } from "@/server/session";

/**
 * GET /api/students/<id>/photo: a student's profile photo as WebP. Only for a signed-in user: an administrator may see
 * any student's photo, a student only their own. Anything else (including no photo) is a plain 404.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const user = await getCurrentUser();
    if (!user) return jsonError("UNAUTHENTICATED");
    if (user.mustChangePassword) return jsonError("FORBIDDEN");
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return jsonError("NOT_FOUND");
    const bytes = await readStudentPhoto(user.id, id);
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
