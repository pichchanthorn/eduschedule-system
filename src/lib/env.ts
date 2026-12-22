import "server-only";
import { z } from "zod";
import { DEFAULT_BBU_EMAIL_DOMAINS, parseEmailDomains } from "@/domain/bbu-email";
import { compileStudentIdPattern } from "@/domain/student-id";
import { EMAIL_PROVIDERS, validateEmailConfig } from "@/server/email/config";
import { parseProxyTrust } from "@/server/rate-limit/client-ip";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters (try: openssl rand -base64 32)"),
  BETTER_AUTH_URL: z.url("BETTER_AUTH_URL must be a full URL, e.g. http://localhost:3000"),
  // Optional. Where the client IP may be read from for rate limiting. Unset = trust no forwarding header.
  TRUSTED_PROXY_HEADER: z
    .string()
    .optional()
    .transform((v) => v?.trim().toLowerCase() || undefined),
  TRUSTED_PROXY_HOPS: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? Number(v.trim()) : undefined)),
  // Optional. Whether anybody may create an external learner account at the sign-in page. Unset = "on". Any other word is an
  // error, not "on": a typing mistake must never leave sign-up open on a public site.
  PUBLIC_SIGN_UP: z
    .string()
    .optional()
    .transform((v) => v?.trim().toLowerCase() || "on")
    .pipe(z.enum(["on", "off"], { error: 'PUBLIC_SIGN_UP must be "on" or "off"' })),
  // Optional. Unset until the Project Owner confirms the real BBU student ID format.
  BBU_STUDENT_ID_PATTERN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined))
    .refine((v) => {
      if (!v) return true;
      try {
        compileStudentIdPattern(v);
        return true;
      } catch {
        return false;
      }
    }, "BBU_STUDENT_ID_PATTERN must be a valid regular expression"),
  // Optional. Whether external learners may verify a BBU school email with a code. Unset = "off". Any other word is an error: a
  // typing mistake must not quietly leave the feature off, or turn it on.
  BBU_EMAIL_VERIFICATION: z
    .string()
    .optional()
    .transform((v) => v?.trim().toLowerCase() || "off")
    .pipe(z.enum(["on", "off"], { error: 'BBU_EMAIL_VERIFICATION must be "on" or "off"' })),
  // Optional. The exact domains of BBU's own student email addresses, used only while BBU_EMAIL_VERIFICATION is on. Only list a domain
  // where BBU alone gives out addresses.
  BBU_EMAIL_DOMAINS: z
    .string()
    .optional()
    .transform((value, ctx) => {
      const domains = parseEmailDomains(value?.trim() || DEFAULT_BBU_EMAIL_DOMAINS);
      if (domains && domains.length > 0) return domains;
      ctx.addIssue({ code: "custom", message: "BBU_EMAIL_DOMAINS must be a list of domains, for example: school.example, student.school.example" });
      return z.NEVER;
    }),
  // How security emails (the suspension notice, the password-reset notice) are sent. "resend" uses the Resend HTTP API.
  // "none" sends nothing, and says so: such emails are recorded as failed, never as sent. Left unset it behaves as "none"
  // in development, but production must choose on purpose (see validateEmailConfig). Undefined means "not set".
  EMAIL_PROVIDER: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim().toLowerCase() : undefined))
    .pipe(z.enum(EMAIL_PROVIDERS, { error: 'EMAIL_PROVIDER must be "none" or "resend"' }).optional()),
  // The sender address, for example: EduSchedule <no-reply@your-domain.example>. Required by the "resend" provider.
  EMAIL_FROM: z.string().optional().transform((v) => v?.trim() || undefined),
  RESEND_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined),
  // The contact text printed in the emails (an address, a phone number, an office). Required by the "resend" provider.
  SUPPORT_CONTACT: z.string().optional().transform((v) => v?.trim() || undefined),
  // Optional. A secret of at least 32 characters that lets a scheduler call POST /api/jobs/run. Unset = the endpoint is off.
  JOBS_SECRET: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined)
    .refine((v) => v === undefined || v.length >= 32, "JOBS_SECRET must be at least 32 characters"),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Reads and validates a set of settings (the process environment in production, any object in a test). Throws one readable
 * error naming every problem. The error never contains a value, only the name of a setting and what is wrong with it.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const parsed = envSchema.safeParse(source);
  const problems: string[] = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  if (parsed.success) {
    // The email settings depend on each other and on where the server runs, so they are checked together.
    for (const problem of validateEmailConfig({
      provider: parsed.data.EMAIL_PROVIDER,
      from: parsed.data.EMAIL_FROM,
      apiKey: parsed.data.RESEND_API_KEY,
      supportContact: parsed.data.SUPPORT_CONTACT,
      production: source.NODE_ENV === "production",
      building: source.NEXT_PHASE === "phase-production-build",
    })) {
      problems.push(`${problem.setting}: ${problem.message}`);
    }
  }
  if (!parsed.success || problems.length > 0) throw new Error(`Invalid environment configuration: ${problems.join("; ")}`);
  return parsed.data;
}

/** Validated server environment. Throws a readable error if anything is missing. */
export function getEnv(): Env {
  if (cached) return cached;
  const env = parseEnv(process.env);
  try {
    parseProxyTrust({ header: env.TRUSTED_PROXY_HEADER, hops: env.TRUSTED_PROXY_HOPS });
  } catch (error) {
    throw new Error(`Invalid environment configuration: ${error instanceof Error ? error.message : "proxy trust"}`);
  }
  cached = env;
  return cached;
}
