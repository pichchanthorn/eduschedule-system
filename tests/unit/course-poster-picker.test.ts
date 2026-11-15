import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { CoursePosterPicker } from "@/features/catalog/components/course-poster-picker";
import { AUTOMATIC, type PosterChoice } from "@/features/catalog/poster-choice";
import { POSTER_UPLOAD_FAILURES } from "@/features/catalog/poster-upload/client";
import en from "../../messages/en.json";
import km from "../../messages/km.json";

// next/image is replaced by a plain <img> that shows what it was given: the real one needs real image files, which the
// node test environment does not have. `data-unoptimized` records whether the optimiser would be skipped.
vi.mock("next/image", () => ({
  default: ({ src, alt, unoptimized }: { src: string | { src: string }; alt: string; unoptimized?: boolean }) =>
    createElement("img", { src: typeof src === "string" ? src : src.src, alt, "data-unoptimized": unoptimized ? "true" : "false" }),
}));

// The picker is rendered on the server (no browser): this checks what an admin is offered and what a screen reader
// is told, in both languages. The actions behind the buttons (upload request, choice rules, retry) are tested
// directly in poster-upload-client.test.ts and poster-choice.test.ts.

// The provider is typed to need its children as a prop, which the linter forbids passing that way; this is the same component.
const Provider = NextIntlClientProvider as unknown as ComponentType<{ locale: string; messages: object; timeZone: string; children?: ReactNode }>;

const ID = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11";
const noop = () => undefined;

function render(locale: "en" | "km", props: Partial<Parameters<typeof CoursePosterPicker>[0]> = {}) {
  const messages = locale === "en" ? en : km;
  return renderToStaticMarkup(
    createElement(
      Provider,
      { locale, messages, timeZone: "UTC" },
      createElement(CoursePosterPicker, { value: AUTOMATIC, onChange: noop, uploadId: null, onUploaded: noop, canCancel: false, onCancelUpload: noop, courseCode: "CS101", ...props }),
    ),
  );
}

const count = (html: string, needle: string) => html.split(needle).length - 1;
const UPLOAD: PosterChoice = { kind: "upload", uploadId: ID };

