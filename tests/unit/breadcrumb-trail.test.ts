import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { breadcrumbsFor, type BreadcrumbArea } from "@/components/layout/breadcrumb-trail";
import en from "../../messages/en.json";
import km from "../../messages/km.json";

const text = (messages: unknown, key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);
const names = (area: BreadcrumbArea, address: string) => breadcrumbsFor(area, address).map(({ label, href }) => [text(en, label), href]);

describe("the breadcrumbs", () => {
  it("the home of each area is the whole trail there, and is not a link", () => {
    expect(names("admin", "/admin")).toEqual([["Dashboard", undefined]]);
    expect(names("student", "/account")).toEqual([["Overview", undefined]]);
    expect(names("teaching", "/teaching")).toEqual([["My teaching", undefined]]);
  });

  it("every page above the current one is a link, with the id in its address", () => {
    expect(names("admin", "/admin/students/abc/edit")).toEqual([
      ["Dashboard", "/admin"],
      ["Students", "/admin/students"],
      ["Student profile", "/admin/students/abc"],
      ["Edit student", undefined],
    ]);
    expect(names("student", "/sections/abc")).toEqual([["Overview", "/account"], ["Browse sections", "/sections"], ["Section details", undefined]]);
    expect(names("teaching", "/teaching/sections/abc")).toEqual([["My teaching", "/teaching"], ["Registered students", undefined]]);
  });

  it("creating is not mistaken for an id, and a slash at the end changes nothing", () => {
    expect(names("admin", "/admin/courses/new").at(-1)).toEqual(["Create a course", undefined]);
    expect(names("admin", "/admin/courses/abc/")).toEqual(names("admin", "/admin/courses/abc"));
  });

  it("My account belongs to the area of the person who opened it", () => {
    expect(names("admin", "/account")).toEqual([["Dashboard", "/admin"], ["My account", undefined]]);
    expect(names("teaching", "/account")).toEqual([["My teaching", "/teaching"], ["My account", undefined]]);
  });

  it("a page without a name of its own ends at the last page that has one, still a link", () => {
    expect(names("student", "/notifications/abc")).toEqual([["Overview", "/account"], ["Notifications", "/notifications"]]);
    expect(names("admin", "/admin/nowhere")).toEqual([["Dashboard", "/admin"]]);
  });

  it("knows every administrator page that exists, in both languages", () => {
    const root = path.resolve(__dirname, "../../src/app/[locale]/admin");
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => file.endsWith("/page.tsx"))
      .map((file) => `/admin/${file.replace("/page.tsx", "").replace("[id]", "abc")}`);
    expect(pages.length).toBeGreaterThan(20);
    for (const page of pages) {
      const trail = breadcrumbsFor("admin", page);
      // An announcement's own page has several titles (edit, scheduled, published), so its trail ends at the list.
      if (page !== "/admin/announcements/abc") expect(trail.at(-1)?.href, page).toBeUndefined();
      for (const { label } of trail) for (const messages of [en, km]) expect(typeof text(messages, label), label).toBe("string");
    }
  });
});
