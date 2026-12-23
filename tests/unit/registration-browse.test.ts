import { describe, expect, it } from "vitest";
import {
  ALL_TERMS,
  countFilters,
  defaultTermId,
  filterGroups,
  groupSectionsByTerm,
  instructorsOf,
  matchesFilters,
  readSectionFilters,
  sectionAvailability,
  sectionWindowState,
  selectTerms,
  termWindowState,
} from "@/features/registration/browse";
import type { BrowsableSectionDto } from "@/features/registration/registrations";

type Term = BrowsableSectionDto["term"];

// A fixed "now": nothing here reads the real clock.
const NOW = new Date("2026-06-15T05:00:00.000Z");

const OPEN_WINDOW = { opens: "2026-06-01T00:00:00.000Z", closes: "2026-06-30T00:00:00.000Z" };
const FUTURE_WINDOW = { opens: "2026-07-01T00:00:00.000Z", closes: "2026-07-31T00:00:00.000Z" };
const PAST_WINDOW = { opens: "2026-01-01T00:00:00.000Z", closes: "2026-02-01T00:00:00.000Z" };

function makeTerm(id: string, startDate: string): Term {
  return { id, code: id.toUpperCase(), nameEn: `Term ${id}`, nameKm: null, startDate, endDate: "2099-12-31" };
}

interface SectionOptions {
  id?: string;
  term?: Term;
  window?: { opens: string; closes: string };
  capacity?: number;
  seatsRemaining?: number;
  myRegistrationId?: string | null;
  sameCourseRegisteredElsewhere?: boolean;
}

function makeSection(options: SectionOptions = {}): BrowsableSectionDto {
  const window = options.window ?? OPEN_WINDOW;
  return {
    id: options.id ?? "s1",
    sectionCode: "A",
    capacity: options.capacity ?? 30,
    seatsRemaining: options.seatsRemaining ?? 10,
    instructorName: null,
    meetings: [],
    course: { code: "CS101", titleEn: "Intro", titleKm: null, credits: 3, description: null, imageKey: null, posterUploadId: null },
    term: options.term ?? makeTerm("t1", "2026-06-01"),
    registrationOpensAt: window.opens,
    registrationClosesAt: window.closes,
    windowState: "OPEN", // never read by the helpers: they decide from the instants and `now`
    myRegistrationId: options.myRegistrationId ?? null,
    sameCourseRegisteredElsewhere: options.sameCourseRegisteredElsewhere ?? false,
  };
}

describe("sectionWindowState", () => {
  it("is NOT_OPEN_YET before the window opens, OPEN inside it, CLOSED once it closes", () => {
    expect(sectionWindowState(makeSection({ window: FUTURE_WINDOW }), NOW)).toBe("NOT_OPEN_YET");
    expect(sectionWindowState(makeSection({ window: OPEN_WINDOW }), NOW)).toBe("OPEN");
    expect(sectionWindowState(makeSection({ window: PAST_WINDOW }), NOW)).toBe("CLOSED");
  });

  it("opens at the exact opening instant and closes at the exact closing instant", () => {
    const section = makeSection({ window: OPEN_WINDOW });
    expect(sectionWindowState(section, new Date("2026-05-31T23:59:59.999Z"))).toBe("NOT_OPEN_YET");
    expect(sectionWindowState(section, new Date(OPEN_WINDOW.opens))).toBe("OPEN");
    expect(sectionWindowState(section, new Date("2026-06-29T23:59:59.999Z"))).toBe("OPEN");
    expect(sectionWindowState(section, new Date(OPEN_WINDOW.closes))).toBe("CLOSED");
  });

  it("uses the supplied time, not the stored windowState and not the real clock", () => {
    const section = { ...makeSection({ window: PAST_WINDOW }), windowState: "OPEN" as const };
    expect(sectionWindowState(section, NOW)).toBe("CLOSED");
    expect(sectionWindowState(section, new Date("2026-01-15T00:00:00.000Z"))).toBe("OPEN");
  });

  it("fails closed on an unreadable date or time", () => {
    expect(sectionWindowState(makeSection({ window: { opens: "not a date", closes: OPEN_WINDOW.closes } }), NOW)).toBe("CLOSED");
    expect(sectionWindowState(makeSection(), new Date("nope"))).toBe("CLOSED");
  });
});

