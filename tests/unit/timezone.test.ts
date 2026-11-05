import { describe, expect, it } from "vitest";
import {
  cambodiaLocalToUtc,
  cambodiaMomentFormat,
  CAMBODIA_TIME_ZONE,
  formatDateOnly,
  parseDateOnly,
  utcToCambodiaLocal,
} from "@/domain/timezone";

describe("CAMBODIA_TIME_ZONE", () => {
  it("is the Phnom Penh IANA zone", () => {
    expect(CAMBODIA_TIME_ZONE).toBe("Asia/Phnom_Penh");
  });
});

describe("parseDateOnly / formatDateOnly", () => {
  it("parses a real date to 00:00 UTC", () => {
    expect(parseDateOnly("2027-01-10")?.toISOString()).toBe("2027-01-10T00:00:00.000Z");
  });

  it("round-trips through formatDateOnly", () => {
    for (const day of ["2027-01-10", "2027-12-31", "2028-02-29", "1999-07-04", "2100-01-01"]) {
      expect(formatDateOnly(parseDateOnly(day)!)).toBe(day);
    }
  });

  it("accepts 29 February only in a leap year", () => {
    expect(parseDateOnly("2028-02-29")).not.toBeNull();
    expect(parseDateOnly("2027-02-29")).toBeNull();
    expect(parseDateOnly("2100-02-29")).toBeNull(); // 2100 is not a leap year
    expect(parseDateOnly("2000-02-29")).not.toBeNull();
  });

  it.each([
    ["30 February", "2027-02-30"],
    ["month 13", "2027-13-01"],
    ["month 00", "2027-00-10"],
    ["day 00", "2027-01-00"],
    ["31 April", "2027-04-31"],
    ["a two-digit year", "27-01-10"],
    ["a year before 1000", "0999-01-01"],
    ["no leading zeros", "2027-1-5"],
    ["slashes", "2027/01/10"],
    ["a trailing time", "2027-01-10T00:00"],
    ["empty text", ""],
    ["surrounding spaces", " 2027-01-10 "],
    ["words", "tomorrow"],
  ])("rejects %s", (_label, text) => {
    expect(parseDateOnly(text)).toBeNull();
  });
});

