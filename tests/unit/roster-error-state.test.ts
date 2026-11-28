import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import RosterError from "@/app/[locale]/admin/sections/[id]/roster/error";
import en from "../../messages/en.json";
import km from "../../messages/km.json";

// The roster page's error state. A real failure cannot be produced on demand in a browser test without a test-only switch in the
// application, so the real error component is rendered here, in both languages, with the same translation provider the app uses.
// Only the locale-aware link is replaced by a plain anchor (it needs Next's router, which is not what is being tested).
vi.mock("@/i18n/navigation", async () => {
  const { createElement: h } = await import("react");
  return { Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => h("a", { href, ...rest }, children as never) };
});

const render = (locale: "en" | "km", error: unknown = new Error("boom")) =>
  renderToStaticMarkup(
    // (The props are cast only because the provider's type requires `children` among them, while React takes children as arguments.)
    createElement(NextIntlClientProvider, { locale, messages: locale === "en" ? en : km } as never, createElement(RosterError, { error, retry: () => undefined })),
  );

describe("the roster error state", () => {
  it.each([
    ["en", en],
    ["km", km],
  ] as const)("%s: says what happened, that nothing changed, and offers Try again and the way back", (locale, messages) => {
    const html = render(locale);
    expect(html).toContain('data-testid="roster-error"');
    expect(html).toContain(messages.roster.errorTitle);
    expect(html).toContain(messages.roster.errorDescription);
    // An alert for assistive technology, a real button (not a link) for retrying, and a link to the sections list.
    expect(html).toMatch(/role="alert"/);
    expect(html).toMatch(new RegExp(`<button[^>]*type="button"[^>]*>${messages.common.retry}</button>`));
    expect(html).toContain('href="/admin/sections"');
    expect(html).toContain(messages.roster.backToSections);
  });

  it("never shows the underlying error: not its message, its stack, an internal host name or a digest", () => {
    const secret = "FATAL: password authentication failed for user admin, host db.internal.example, port 5432";
    const error = Object.assign(new Error(secret), { digest: "digest-12345", stack: `Error: ${secret}\n    at getSectionRosterView (admin.ts:1:1)` });
    for (const locale of ["en", "km"] as const) {
      const html = render(locale, error);
      expect(html).not.toContain("password authentication");
      expect(html).not.toContain("db.internal.example");
      expect(html).not.toContain("digest-12345");
      expect(html).not.toContain("getSectionRosterView");
      expect(html).not.toMatch(/stack|Error:/);
    }
  });

  it("renders the same screen whatever the error is (a string, null, or undefined)", () => {
    for (const locale of ["en", "km"] as const) {
      const base = render(locale);
      for (const error of ["plain text", null, undefined, { weird: true }]) expect(render(locale, error)).toBe(base);
    }
  });

  it("is written in Khmer for Khmer visitors", () => {
    expect(render("km")).toMatch(/[ក-៿]/);
    expect(render("km")).not.toContain(en.roster.errorTitle);
  });
});
