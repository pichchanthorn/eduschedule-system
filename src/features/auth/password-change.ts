import { APIError } from "better-auth/api";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { AuthFlowError } from "./errors";
import { changePasswordSchema } from "./schemas";

/**
 * Change a signed-in user's password and clear the forced-change flag.
 * `requestHeaders` must carry the user's session cookie. The new password is hashed by
 * Better Auth; other sessions are revoked.
 */
export async function changeOwnPassword(params: {
  requestHeaders: Headers;
  userId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const parsed = changePasswordSchema.safeParse({
    currentPassword: params.currentPassword,
    newPassword: params.newPassword,
    confirmPassword: params.newPassword,
  });
  if (!parsed.success) throw new AuthFlowError("VALIDATION");

  try {
    await auth.api.changePassword({
      headers: params.requestHeaders,
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: true,
      },
    });
  } catch (error) {
    if (error instanceof APIError) {
      const code = (error.body as { code?: string } | undefined)?.code;
      if (code === "INVALID_PASSWORD") throw new AuthFlowError("WRONG_CURRENT_PASSWORD");
      if (error.statusCode === 401) throw new AuthFlowError("UNAUTHENTICATED");
    }
    throw error;
  }

  await prisma.user.update({ where: { id: params.userId }, data: { mustChangePassword: false } });
}
