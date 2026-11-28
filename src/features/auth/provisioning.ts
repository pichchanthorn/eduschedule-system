import { randomUUID } from "node:crypto";
import { matchesStudentIdPattern } from "@/domain/student-id";
import { Prisma } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { AuthFlowError } from "./errors";
import { generateTemporaryPassword } from "./password";
import { provisionBbuStudentSchema, type ProvisionBbuStudentInput } from "./schemas";

export interface ProvisionedStudent {
  userId: string;
  name: string;
  email: string;
  /** The official BBU ID that was entered (stored as the University ID). */
  bbuStudentId: string;
  /** The EduSchedule student ID the database assigned. */
  systemStudentId: string | null;
  /** Shown to the admin exactly once. Never stored in plaintext, never logged. */
  temporaryPassword: string;
}

/**
 * Create a verified BBU student account. ADMIN ONLY.
 *
 * Authorization is re-checked against the database here (not trusted from the caller),
 * so this function is safe even if a future caller forgets its own check.
 * Being created through this function is what makes an account "verified BBU":
 * it records the verifying admin and the time. Nothing about the email domain is used.
 */
export interface ProvisionOptions {
  /** Overrides BBU_STUDENT_ID_PATTERN (mainly for tests). Unset means: use the environment. */
  studentIdPattern?: string | undefined;
}

export async function provisionBbuStudent(
  actorId: string,
  rawInput: ProvisionBbuStudentInput,
  options: ProvisionOptions = {},
): Promise<ProvisionedStudent> {
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { role: true } });
  if (!actor || actor.role !== "ADMIN") throw new AuthFlowError("FORBIDDEN");

  const parsed = provisionBbuStudentSchema.safeParse(rawInput);
  if (!parsed.success) throw new AuthFlowError("VALIDATION");
  const { name, email, bbuStudentId } = parsed.data;

  const pattern = options.studentIdPattern !== undefined ? options.studentIdPattern : getEnv().BBU_STUDENT_ID_PATTERN;
  if (!matchesStudentIdPattern(bbuStudentId, pattern)) throw new AuthFlowError("INVALID_STUDENT_ID");

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await (await auth.$context).password.hash(temporaryPassword);

  const userId = randomUUID();
  const now = new Date();

  try {
    await prisma.$transaction([
      prisma.user.create({
        data: {
          id: userId,
          name,
          email,
          emailVerified: false,
          role: "STUDENT",
          studentType: "BBU",
          universityStudentId: bbuStudentId,
          bbuVerifiedAt: now,
          bbuVerifiedById: actorId,
          mustChangePassword: true,
        },
      }),
      prisma.account.create({
        data: {
          id: randomUUID(),
          accountId: userId,
          providerId: "credential",
          userId,
          password: passwordHash,
        },
      }),
    ]);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = JSON.stringify(error.meta ?? {});
      if (target.includes("university_student_id") || target.includes("bbuStudentId")) {
        throw new AuthFlowError("STUDENT_ID_TAKEN");
      }
      throw new AuthFlowError("EMAIL_TAKEN");
    }
    throw error;
  }

  // The system ID is assigned by the database when the row is inserted; it is read back, never supplied.
  const { systemStudentId } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { systemStudentId: true } });
  return { userId, name, email, bbuStudentId, systemStudentId, temporaryPassword };
}
