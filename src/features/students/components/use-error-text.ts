"use client";

import { useTranslations } from "next-intl";

/**
 * Turns an error code from an action into text in the current language. A code with no message (it should not happen:
 * a test checks that every code has one) reads as the general "something went wrong", never as a raw code.
 */
export function useErrorText(): (code: string) => string {
  const te = useTranslations("errors");
  return (code) => (te.has(code as never) ? te(code as never) : te("UNKNOWN"));
}
