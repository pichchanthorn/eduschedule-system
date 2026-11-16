import { openActivityCsv } from "@/features/students/activity-log";
import { parseActivityQuery } from "@/features/students/activity-query";
import { StudentError } from "@/features/students/errors";
import { getCurrentUser } from "@/server/session";

function plain(status: number): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/admin/activity/export: the activity log as a UTF-8 CSV file, with exactly the records the search and the
 * filters in the address select (all of them, not one page). Administrators only: the session is checked here, and the
 * data function checks the role in the database again BEFORE the file starts, so a refusal is an ordinary error reply
 * and never a download that breaks half way. The file never contains a password, a hash or a token.
 */
export async function GET(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return plain(401);
  if (user.role !== "ADMIN" || user.mustChangePassword) return plain(403);

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const query = parseActivityQuery(params);

  let lines: AsyncGenerator<string, void, void>;
  try {
    lines = await openActivityCsv(user.id, query);
  } catch (error) {
    if (error instanceof StudentError && error.code === "FORBIDDEN") return plain(403);
    console.error("activity export failed", error instanceof Error ? error.name : "unknown");
    return plain(500);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await lines.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch (error) {
        console.error("activity export failed while streaming", error instanceof Error ? error.name : "unknown");
        controller.error(error);
      }
    },
    async cancel() {
      await lines.return();
    },
  });

  const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="activity-log-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