describe("sectionAvailability", () => {
  it("is AVAILABLE when the window is open, a seat is free and the student holds nothing in the course", () => {
    expect(sectionAvailability(makeSection(), NOW)).toBe("AVAILABLE");
  });

  it("is AVAILABLE for the last free seat", () => {
    expect(sectionAvailability(makeSection({ capacity: 30, seatsRemaining: 1 }), NOW)).toBe("AVAILABLE");
  });

  it("is FULL when no seat is left", () => {
    expect(sectionAvailability(makeSection({ capacity: 30, seatsRemaining: 0 }), NOW)).toBe("FULL");
  });

  it("is NOT_OPEN_YET before the window opens and CLOSED after it closes", () => {
    expect(sectionAvailability(makeSection({ window: FUTURE_WINDOW }), NOW)).toBe("NOT_OPEN_YET");
    expect(sectionAvailability(makeSection({ window: PAST_WINDOW }), NOW)).toBe("CLOSED");
  });

  it("follows the window boundaries exactly", () => {
    const section = makeSection({ window: OPEN_WINDOW });
    expect(sectionAvailability(section, new Date(OPEN_WINDOW.opens))).toBe("AVAILABLE");
    expect(sectionAvailability(section, new Date(OPEN_WINDOW.closes))).toBe("CLOSED");
  });

  it("is REGISTERED when the student holds this very section", () => {
    expect(sectionAvailability(makeSection({ myRegistrationId: "r1" }), NOW)).toBe("REGISTERED");
  });

  it("is SAME_COURSE_REGISTERED when the student holds another section of the course in this term", () => {
    expect(sectionAvailability(makeSection({ sameCourseRegisteredElsewhere: true }), NOW)).toBe("SAME_COURSE_REGISTERED");
  });

  describe("reason order (the first rule that fails wins, as on the server)", () => {
    it("the window comes before everything below it", () => {
      const held = { myRegistrationId: "r1", sameCourseRegisteredElsewhere: true, seatsRemaining: 0 };
      expect(sectionAvailability(makeSection({ ...held, window: FUTURE_WINDOW }), NOW)).toBe("NOT_OPEN_YET");
      expect(sectionAvailability(makeSection({ ...held, window: PAST_WINDOW }), NOW)).toBe("CLOSED");
    });

    it("being registered here comes before the same-course rule and before full", () => {
      expect(sectionAvailability(makeSection({ myRegistrationId: "r1", sameCourseRegisteredElsewhere: true }), NOW)).toBe("REGISTERED");
      expect(sectionAvailability(makeSection({ myRegistrationId: "r1", seatsRemaining: 0 }), NOW)).toBe("REGISTERED");
    });

    it("the same-course rule comes before full", () => {
      expect(sectionAvailability(makeSection({ sameCourseRegisteredElsewhere: true, seatsRemaining: 0 }), NOW)).toBe(
        "SAME_COURSE_REGISTERED",
      );
    });
  });

  it("never opens a section on bad data: an unreadable window is CLOSED, a bad seat count is FULL", () => {
    expect(sectionAvailability(makeSection({ window: { opens: "x", closes: "y" } }), NOW)).toBe("CLOSED");
    expect(sectionAvailability(makeSection({ capacity: 30, seatsRemaining: Number.NaN }), NOW)).toBe("FULL");
  });
});

