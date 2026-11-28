import { systemClock } from "@/domain/registration";
import { cambodiaToday } from "@/domain/timezone";
import { CatalogError } from "@/features/catalog/errors";
import { coursesCsv, REPORT_EXPORTS, sectionsCsv, trendCsv, type ReportExportName } from "@/features/reports/csv";
import { parseReportQuery } from "@/features/reports/filters";
import { getCourseSummary, getTrendReport, listSectionReportRows, resolveReportScope } from "@/features/reports/reports";
import { getCurrentUser } from "@/server/session";

function plain(status: number): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/admin/reports/export?report=sections|courses|trend&term=...&type=...: one report as a UTF-8 CSV file, for exactly the
 * filters in the address. Administrators only: the session is checked here, and the data functions check the role in the
 * database again BEFORE any file starts, so a refusal is an ordinary error reply, never a half-written download. The files hold
 * counts only (see csv.ts): no student name, email, ID or any other personal data. Read-only.
 */
export async function GET(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return plain(401);
  if (user.role !== "ADMIN" || user.mustChangePassword) return plain(403);

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const report = (REPORT_EXPORTS as readonly string[]).includes(params.report ?? "") ? (params.report as ReportExportName) : null;
  if (!report) return plain(400);

  const query = parseReportQuery(params);
  const clock = systemClock;
  let body: string;
  try {
    const { scope } = await resolveReportScope(user.id, query, { clock });
    if (report === "sections") body = sectionsCsv(await listSectionReportRows(user.id, scope, query.table));
    else if (report === "courses") body = coursesCsv(await getCourseSummary(user.id, scope));
    else body = trendCsv(await getTrendReport(user.id, scope, { clock }));
  } catch (error) {
    if (error instanceof CatalogError && (error.code === "FORBIDDEN" || error.code === "UNAUTHENTICATED")) return plain(403);
    console.error("report export failed", error instanceof Error ? error.name : "unknown");
    return plain(500);
  }

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="report-${report}-${cambodiaToday(clock())}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
