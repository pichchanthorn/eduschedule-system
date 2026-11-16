/** Maps Better Auth client errors to our translatable codes. */
export type ClientErrorCode = "INVALID_CREDENTIALS" | "ACCOUNT_SUSPENDED" | "EMAIL_TAKEN" | "TOO_MANY_REQUESTS" | "UNKNOWN";

interface ClientError {
  status?: number;
  code?: string;
  message?: string;
}

export function mapClientError(error: ClientError): ClientErrorCode {
  if (error.status === 429) return "TOO_MANY_REQUESTS";
  const code = error.code ?? "";
  if (code === "INVALID_EMAIL_OR_PASSWORD") return "INVALID_CREDENTIALS";
  if (code === "ACCOUNT_SUSPENDED") return "ACCOUNT_SUSPENDED";
  if (code.startsWith("USER_ALREADY_EXISTS")) return "EMAIL_TAKEN";
  return "UNKNOWN";
}