describe("groupSectionsByTerm", () => {
  const spring = makeTerm("spring", "2026-02-01");
  const summer = makeTerm("summer", "2026-06-01");
  const autumn = makeTerm("autumn", "2026-09-01");

  it("returns no groups for no sections", () => {
    expect(groupSectionsByTerm([])).toEqual([]);
  });

  it("groups sections by term and keeps each section's given order inside its term", () => {
    const groups = groupSectionsByTerm([
      makeSection({ id: "a", term: summer }),
      makeSection({ id: "b", term: spring }),
      makeSection({ id: "c", term: summer }),
      makeSection({ id: "d", term: spring }),
    ]);
    expect(groups.map((g) => [g.term.id, g.sections.map((s) => s.id)])).toEqual([
      ["summer", ["a", "c"]],
      ["spring", ["b", "d"]],
    ]);
  });

  it("orders terms newest start first, whatever order the sections arrive in", () => {
    const groups = groupSectionsByTerm([
      makeSection({ id: "a", term: spring }),
      makeSection({ id: "b", term: autumn }),
      makeSection({ id: "c", term: summer }),
    ]);
    expect(groups.map((g) => g.term.id)).toEqual(["autumn", "summer", "spring"]);
  });

  it("keeps first-seen order for terms that start on the same day", () => {
    const x = makeTerm("x", "2026-06-01");
    const y = makeTerm("y", "2026-06-01");
    expect(groupSectionsByTerm([makeSection({ term: y }), makeSection({ term: x })]).map((g) => g.term.id)).toEqual(["y", "x"]);
  });

  it("carries the term and its registration window on the group", () => {
    const groups = groupSectionsByTerm([makeSection({ term: summer, window: OPEN_WINDOW })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.term).toEqual(summer);
    expect(groups[0]?.registrationOpensAt).toBe(OPEN_WINDOW.opens);
    expect(groups[0]?.registrationClosesAt).toBe(OPEN_WINDOW.closes);
  });

  it("does not change the list it is given", () => {
    const input = [makeSection({ id: "a", term: spring }), makeSection({ id: "b", term: autumn })];
    const snapshot = input.map((s) => s.id);
    groupSectionsByTerm(input);
    expect(input.map((s) => s.id)).toEqual(snapshot);
  });
});

describe("default term and term selection", () => {
  const spring = makeTerm("spring", "2026-02-01");
  const summer = makeTerm("summer", "2026-06-01");
  const autumn = makeTerm("autumn", "2026-09-01");

  // autumn: not open yet, summer: open now, spring: closed
  const mixed = groupSectionsByTerm([
    makeSection({ id: "a", term: autumn, window: FUTURE_WINDOW }),
    makeSection({ id: "b", term: summer, window: OPEN_WINDOW }),
    makeSection({ id: "c", term: spring, window: PAST_WINDOW }),
  ]);

  it("reads each term's window from its sections", () => {
    expect(mixed.map((g) => termWindowState(g, NOW))).toEqual(["NOT_OPEN_YET", "OPEN", "CLOSED"]);
  });

  describe("defaultTermId", () => {
    it("is the only open term", () => {
      expect(defaultTermId(mixed, NOW)).toBe("summer");
    });

    it("is the first open term in newest-start-first order when several are open", () => {
      const groups = groupSectionsByTerm([
        makeSection({ term: spring, window: OPEN_WINDOW }),
        makeSection({ term: autumn, window: OPEN_WINDOW }),
        makeSection({ term: summer, window: OPEN_WINDOW }),
      ]);
      expect(defaultTermId(groups, NOW)).toBe("autumn");
    });

    it("is not the newest term when the newest is not open", () => {
      expect(defaultTermId(mixed, NOW)).not.toBe("autumn");
    });

    it("is null when no term is open, or there are no terms", () => {
      const none = groupSectionsByTerm([
        makeSection({ term: autumn, window: FUTURE_WINDOW }),
        makeSection({ term: spring, window: PAST_WINDOW }),
      ]);
      expect(defaultTermId(none, NOW)).toBeNull();
      expect(defaultTermId([], NOW)).toBeNull();
    });

    it("depends on the supplied time", () => {
      expect(defaultTermId(mixed, new Date("2026-01-15T00:00:00.000Z"))).toBe("spring");
      expect(defaultTermId(mixed, new Date("2026-07-15T00:00:00.000Z"))).toBe("autumn");
    });
  });

  describe("selectTerms", () => {
    it("shows the default term when ?term= is missing", () => {
      const selection = selectTerms(mixed, undefined, NOW);
      expect(selection.mode).toBe("term");
      expect(selection.selectedTermId).toBe("summer");
      expect(selection.groups.map((g) => g.term.id)).toEqual(["summer"]);
    });

    it("shows every term, newest first, when none is open", () => {
      const none = groupSectionsByTerm([
        makeSection({ term: spring, window: PAST_WINDOW }),
        makeSection({ term: autumn, window: FUTURE_WINDOW }),
      ]);
      const selection = selectTerms(none, undefined, NOW);
      expect(selection.mode).toBe("all");
      expect(selection.selectedTermId).toBeNull();
      expect(selection.groups.map((g) => g.term.id)).toEqual(["autumn", "spring"]);
    });

    it("?term=all forces every term even when one is open", () => {
      const selection = selectTerms(mixed, ALL_TERMS, NOW);
      expect(selection.mode).toBe("all");
      expect(selection.selectedTermId).toBeNull();
      expect(selection.groups.map((g) => g.term.id)).toEqual(["autumn", "summer", "spring"]);
    });

    it("?term=<id> shows that term, open or not", () => {
      const closed = selectTerms(mixed, "spring", NOW);
      expect(closed.mode).toBe("term");
      expect(closed.selectedTermId).toBe("spring");
      expect(closed.groups.map((g) => g.term.id)).toEqual(["spring"]);
    });

    it("ignores surrounding spaces in the query value", () => {
      expect(selectTerms(mixed, "  spring  ", NOW).selectedTermId).toBe("spring");
      expect(selectTerms(mixed, " all ", NOW).mode).toBe("all");
    });

    it("falls back to the default for a missing, blank, repeated, over-long or unknown value", () => {
      for (const value of [undefined, "", "   ", ["spring", "autumn"], "x".repeat(101), "no-such-term"]) {
        const selection = selectTerms(mixed, value, NOW);
        expect(selection.mode, JSON.stringify(value)).toBe("term");
        expect(selection.selectedTermId, JSON.stringify(value)).toBe("summer");
      }
    });

    it("is case-sensitive about all: ALL is just an unknown id", () => {
      expect(selectTerms(mixed, "ALL", NOW).selectedTermId).toBe("summer");
    });

    it("returns nothing to show when there are no sections at all", () => {
      expect(selectTerms([], undefined, NOW)).toEqual({ mode: "all", selectedTermId: null, groups: [] });
      expect(selectTerms([], ALL_TERMS, NOW)).toEqual({ mode: "all", selectedTermId: null, groups: [] });
    });

    it("does not change the groups it is given", () => {
      const ids = mixed.map((g) => g.term.id);
      selectTerms(mixed, ALL_TERMS, NOW).groups.reverse();
      expect(mixed.map((g) => g.term.id)).toEqual(ids);
    });
  });
});

describe("search and filters", () => {
  const NONE = { search: "", day: null, part: null, instructor: null } as const;
  const meets = (day: number, startTime: string, endTime: string) => ({ day, startTime, endTime, room: null, building: null });
  const base = makeSection();
  const section: BrowsableSectionDto = {
    ...base,
    instructorName: "Dr. Sok Vanna",
    meetings: [meets(1, "08:00", "09:30"), meets(4, "17:00", "18:30")],
    course: { ...base.course, code: "SAD301", titleEn: "Systems Analysis", titleKm: "ការវិភាគប្រព័ន្ធ" },
  };

  it("finds words in the code, both titles and the instructor, in any letter case, and needs all of them", () => {
    for (const search of ["", "sad", "SYSTEMS", "វិភាគ", "vanna", "sad vanna"]) expect(matchesFilters(section, { ...NONE, search }), search).toBe(true);
    expect(matchesFilters(section, { ...NONE, search: "sad dara" })).toBe(false);
  });

  it("needs the day and the time in the same meeting", () => {
    expect(matchesFilters(section, { ...NONE, day: 1, part: "morning" })).toBe(true);
    expect(matchesFilters(section, { ...NONE, day: 4, part: "evening" })).toBe(true);
    expect(matchesFilters(section, { ...NONE, day: 1, part: "evening" })).toBe(false);
    expect(matchesFilters(section, { ...NONE, part: "afternoon" })).toBe(false); // 17:00 is already evening
  });

  it("leaves out a section with no fixed time only when a day or a time is chosen", () => {
    expect(matchesFilters(base, NONE)).toBe(true);
    expect(matchesFilters(base, { ...NONE, day: 1 })).toBe(false);
    expect(matchesFilters(base, { ...NONE, part: "morning" })).toBe(false);
  });

  it("reads only values that exist from the address", () => {
    const names = instructorsOf([section, base, section]);
    expect(names).toEqual(["Dr. Sok Vanna"]);
    const good = readSectionFilters({ q: " sad ", day: "4", time: "evening", instructor: "Dr. Sok Vanna" }, names);
    expect(good).toEqual({ search: "sad", day: 4, part: "evening", instructor: "Dr. Sok Vanna" });
    expect(countFilters(good)).toBe(3);
    expect(readSectionFilters({ q: ["a", "b"], day: "8", time: "toString", instructor: "Nobody" }, names)).toEqual(NONE);
    expect(readSectionFilters({ q: "x".repeat(500) }, names).search).toHaveLength(100);
  });

  it("drops a term with nothing left and keeps the order", () => {
    const groups = groupSectionsByTerm([section, { ...base, id: "s2", term: makeTerm("t2", "2026-01-01") }]);
    expect(filterGroups(groups, NONE)).toEqual(groups);
    expect(filterGroups(groups, { ...NONE, search: "sad" }).map((g) => g.term.id)).toEqual(["t1"]);
  });
});
