import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoursePoster } from "@/features/catalog/components/course-poster";

// Server-render only an upload and the neutral photo: the built-in photos have a blurred placeholder, which the node test
// environment cannot make from a static image import. Which of the three is chosen is
// covered in course-poster-source.test.ts.

const ID = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11";
const render = (props: Parameters<typeof CoursePoster>[0]) => renderToStaticMarkup(createElement(CoursePoster, props));

describe("CoursePoster", () => {
  it("shows the small uploaded picture on cards, untouched by the image optimiser, with the course title as alt text", () => {
    const html = render({ posterUploadId: ID, posterKey: "networking", courseCode: "CS101", alt: "Intro to Computing" });
    expect(html).toContain('data-poster="custom"');
    expect(html).toContain(`src="/api/course-posters/${ID}/small"`);
    expect(html).toContain('alt="Intro to Computing"');
    expect(html).not.toContain("/_next/image");
  });

  it("shows the large uploaded picture when asked (the detail page)", () => {
    const html = render({ posterUploadId: ID, uploadSize: "large", courseCode: "CS101", alt: "Intro to Computing" });
    expect(html).toContain(`src="/api/course-posters/${ID}/large"`);
    expect(html).not.toContain(`/small"`);
  });

  it("an uploaded poster in a thumbnail uses the small picture", () => {
    const html = render({ posterUploadId: ID, variant: "thumb", courseCode: "CS101", alt: "Intro" });
    expect(html).toContain(`src="/api/course-posters/${ID}/small"`);
  });

  it("keeps the 16:9 frame and the cover fit", () => {
    const html = render({ posterUploadId: ID, courseCode: "CS101", alt: "Intro", className: "w-24" });
    expect(html).toContain("aspect-video");
    expect(html).toContain("w-24");
    expect(html).toContain("object-cover");
  });

  it("shows a neutral photo, picked from the code, when there is no upload and no known key", () => {
    for (const props of [{}, { posterUploadId: null, posterKey: null }, { posterUploadId: "not-a-uuid", posterKey: "chemistry" }]) {
      const html = render({ courseCode: "CS101", ...props });
      expect(html).toContain('data-poster="fallback"');
      expect(html).toMatch(/course-posters(%2F|\/)neutral/);
      expect(html).toContain('alt=""');
      expect(html).not.toContain("/api/course-posters/");
    }
  });
});
