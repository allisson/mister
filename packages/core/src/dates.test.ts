import { describe, expect, it } from "vitest";
import {
  calendarDateSchema,
  dateOfDay,
  dayNumber,
  firstEvents,
  instantSchema,
  localDay,
  morning,
  nextYearly,
} from ".";

const date = (text: string) => calendarDateSchema.parse(text);
const instant = (text: string) => instantSchema.parse(Date.parse(text));

describe("calendar", () => {
  it("agrees with the browser's calendar on every day of four centuries", () => {
    const first = Date.parse("1899-12-31") / 86_400_000;
    for (let number = first; number < first + 146_097; number++) {
      const text = new Date(number * 86_400_000).toISOString().slice(0, 10);
      if (dateOfDay(number) !== text || dayNumber(date(text)) !== number) {
        expect([dateOfDay(number), dayNumber(date(text))]).toEqual([text, number]);
      }
    }
  });

  it.each([
    "America/Noronha",
    "America/Sao_Paulo",
    "America/Recife",
    "America/Manaus",
    "America/Cuiaba",
    "America/Rio_Branco",
  ])("starts the day at 9:00 in %s, as the browser sees it", (timeZone) => {
    const start = morning(dayNumber(date("2027-01-01")), timeZone);
    const format = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      dateStyle: "short",
      timeStyle: "short",
    });
    expect(format.format(start)).toBe("2027-01-01 09:00");
    expect(dateOfDay(localDay(start, timeZone))).toBe("2027-01-01");
  });

  it("uses the local day, not the day in UTC", () => {
    const night = instant("2027-01-01T03:30Z");
    expect(dateOfDay(localDay(night, "America/Sao_Paulo"))).toBe("2027-01-01");
    expect(dateOfDay(localDay(night, "America/Manaus"))).toBe("2026-12-31");
  });

  it("refuses a zone it does not know", () => {
    expect(() => localDay(instant("2027-01-01"), "Europe/Lisbon")).toThrow(RangeError);
    expect(() => localDay(instant("2027-01-01"), "constructor")).toThrow(RangeError);
  });
});

describe("yearly events", () => {
  it("come on a later day, never later on the same day", () => {
    const next = (clock: string) =>
      new Date(nextYearly("contractsRenewed", instant(clock), "America/Sao_Paulo")).toISOString();
    expect(next("2027-12-30T23:59-03:00")).toBe("2027-12-31T12:00:00.000Z");
    expect(next("2027-12-31T00:00-03:00")).toBe("2028-12-31T12:00:00.000Z");
  });

  it("fill the queue of a career with IDs of their own", () => {
    const events = firstEvents(instant("2027-01-01T12:00Z"), "America/Manaus", 7);
    expect(events.map(({ id }) => id)).toEqual([7, 8, 9, 10, 11]);
    expect(new Date(events[0]?.at ?? 0).toISOString()).toBe("2027-12-01T13:00:00.000Z");
  });
});
