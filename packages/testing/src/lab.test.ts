import { matchInputSchema } from "@mister/match-engine";
import { describe, expect, it } from "vitest";
import baseline from "./baseline.json";
import { compare, findMatch, playQuickRows, playRow, type Report, summarize } from "./lab";
import { inputOf, scenarios } from "./scenarios";

const known = baseline as unknown as Report;
const clone = <T>(value: T): T => structuredClone(value);

/**
 * Plays a few matches of the lab, because the whole of it takes minutes. If one of these fails and
 * the engine was meant to change, run `pnpm lab`, read it and then run `pnpm lab --update`.
 */
describe("the baseline", () => {
  it.each(["league:0", "league:200", "neutral:7", "uneven:31", "shape-532:4", "shape-high:9"])(
    "still describes %s",
    (name) => {
      const { scenario, index, print } = playRow(findMatch(name));
      expect(print).toBe(known[scenario]?.prints[index]);
    },
    30_000,
  );

  it("still describes the quick engines", () => {
    for (const { scenario, index, print } of playQuickRows(findMatch("league:3"))) {
      expect(print, scenario).toBe(known[scenario]?.prints[index]);
    }
  });

  it("covers every match, has no problems and is inside the ranges", () => {
    for (const [name, matches] of Object.entries(scenarios)) {
      expect(known[name]?.matches).toBe(matches.length);
      expect(known[name]?.prints).toHaveLength(matches.length);
    }
    expect(compare(known, known)).toEqual({ outOfRange: [], apart: [], drifted: [], changed: [] });
  });
});

describe("the scenarios", () => {
  const all = Object.values(scenarios).flat();

  it("have at least 1,000 valid matches", () => {
    expect(all.length).toBeGreaterThanOrEqual(1_000);
    for (const match of all.filter(({ index }) => index < 4)) {
      expect(matchInputSchema.safeParse(inputOf(match)).success).toBe(true);
    }
  });

  it("play every pair at both venues", () => {
    const names = Object.keys(scenarios).filter((name) => name !== "league");
    for (const name of names) {
      const matches = scenarios[name] ?? [];
      matches.forEach((first, index) => {
        if (index % 2) return;
        const second = matches[index + 1];
        expect([second?.home, second?.away]).toEqual([first.away, first.home]);
        expect([first.subject, second?.subject]).toEqual(["home", "away"]);
      });
    }
  });

  it("change only the formation of the subject between tactical scenarios", () => {
    const base = inputOf(findMatch("shape-442:5"));
    const wide = inputOf(findMatch("shape-wide:5"));
    expect(wide.seed).toBe(base.seed);
    expect(wide.home).toEqual(base.home);
    expect(wide.away.lineup).not.toEqual(base.away.lineup);
  });
});

describe("the comparison", () => {
  it("names the matches that changed", () => {
    const now = clone(known);
    (now.uneven as Report[string]).prints[12] = "other";
    expect(compare(now, known).changed).toEqual(["uneven:12"]);
  });

  it("reports an average beyond chance, and not one within it", () => {
    const change = (size: number) => {
      const now = clone(known);
      const corners = now.neutral?.metrics.corners as [number, number];
      corners[0] += (size * corners[1]) / Math.sqrt(now.neutral?.matches ?? 1);
      return compare(now, known).drifted;
    };
    expect(change(1)).toEqual([]);
    expect(change(8)).toEqual([expect.stringContaining("neutral corners")]);
  });

  it("reports a league outside the ranges, and a quick engine apart from the full one", () => {
    const now = clone(known);
    (now.league?.metrics.goals as [number, number])[0] = 3.5;
    (now["uneven/statistical"]?.metrics.wins as [number, number])[0] = 0.4;
    const { outOfRange, apart } = compare(now, known);
    expect(outOfRange).toEqual([expect.stringContaining("league goals: 3.5")]);
    expect(apart).toEqual([expect.stringContaining("uneven wins: 0.4 in the statistical engine")]);
  });

  it("averages the matches of a scenario", () => {
    const row = (index: number, goals: number) => ({
      scenario: "league",
      index,
      print: `p${index}`,
      metrics: { goals },
    });
    expect(summarize([row(1, 5), row(0, 1), row(2, 3)])).toEqual({
      league: { matches: 3, metrics: { goals: [3, 2] }, prints: ["p0", "p1", "p2"] },
    });
  });
});
