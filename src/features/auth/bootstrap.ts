import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { AuthFlowError } from "./errors";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./schemas";
import { z } from "zod";

const adminInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  mustChangePassword: z.boolean(),
});

export type CreateAdminInput = z.input<typeof adminInputSchema>;

/**
 * Create an administrator account. Used ONLY by the `admin:create` script (operator action)
 * and by tests. There is deliberately no web route that can call this.
 */
export async function createAdminAccount(input: CreateAdminInput): Promise<{ userId: string; email: string }> {
  const parsed = adminInputSchema.safeParse(input);
  if (!parsed.success) throw new AuthFlowError("VALIDATION", parsed.error.issues.map((i) => i.path.join(".")).join(", "));
  const { name, email, password, mustChangePassword } = parsed.data;

  const passwordHash = await (await auth.$context).password.hash(password);
  const userId = randomUUID();

  try {
    await prisma.$transaction([
      prisma.user.create({
        data: { id: userId, name, email, emailVerified: false, role: "ADMIN", studentType: null, mustChangePassword },
      }),
      prisma.account.create({
        data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password: passwordHash },
      }),
    ]);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AuthFlowError("EMAIL_TAKEN");
    }
    throw error;
  }
  return { userId, email };
}
