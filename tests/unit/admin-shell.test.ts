import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookOpen } from "lucide-react";
import { describe, expect, it } from "vitest";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { ADMIN_NAV_GROUPS, activeAdminNavKey } from "@/components/layout/admin-nav-items";
import { AdminStatCard } from "@/components/layout/admin-stat-card";
import { homePathFor } from "@/domain/account";
import en from "../../messages/en.json";
import km from "../../messages/km.json";

const items = ADMIN_NAV_GROUPS.flatMap((g) => g.items);

describe("the admin menu", () => {
  it("has the approved groups and pages, in order", () => {
    expect(ADMIN_NAV_GROUPS.map((g) => [g.key, g.items.map((i) => i.key)])).toEqual([
      ["overview", ["dashboard", "reports"]],
      ["catalog", ["courses", "terms", "classrooms", "sections"]],
      ["people", ["students", "instructors", "departments"]],
      ["system", ["announcements", "activity"]],
    ]);
  });

  it("links only to existing admin pages, and has no Registrations item (there is no such page)", () => {
    expect(items.map((i) => i.href)).toEqual([
      "/admin",
      "/admin/reports",
      "/admin/courses",
      "/admin/terms",
      "/admin/classrooms",
      "/admin/sections",
      "/admin/students",
      "/admin/instructors",
      "/admin/departments",
      "/admin/announcements",
      "/admin/activity",
    ]);
    expect(items.some((i) => /registration/i.test(i.key) || /registration/i.test(i.href))).toBe(false);
  });

  it("every group and item has a label in English and in Khmer", () => {
    for (const messages of [en, km]) {
      for (const group of ADMIN_NAV_GROUPS) {
        expect((messages.adminNav.groups as Record<string, string>)[group.key]?.length, group.key).toBeGreaterThan(1);
        for (const item of group.items) expect((messages.adminNav.items as Record<string, string>)[item.key]?.length, item.key).toBeGreaterThan(1);
      }
      expect(messages.adminNav.account.length).toBeGreaterThan(1);
      expect(messages.adminNav.label.length).toBeGreaterThan(1);
    }
  });

  it("the Khmer menu has no English words left", () => {
    const values = (node: unknown): string[] => (typeof node === "string" ? [node] : Object.values(node as object).flatMap(values));
    for (const text of values(km.adminNav)) expect(text).not.toMatch(/[A-Za-z]{3,}/);
  });
});

describe("which menu item is current", () => {
  it.each([
    ["/admin", "dashboard"],
    ["/admin/", "dashboard"],
    ["/admin/reports", "reports"],
    ["/admin/reports/", "reports"],
    ["/admin/courses", "courses"],
    ["/admin/courses/new", "courses"],
    ["/admin/courses/3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11", "courses"],
    ["/admin/terms", "terms"],
    ["/admin/terms/new", "terms"],
    ["/admin/classrooms", "classrooms"],
    ["/admin/classrooms/new", "classrooms"],
    ["/admin/instructors", "instructors"],
    ["/admin/instructors/new", "instructors"],
    ["/admin/sections", "sections"],
    ["/admin/sections/abc", "sections"],
    ["/admin/students", "students"],
    ["/admin/students/new", "students"],
    ["/admin/students/abc", "students"],
    ["/admin/students/abc/edit", "students"],
    ["/admin/departments", "departments"],
    ["/admin/announcements", "announcements"],
    ["/admin/announcements/new", "announcements"],
    ["/admin/activity", "activity"],
  ])("%s is %s", (path, key) => {
    expect(activeAdminNavKey(path)).toBe(key);
  });

  it("the dashboard is only the exact /admin page, and nothing outside the menu is marked", () => {
    expect(activeAdminNavKey("/admin/courses")).not.toBe("dashboard");
    for (const path of ["/", "/account", "/sections", "/admin/unknown", "/admin/coursesX", "/administrator", ""]) {
      expect(activeAdminNavKey(path), path).toBeNull();
    }
  });
});

