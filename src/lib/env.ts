import "server-only";
import { z } from "zod";
import { compileStudentIdPattern } from "@/domain/student-id";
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
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Validated server environment. Throws a readable error if anything is missing. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  try {
    parseProxyTrust({ header: parsed.data.TRUSTED_PROXY_HEADER, hops: parsed.data.TRUSTED_PROXY_HOPS });
  } catch (error) {
    throw new Error(`Invalid environment configuration: ${error instanceof Error ? error.message : "proxy trust"}`);
  }
  cached = parsed.data;
  return cached;
}
