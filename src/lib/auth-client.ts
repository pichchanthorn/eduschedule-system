"use client";

import { createAuthClient } from "better-auth/react";

// Same-origin requests to /api/auth/*. No secrets live in the browser.
export const authClient = createAuthClient();