describe("where a signed-in user lands", () => {
  it("an administrator goes to the dashboard", () => {
    expect(homePathFor({ role: "ADMIN", mustChangePassword: false })).toBe("/admin");
  });

  it("a student keeps the account page", () => {
    expect(homePathFor({ role: "STUDENT", mustChangePassword: false })).toBe("/account");
  });

  it("an instructor lands on the classes they teach", () => {
    expect(homePathFor({ role: "INSTRUCTOR", mustChangePassword: false })).toBe("/teaching");
    expect(homePathFor({ role: "INSTRUCTOR", mustChangePassword: true })).toBe("/change-password");
  });

  it("a temporary password always comes first, for an administrator and a student alike", () => {
    expect(homePathFor({ role: "ADMIN", mustChangePassword: true })).toBe("/change-password");
    expect(homePathFor({ role: "STUDENT", mustChangePassword: true })).toBe("/change-password");
  });
});

describe("the shared admin components", () => {
  it("the page header has one h1, the optional welcome line, the lead sentence, and the action", () => {
    const html = renderToStaticMarkup(
      createElement(AdminPageHeader, { title: "Administration", eyebrow: "Welcome back, Dara", description: "An overview.", action: createElement("a", { href: "/x" }, "Go") }),
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("Administration");
    expect(html).toContain("Welcome back, Dara");
    expect(html).toContain("An overview.");
    expect(html).toContain('href="/x"');
  });

  it("the page header leaves out what it was not given", () => {
    const html = renderToStaticMarkup(createElement(AdminPageHeader, { title: "Courses" }));
    expect(html).toContain("<h1");
    expect(html).not.toContain("<p");
  });

  it("a stat card is a term and its figure, with an optional detail, and the icon is hidden from screen readers", () => {
    const html = renderToStaticMarkup(createElement("dl", null, createElement(AdminStatCard, { icon: BookOpen, label: "Courses", value: "12", detail: "3 open", testId: "stat-x" })));
    expect(html).toMatch(/<dt[^>]*>.*Courses<\/dt>/);
    expect(html).toMatch(/<dd[^>]*>12<\/dd>/);
    expect(html).toContain("3 open");
    expect(html).toContain('data-testid="stat-x"');
    expect(html).toMatch(/aria-hidden="true"/);
  });

  it("a stat card without a detail has no empty detail line", () => {
    const html = renderToStaticMarkup(createElement("dl", null, createElement(AdminStatCard, { icon: BookOpen, label: "Courses", value: "0", testId: "stat-y" })));
    expect(html.match(/<dd/g)).toHaveLength(1);
  });
});

describe("the dashboard wording", () => {
  const KEYS = [
    "welcome",
    "stats.heading",
    "stats.students",
    "stats.courses",
    "stats.publishedSections",
    "stats.instructors",
    "stats.seats",
    "dashboard.kpi.accounts",
    "dashboard.kpi.terms",
    "dashboard.courses.title",
    "dashboard.departments.title",
    "dashboard.filled.filled",
    "dashboard.trend.title",
    "dashboard.attention.title",
    "dashboard.seats.title",
    "dashboard.week.title",
    "dashboard.activity.title",
    "quickActions.heading",
    "quickActions.addStudent",
    "quickActions.createCourse",
    "quickActions.createTerm",
    "quickActions.createSection",
    "recent.heading",
    "recent.viewAll",
  ];
  const get = (messages: unknown, key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], (messages as { admin: unknown }).admin);
  const placeholders = (text: unknown) => (String(text).match(/\{[^}]+\}/g) ?? []).sort().join(",");

  it("every key exists in English and Khmer with the same placeholders", () => {
    for (const key of KEYS) {
      const english = get(en, key);
      const khmer = get(km, key);
      expect(typeof english, `en ${key}`).toBe("string");
      expect(typeof khmer, `km ${key}`).toBe("string");
      expect(placeholders(khmer), key).toBe(placeholders(english));
    }
  });

  it("the figures' placeholders are the ones the page fills in", () => {
    expect(placeholders(get(en, "dashboard.kpi.accounts"))).toBe("{count}");
    expect(placeholders(get(en, "dashboard.kpi.terms"))).toBe("{count}");
    expect(placeholders(get(en, "dashboard.filled.ofSeats"))).toBe("{capacity}");
    expect(placeholders(get(en, "welcome"))).toBe("{name}");
  });
});
