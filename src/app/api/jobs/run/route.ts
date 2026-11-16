import { runDueJobs } from "@/features/announcements/jobs";
import { getEnv } from "@/lib/env";
import { isAuthorizedJobRequest } from "@/server/jobs-auth";

/**
 * POST /api/jobs/run: the scheduler's entry point (call it about once a minute with a cron service). It publishes due
 * announcements, archives expired ones, retries due emails and removes notifications older than 90 days.
 *
 * It is off (a plain 404) unless JOBS_SECRET is set, and every call must send "Authorization: Bearer <JOBS_SECRET>". It
 * is not for browsers: there is no session, no cookie and no CORS. It is safe to call more often than needed, or twice at
 * once: every step takes a lock or an atomic claim first.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = getEnv().JOBS_SECRET;
  if (!secret) return new Response(null, { status: 404 });
  if (!isAuthorizedJobRequest(request.headers.get("authorization"), secret)) {
    return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" } });
  }
  try {
    const summary = await runDueJobs();
    return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // The type only: never a message, which could hold details.
    console.error("scheduled jobs failed", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "JOBS_FAILED" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
