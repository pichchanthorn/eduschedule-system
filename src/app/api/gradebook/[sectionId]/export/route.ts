import { systemClock } from "@/domain/registration";
import { cambodiaToday } from "@/domain/timezone";
import { gradebookCsv } from "@/features/gradebook/csv";
import { GradebookError } from "@/features/gradebook/errors";
import { getGradebook } from "@/features/gradebook/gradebook";
import { getCurrentUser } from "@/server/session";

function plain(status: number): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/** Only what every system accepts in a file name. */
const fileSafe = (text: string) => text.replace(/[^A-Za-z0-9-]+/g, "-");

/**
 * GET /api/gradebook/<section id>/export: the attendance and scores of one section as a UTF-8 CSV file, for an administrator or the
 * instructor who teaches it (getGradebook checks that in the database). Read-only.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ sectionId: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return plain(401);

  try {
    const book = await getGradebook(user.id, (await params).sectionId);
    const { course, sectionCode, term } = book.section;
    const name = [course.code, sectionCode, term.code].map(fileSafe).join("-");
    return new Response(gradebookCsv(book), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="class-${name}-${cambodiaToday(systemClock())}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof GradebookError) return plain(error.code === "FORBIDDEN" ? 403 : error.code === "NOT_READY" ? 503 : 404);
    console.error("gradebook export failed", error instanceof Error ? error.name : "unknown");
    return plain(500);
  }
}