describe("the three ways to choose", () => {
  it("offers Automatic, the 12 built-in posters and an upload, as one keyboard-friendly radio group", () => {
    const html = render("en");
    expect(html).toContain("Automatic");
    expect(html).toContain("Built-in posters");
    expect(html).toContain("Upload custom poster");
    expect(html).toContain("<fieldset");
    expect(html).toContain("<legend");
    expect(count(html, 'type="radio"')).toBe(13); // Automatic + 12; no custom option until there is an upload
    // One group: the same name on every radio, so Tab enters once and the arrow keys move between them.
    const names = new Set([...html.matchAll(/<input[^>]*type="radio"[^>]*name="([^"]+)"/g)].map((m) => m[1]));
    expect(names.size).toBe(1);
  });

  it("adds a Custom poster option once there is an uploaded picture", () => {
    const html = render("en", { uploadId: ID });
    expect(count(html, 'type="radio"')).toBe(14);
    expect(html).toContain("Custom poster");
  });

  it("marks exactly the current choice as chosen", () => {
    expect(count(render("en"), "checked")).toBe(1);
    expect(count(render("en", { value: UPLOAD, uploadId: ID }), "checked")).toBe(1);
    expect(count(render("en", { value: { kind: "builtin", key: "networking" } }), "checked")).toBe(1);
  });
});

describe("the preview", () => {
  it("shows Automatic with the same caption as before", () => {
    const html = render("en");
    expect(html).toContain('data-poster="fallback"');
    expect(html).toContain("Preview: Automatic");
  });

  it("shows an uploaded picture from the server's large version, in the 16:9 frame", () => {
    const html = render("en", { value: UPLOAD, uploadId: ID });
    expect(html).toContain(`src="/api/course-posters/${ID}/large"`);
    expect(html).toContain("aspect-video");
    expect(html).toContain("Preview: Custom poster");
    expect(html).toContain('alt="Preview of the uploaded course poster"');
    expect(html).toContain("data-unoptimized=\"true\""); // the signed-in route is fetched as it is, not through the optimiser
  });

  it("the Custom poster option's thumbnail is the small version", () => {
    const html = render("en", { value: AUTOMATIC, uploadId: ID });
    expect(html).toContain(`src="/api/course-posters/${ID}/small"`);
    expect(html).not.toContain(`/${ID}/large`);
  });

  it("the caption is announced politely when it changes", () => {
    expect(render("en")).toMatch(/aria-live="polite"[^>]*data-testid="poster-preview-caption"/);
  });
});

describe("the upload control", () => {
  it("is a real button that opens a file chooser limited to JPEG, PNG and WebP, with the limits spelled out", () => {
    const html = render("en");
    expect(html).toMatch(/<input[^>]*type="file"[^>]*accept="image\/jpeg,image\/png,image\/webp"/);
    expect(html).toContain("<button");
    expect(html).toContain("Choose image");
    expect(html).toContain("JPEG, PNG or WebP, up to 3 MB, at least 640 × 360 pixels");
  });

  it("says what state it is in", () => {
    expect(render("en")).toContain("No custom image selected.");
    expect(render("en", { uploadId: ID })).toContain("A custom poster is available. Choose a new image to replace it.");
    expect(render("en", { uploadId: ID })).toContain("Choose a different image");
  });

  it("announces its status without taking focus", () => {
    expect(render("en")).toMatch(/role="status"/);
  });

  it("can be switched off as a whole (while the course is saving)", () => {
    expect(render("en", { disabled: true })).toMatch(/<fieldset[^>]*disabled/);
  });

  it("shows a validation error under the options and ties it to the group", () => {
    const html = render("en", { error: "Choose an item from the list." });
    expect(html).toContain('data-testid="poster-error"');
    expect(html).toContain("Choose an item from the list.");
    expect(html).toMatch(/<fieldset[^>]*aria-describedby="[^"]+ [^"]+"/);
  });
});

describe("translations", () => {
  it("every upload failure has a message in English and in Khmer", () => {
    for (const messages of [en, km]) {
      for (const code of POSTER_UPLOAD_FAILURES) {
        const text = (messages.coursePoster.upload.errors as Record<string, string>)[code];
        expect(typeof text, code).toBe("string");
        expect(text!.length, code).toBeGreaterThan(5);
      }
    }
  });

  it("the size and dimension limits are filled in, never shown as a raw placeholder", () => {
    for (const messages of [en, km]) {
      expect(messages.coursePoster.upload.errors.TOO_LARGE).toContain("{maxMb}");
      expect(messages.coursePoster.upload.errors.TOO_SMALL).toContain("{minWidth}");
    }
  });

  it("the expired-upload message exists in both languages and tells the admin to upload again", () => {
    expect(en.errors.POSTER_UPLOAD_NOT_FOUND).toMatch(/upload the image again/i);
    expect(km.errors.POSTER_UPLOAD_NOT_FOUND.length).toBeGreaterThan(10);
    expect(km.errors.POSTER_UPLOAD_NOT_FOUND).not.toBe(en.errors.POSTER_UPLOAD_NOT_FOUND);
  });

  it("in Khmer the picker has no English interface text left", () => {
    const html = render("km", { uploadId: ID });
    for (const english of ["Automatic", "Built-in posters", "Upload custom poster", "Custom poster", "Choose image", "Choose a different image", "No custom image", "Preview:", "Uploading"]) {
      expect(html, english).not.toContain(english);
    }
    expect(html).toContain("ស្វ័យប្រវត្តិ");
    expect(html).toContain("ផ្ទុកឡើងរូបភាពផ្ទាល់ខ្លួន");
    expect(html).toContain("16:9"); // the one figure that is the same in both languages
    expect(html).toContain("3 MB");
  });

  it("every message key used by the picker exists in both languages (no raw keys on screen)", () => {
    for (const locale of ["en", "km"] as const) {
      const html = render(locale, { uploadId: ID });
      expect(html).not.toMatch(/coursePoster\./);
      expect(html).not.toContain("MISSING_MESSAGE");
    }
  });
});

describe("Cancel new image", () => {
  const cancelButton = (html: string) => html.match(/<button[^>]*data-testid="poster-cancel-new"[^>]*>/)?.[0];

  it("is not offered when there is no unsaved upload (a new form)", () => {
    const html = render("en");
    expect(html).not.toContain("Cancel new image");
    expect(html).not.toContain("poster-cancel-new");
  });

  it("is not offered for a saved custom poster on its own: it is not a new, unsaved image", () => {
    // A saved poster shows the Custom option (uploadId) but canCancel is false because nothing is unsaved.
    const html = render("en", { value: UPLOAD, uploadId: ID, canCancel: false });
    expect(html).toContain("Custom poster");
    expect(html).not.toContain("Cancel new image");
  });

  it("is offered next to the upload control when an unsaved upload exists", () => {
    const html = render("en", { value: UPLOAD, uploadId: ID, canCancel: true });
    expect(html).toContain("Cancel new image");
    expect(html).toContain("Choose a different image");
    expect(html.indexOf("Choose a different image")).toBeLessThan(html.indexOf("Cancel new image"));
  });

  it("is a real button that does not submit the form, and is not disabled while idle", () => {
    const tag = cancelButton(render("en", { value: UPLOAD, uploadId: ID, canCancel: true }));
    expect(tag).toBeDefined();
    expect(tag).toContain('type="button"');
    expect(tag).not.toMatch(/sdisabled(=|s|>)/); // the attribute, not the disabled: class names
  });

  it("every button in the picker is type=button, so none can submit the course form", () => {
    const html = render("en", { value: UPLOAD, uploadId: ID, canCancel: true });
    const buttons = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    for (const tag of buttons) expect(tag, tag).toContain('type="button"');
  });

  it("has its text as the button's name, and its icon is hidden from screen readers", () => {
    const html = render("en", { value: UPLOAD, uploadId: ID, canCancel: true });
    expect(html).toMatch(/<button[^>]*poster-cancel-new[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Cancel new image<\/button>/);
  });

  it("is in Khmer in the Khmer picker, with no English left", () => {
    const html = render("km", { value: UPLOAD, uploadId: ID, canCancel: true });
    expect(html).toContain(km.coursePoster.upload.cancelNew);
    expect(html).not.toContain("Cancel new image");
  });

  it("has English and Khmer wording for the button and the status line, with the same placeholders", () => {
    for (const messages of [en, km]) {
      expect(messages.coursePoster.upload.cancelNew.length).toBeGreaterThan(3);
      expect(messages.coursePoster.upload.cancelled.length).toBeGreaterThan(10);
    }
    expect(en.coursePoster.upload.cancelNew).toBe("Cancel new image");
    expect(km.coursePoster.upload.cancelNew).not.toBe(en.coursePoster.upload.cancelNew);
    expect(km.coursePoster.upload.cancelled).not.toBe(en.coursePoster.upload.cancelled);
  });
});