describe("cambodiaLocalToUtc", () => {
  it("subtracts 7 hours: 08:00 in Phnom Penh is 01:00 UTC the same day", () => {
    expect(cambodiaLocalToUtc("2026-12-01T08:00")?.toISOString()).toBe("2026-12-01T01:00:00.000Z");
  });

  it("moves to the previous UTC day for times before 07:00", () => {
    expect(cambodiaLocalToUtc("2026-12-01T00:00")?.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(cambodiaLocalToUtc("2026-12-01T06:59")?.toISOString()).toBe("2026-11-30T23:59:00.000Z");
    expect(cambodiaLocalToUtc("2026-12-01T07:00")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("handles the end of the day, month and year", () => {
    expect(cambodiaLocalToUtc("2026-12-31T23:59")?.toISOString()).toBe("2026-12-31T16:59:00.000Z");
    expect(cambodiaLocalToUtc("2027-01-01T00:00")?.toISOString()).toBe("2026-12-31T17:00:00.000Z");
    expect(cambodiaLocalToUtc("2027-03-01T03:00")?.toISOString()).toBe("2027-02-28T20:00:00.000Z");
  });

  it("handles a leap day", () => {
    expect(cambodiaLocalToUtc("2028-02-29T12:00")?.toISOString()).toBe("2028-02-29T05:00:00.000Z");
  });

  it("gives the same answer in winter and summer: Cambodia has no daylight saving", () => {
    expect(cambodiaLocalToUtc("2027-01-15T12:00")?.toISOString()).toBe("2027-01-15T05:00:00.000Z");
    expect(cambodiaLocalToUtc("2027-07-15T12:00")?.toISOString()).toBe("2027-07-15T05:00:00.000Z");
  });

  it.each([
    ["30 February", "2027-02-30T08:00"],
    ["hour 24", "2026-12-01T24:00"],
    ["hour 25", "2026-12-01T25:00"],
    ["minute 60", "2026-12-01T08:60"],
    ["seconds", "2026-12-01T08:00:30"],
    ["a space instead of T", "2026-12-01 08:00"],
    ["a UTC marker", "2026-12-01T08:00Z"],
    ["an explicit offset", "2026-12-01T08:00+07:00"],
    ["a missing time", "2026-12-01"],
    ["a one-digit hour", "2026-12-01T8:00"],
    ["empty text", ""],
    ["surrounding spaces", " 2026-12-01T08:00 "],
  ])("rejects %s", (_label, text) => {
    expect(cambodiaLocalToUtc(text)).toBeNull();
  });
});

describe("utcToCambodiaLocal", () => {
  it("adds 7 hours", () => {
    expect(utcToCambodiaLocal(new Date("2026-12-01T01:00:00Z"))).toBe("2026-12-01T08:00");
  });

  it("rolls into the next Cambodian day for late-evening UTC times", () => {
    expect(utcToCambodiaLocal(new Date("2026-11-30T17:00:00Z"))).toBe("2026-12-01T00:00");
    expect(utcToCambodiaLocal(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01T00:00");
  });

  it("writes midnight as 00:00, never 24:00", () => {
    expect(utcToCambodiaLocal(new Date("2026-12-01T17:00:00Z"))).toBe("2026-12-02T00:00");
  });

  it("drops seconds and milliseconds", () => {
    expect(utcToCambodiaLocal(new Date("2026-12-01T01:00:59.999Z"))).toBe("2026-12-01T08:00");
  });
});

describe("round trips", () => {
  it("cambodiaLocalToUtc then utcToCambodiaLocal returns the original text", () => {
    for (const text of ["2026-12-01T08:00", "2026-12-01T00:00", "2026-12-31T23:59", "2028-02-29T12:30", "2027-07-15T17:45"]) {
      expect(utcToCambodiaLocal(cambodiaLocalToUtc(text)!)).toBe(text);
    }
  });

  it("every minute of a day survives the round trip", () => {
    for (let minutes = 0; minutes < 24 * 60; minutes += 1) {
      const text = `2027-03-14T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      expect(utcToCambodiaLocal(cambodiaLocalToUtc(text)!)).toBe(text);
    }
  });
});

describe("cambodiaMomentFormat", () => {
  const afternoon = new Date("2026-11-05T08:29:00Z"); // 15:29 in Phnom Penh
  const morning = new Date("2026-11-05T02:05:00Z"); // 09:05 in Phnom Penh
  const show = (locale: string, instant: Date) => new Intl.DateTimeFormat(locale, cambodiaMomentFormat(locale)).format(instant);

  it("always shows Cambodia time, whatever the browser's or server's zone", () => {
    expect(cambodiaMomentFormat("en").timeZone).toBe("Asia/Phnom_Penh");
    expect(cambodiaMomentFormat("km").timeZone).toBe("Asia/Phnom_Penh");
    // 08:29 UTC is 15:29 in Cambodia, so the day and clock both come from the Cambodian reading.
    expect(show("en", afternoon)).toMatch(/Nov 5, 2026.*3:29\sPM/);
  });

  it("keeps the 12-hour clock with AM/PM in English", () => {
    expect(show("en", morning)).toMatch(/9:05\sAM/);
    expect(cambodiaMomentFormat("en")).not.toHaveProperty("hourCycle");
  });

  it("uses a 24-hour clock in Khmer, so no Latin AM or PM appears inside Khmer text", () => {
    expect(cambodiaMomentFormat("km").hourCycle).toBe("h23");
    expect(show("km", afternoon)).toContain("15:29");
    expect(show("km", afternoon)).not.toMatch(/[AP]M/);
    expect(show("km", morning)).toContain("09:05");
    expect(show("km", morning)).not.toMatch(/[AP]M/);
  });

  it("writes midnight as 00:xx, never 24:xx, in Khmer", () => {
    const justAfterMidnight = new Date("2026-11-04T17:30:00Z"); // 00:30 on 5 Nov in Phnom Penh
    expect(show("km", justAfterMidnight)).toContain("00:30");
  });
});
