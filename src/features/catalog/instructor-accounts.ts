import "server-only";
import { randomUUID } from "node:crypto";
import { generateTemporaryPassword } from "@/features/auth/password";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";

// The account an instructor signs in with. It belongs to one entry in the list of instructors, which stays the one place where the name
// and the email address are changed (updateInstructor copies them to the account). ADMIN only; each function re-checks the actor in
// the database first. A temporary password is returned once: it is never stored in plaintext and never logged.

export interface InstructorAccountDto {
  /** The address they sign in with: the instructor's own. */
  email: string;
  /** False after an administrator turned sign-in off. */
  canSignIn: boolean;
  /** True until they have replaced the temporary password. */
  mustChangePassword: boolean;
}

export interface TemporaryPasswordDto {
  /** Shown to the administrator exactly once. */
  temporaryPassword: string;
}

async function newTemporaryPassword(): Promise<{ temporaryPassword: string; hash: string }> {
  const temporaryPassword = generateTemporaryPassword();
  return { temporaryPassword, hash: await (await auth.$context).password.hash(temporaryPassword) };
}

interface LockedInstructor {
  id: string;
  name: string;
  email: string | null;
  userId: string | null;
}

/** Locks the instructor's row until the transaction ends, so two administrators cannot change one account at the same time. */
async function lockInstructor(tx: Prisma.TransactionClient, id: string): Promise<LockedInstructor> {
  const rows = await tx.$queryRaw<LockedInstructor[]>`SELECT "id", "name", "email", "user_id" AS "userId" FROM "instructor" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw new CatalogError("NOT_FOUND");
  return rows[0];
}

async function lockAccountOf(tx: Prisma.TransactionClient, id: string): Promise<string> {
  const { userId } = await lockInstructor(tx, id);
  if (!userId) throw new CatalogError("NOT_FOUND");
  return userId;
}

/** The account of an instructor, or null when there is none (or no such instructor). ADMIN only. */
export async function findInstructorAccount(actorId: string, instructorId: string): Promise<InstructorAccountDto | null> {
  await assertAdmin(actorId);
  const row = await prisma.instructor.findUnique({
    where: { id: instructorId },
    select: { user: { select: { email: true, accountStatus: true, mustChangePassword: true } } },
  });
  if (!row?.user) return null;
  return { email: row.user.email, canSignIn: row.user.accountStatus === "ACTIVE", mustChangePassword: row.user.mustChangePassword };
}

/**
 * Give an instructor an account. ADMIN only. They sign in with their email address, so they need one (INSTRUCTOR_EMAIL_REQUIRED), and it
 * must not belong to another account (ACCOUNT_EMAIL_TAKEN): one account has one role. The password is temporary.
 */
export async function createInstructorAccount(actorId: string, instructorId: string): Promise<TemporaryPasswordDto> {
  await assertAdmin(actorId);
  const { temporaryPassword, hash } = await newTemporaryPassword();
  try {
    await prisma.$transaction(async (tx) => {
      const instructor = await lockInstructor(tx, instructorId);
      if (instructor.userId) throw new CatalogError("INSTRUCTOR_HAS_ACCOUNT");
      if (!instructor.email) throw new CatalogError("INSTRUCTOR_EMAIL_REQUIRED");
      const userId = randomUUID();
      await tx.user.create({
        data: { id: userId, name: instructor.name, email: instructor.email, emailVerified: false, role: "INSTRUCTOR", studentType: null, mustChangePassword: true },
      });
      await tx.account.create({ data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password: hash } });
      await tx.instructor.update({ where: { id: instructorId }, data: { userId } });
    });
  } catch (error) {
    // The only unique value here that can already exist is the email address of the new account.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CatalogError("ACCOUNT_EMAIL_TAKEN");
    throw error;
  }
  return { temporaryPassword };
}

/** Give an instructor a new temporary password. ADMIN only. The old one stops working and every device is signed out. */
export async function resetInstructorPassword(actorId: string, instructorId: string): Promise<TemporaryPasswordDto> {
  await assertAdmin(actorId);
  const { temporaryPassword, hash } = await newTemporaryPassword();
  await prisma.$transaction(async (tx) => {
    const userId = await lockAccountOf(tx, instructorId);
    await tx.account.updateMany({ where: { userId, providerId: "credential" }, data: { password: hash } });
    await tx.user.update({ where: { id: userId }, data: { mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId } });
  });
  return { temporaryPassword };
}

/**
 * Turn an instructor's sign-in off or on again. ADMIN only. Off signs out every device at once and refuses a new sign-in; the classes they
 * teach do not change. Asking for what is already so changes nothing.
 */
export async function setInstructorSignIn(actorId: string, instructorId: string, allowed: boolean): Promise<void> {
  await assertAdmin(actorId);
  await prisma.$transaction(async (tx) => {
    const id = await lockAccountOf(tx, instructorId);
    const now = new Date();
    if (allowed) {
      await tx.user.updateMany({ where: { id, accountStatus: "SUSPENDED" }, data: { accountStatus: "ACTIVE", reactivatedAt: now, reactivatedById: actorId } });
    } else {
      await tx.user.updateMany({ where: { id, accountStatus: "ACTIVE" }, data: { accountStatus: "SUSPENDED", suspendedAt: now, suspendedById: actorId } });
      await tx.session.deleteMany({ where: { userId: id } });
    }
  });
}
