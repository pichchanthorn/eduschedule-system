import { handleAuthRequest } from "@/server/auth-route";

// Same endpoints as before; sign-in, sign-up and change-password now run under attempt limits.
export const GET = handleAuthRequest;
export const POST = handleAuthRequest;
