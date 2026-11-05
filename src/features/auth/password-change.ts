import { APIError } from "better-auth/api";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { guardedAttempt, type Bucket } from "@/server/rate-limit/attempts";
import { bucketKey } from "@/server/rate-limit/keys";
import { getRateLimitRuntime, type RateLimitRuntime } from "@/server/rate-limit/runtime";
import { AuthFlowError } from "./errors";
import { changePasswordSchema } from "./schemas";

function isWrongCurrentPassword(error: unknown): boolean {
  return error instanceof APIError && (error.body as { code?: string } | undefined)?.code === "INVALID_PASSWORD";
}

/**
 * Change a signed-in user's password and clear the forced-change flag.
 * `requestHeaders` must carry the user's session cookie. The new password is hashed by
 * Better Auth; other sessions are revoked.
 *
 * Wrong "current password" guesses are limited per user (shared with the HTTP route, which is
 * guarded by the same bucket), because the server-action path never went through the HTTP limiter.
 */
export async function changeOwnPassword(params: {
  requestHeaders: Headers;
  userId: string;
  currentPassword: string;
  newPassword: string;
  /** Test seam. Defaults to the production wiring. */
  limiter?: Pick<RateLimitRuntime, "store" | "secret" | "policy">;
}): Promise<void> {
  const parsed = changePasswordSchema.safeParse({
    currentPassword: params.currentPassword,
    newPassword: params.newPassword,
    confirmPassword: params.newPassword,
  });
  if (!parsed.success) throw new AuthFlowError("VALIDATION");

  const limiter = params.limiter ?? getRateLimitRuntime();
  const bucket: Bucket = {
    key: bucketKey(limiter.secret, "cp-user", params.userId),
    ...limiter.policy.changePasswordUser,
    onSuccess: "reset",
  };

  try {
    const result = await guardedAttempt(
      limiter.store,
      [bucket],
      () =>
        auth.api.changePassword({
          headers: params.requestHeaders,
          body: {
            currentPassword: parsed.data.currentPassword,
            newPassword: parsed.data.newPassword,
            revokeOtherSessions: true,
          },
        }),
      (r) => ("error" in r ? (isWrongCurrentPassword(r.error) ? "failure" : "neutral") : "success"),
    );
    if (result.blocked) throw new AuthFlowError("TOO_MANY_REQUESTS");
  } catch (error) {
    if (error instanceof AuthFlowError) throw error;
    if (error instanceof APIError) {
      if (isWrongCurrentPassword(error)) throw new AuthFlowError("WRONG_CURRENT_PASSWORD");
      if (error.statusCode === 401) throw new AuthFlowError("UNAUTHENTICATED");
    }
    throw error;
  }

  await prisma.user.update({ where: { id: params.userId }, data: { mustChangePassword: false } });
}
