import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { homePathFor, type Role, type StudentType } from "@/domain/account";
import { selfRegistrationEligibility } from "@/domain/registration";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  studentType: StudentType | null;
  /** The EduSchedule student ID (null for everyone but students). */
  systemStudentId: string | null;
  /** The official university ID of a BBU student, when they have one. */
  universityStudentId: string | null;
  bbuVerifiedAt: Date | null;
  mustChangePassword: boolean;
  /** The profile photo's file name (also the cache key of its picture), or null when there is none. */
  photoFile: string | null;
}

/**
 * The signed-in user, read fresh from the database (not from the cookie cache) so that
 * role, verification and password-change state can never be stale. Null if signed out.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      studentType: true,
      systemStudentId: true,
      universityStudentId: true,
      bbuVerifiedAt: true,
      mustChangePassword: true,
      photoFile: true,
      accountStatus: true,
    },
  });
  // A suspended account is treated as signed out on every request, even if a session cookie somehow still exists.
  if (!user || user.accountStatus === "SUSPENDED") return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    studentType: user.studentType,
    systemStudentId: user.systemStudentId,
    universityStudentId: user.universityStudentId,
    bbuVerifiedAt: user.bbuVerifiedAt,
    mustChangePassword: user.mustChangePassword,
    photoFile: user.photoFile,
  };
});

interface RequireOptions {
  /** Allow a user who still has to change their temporary password (the change-password page). */
  allowPasswordChangePending?: boolean;
}

/** For pages: redirect to login when signed out, or to change-password when required. */
export async function requireUser(options: RequireOptions = {}): Promise<CurrentUser> {
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  if (user.mustChangePassword && !options.allowPasswordChangePending) {
    return redirect({ href: "/change-password", locale });
  }
  return user;
}

/** For admin pages: signed in, password changed, and role ADMIN. Otherwise redirect. */
export async function requireAdmin(): Promise<CurrentUser> {
  const locale = await getLocale();
  const user = await requireUser();
  if (user.role !== "ADMIN") return redirect({ href: "/account", locale });
  return user;
}

/** For an instructor's pages: signed in, password changed, and role INSTRUCTOR. Everyone else goes to their own area. */
export async function requireInstructor(): Promise<CurrentUser> {
  const locale = await getLocale();
  const user = await requireUser();
  if (user.role !== "INSTRUCTOR") return redirect({ href: homePathFor(user), locale });
  return user;
}

/**
 * For student pages: signed in, password changed, and an account that may register itself. Signed-out
 * users go to login, users with a temporary password to change-password (both through requireUser), and
 * administrators and instructors to their own area. Eligibility is the domain's own rule, the one the registration data
 * layer applies, so a page never lets through an account the actions would refuse.
 */
export async function requireStudent(): Promise<CurrentUser> {
  const locale = await getLocale();
  const user = await requireUser();
  if (user.role !== "STUDENT") return redirect({ href: homePathFor(user), locale });
  if (!selfRegistrationEligibility(user).eligible) return redirect({ href: "/account", locale });
  return user;
}
