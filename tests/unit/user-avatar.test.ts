import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UserAvatar, userPhotoSrc } from "@/components/user-avatar";

// The one avatar shown in the top bar, My account, the student pages, the student list and the section roster.

const photo = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11.webp";
const render = (props: Parameters<typeof UserAvatar>[0]) => renderToStaticMarkup(createElement(UserAvatar, props));

describe("the user avatar", () => {
  it("shows the initials when there is no photo (null, undefined or empty), and nothing is fetched", () => {
    for (const photoFile of [null, undefined, ""]) {
      const html = render({ userId: "u1", name: "Sok Dara", photoFile });
      expect(html).toContain("SD");
      expect(html).toContain('data-has-photo="false"');
      expect(html).not.toContain("<img");
    }
  });

  it("shows initials for a single name and for a Khmer name, and a question mark for no name", () => {
    expect(render({ userId: "u1", name: "Madonna" })).toContain(">M<");
    expect(render({ userId: "u1", name: "សុខ ដារា" })).toContain("សុដា"); // whole characters: the vowel marks stay attached
    expect(render({ userId: "u1", name: "  " })).toContain(">?<");
  });

  it("leaves a title out of the initials, with or without a full stop", () => {
    const cases = { "Dr. Sok Vanna": "SV", "Mr. Heng Piseth": "HP", "Ms. Chan Lina": "CL", "mrs Chea Sophea": "CS", "Prof. Dr. Sok Vanna": "SV", "Dr.Sok Vanna": "SV", "Dr. សុខ ដារា": "សុដា" };
    for (const [name, initials] of Object.entries(cases)) expect(render({ userId: "u1", name }), name).toContain(`>${initials}<`);
    // A name that only starts like a title is a name, and a title alone still gives a letter.
    expect(render({ userId: "u1", name: "Drew Msika" })).toContain(">DM<");
    expect(render({ userId: "u1", name: "Dr." })).toContain(">D<");
  });

  it("shows the photo from the signed-in photo route, with the file name as the cache key", () => {
    const html = render({ userId: "u1", name: "Sok Dara", photoFile: photo });
    expect(html).toContain('data-has-photo="true"');
    expect(html).toContain("<img");
    expect(html).toContain(`/api/students/u1/photo?v=${photo}`);
    expect(html).not.toContain("SD");
  });

  it("gives a changed photo a different address, so a browser never keeps showing the old one", () => {
    const next = "9c0d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f.webp";
    expect(userPhotoSrc("u1", photo)).not.toBe(userPhotoSrc("u1", next));
  });

  it("puts nothing but the id and the file name in the address, and never a storage path", () => {
    const src = userPhotoSrc("a b/c", photo);
    expect(src).toBe(`/api/students/a%20b%2Fc/photo?v=${photo}`);
    expect(src).not.toMatch(/storage|student-photos|\.\.|[A-Za-z]:\\/);
  });

  it("is decoration: the picture has no alt text and the initials are hidden from assistive technology", () => {
    expect(render({ userId: "u1", name: "Sok Dara", photoFile: photo })).toContain('alt=""');
    expect(render({ userId: "u1", name: "Sok Dara" })).toContain('aria-hidden="true"');
  });

  it("has a size for every place it is used", () => {
    for (const size of ["xs", "sm", "md", "lg"] as const) {
      expect(render({ userId: "u1", name: "Sok Dara", size })).toContain("size-");
    }
  });
});
