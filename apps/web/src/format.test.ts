import { initI18n } from "@mister/ui";
import { expect, test } from "vitest";
import * as format from "./format";

const plain = (text: string) => text.replace(/\s/g, " ");

test("shows game dates in the club's time zone", () => {
  const clock = Date.UTC(2027, 0, 1, 2);
  expect(format.localDate(clock, "America/Sao_Paulo")).toBe("2026-12-31");
  expect(format.shortDate(clock + 86_400_000, "America/Sao_Paulo")).toBe("1 jan 2027");
  expect(format.longDate(clock + 86_400_000, "UTC")).toBe("sábado, 2 de janeiro de 2027");
  expect(format.calendarDate("2029-12-31")).toBe("31/12/2029");
});

test("counts a birthday only from its day on", () => {
  expect(format.ageOn("2027-01-01", "2000-01-01")).toBe(27);
  expect(format.ageOn("2027-01-01", "2000-01-02")).toBe(26);
});

test("writes numbers as a Brazilian reader expects", () => {
  expect(plain(format.money({ amount: 17_000_000, currency: "BRL" }))).toBe("R$ 170.000");
  expect(plain(format.roundNumber(5_200_000))).toBe("5,2 milhões");
  expect(format.fileSize(1_540_000)).toBe("1,5 MB");
});

test("names today and yesterday when something was saved", async () => {
  const t = await initI18n();
  const now = new Date(2027, 0, 10, 0, 30).getTime();
  const at = (hours: number) => format.savedTime(t, now - hours * 3_600_000, now);
  expect(at(0)).toBe("hoje, 00:30");
  expect(at(1)).toBe("ontem, 23:30");
  expect(at(48)).toBe("08/01/2027, 00:30");
});

test("searches without accents or case", () => {
  expect(format.matches("João Conceição", " conceicao")).toBe(true);
  expect(format.matches("João", "maria")).toBe(false);
});
