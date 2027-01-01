import { describe, expect, it } from "vitest";
import {
  chooseTeam,
  type MatchRules,
  playReduced,
  playStatistical,
  quickEventSchema,
  type Side,
  teamStrength,
} from ".";
import { testInput, testSquad } from "./scenario";

const seeds = Array.from({ length: 150 }, (_, index) => `quick ${index}`);
const sides = ["home", "away"] as const;
const statistical = (seed: string, rules: Partial<MatchRules> = {}, home = 1, away = 2) => {
  const input = testInput(seed, home, away, rules);
  return playStatistical({
    ...input,
    home: teamStrength(input.home),
    away: teamStrength(input.away),
  });
};

describe("the reduced engine", () => {
  const matches = seeds.map((seed) => playReduced(testInput(seed)));

  it("repeats itself with the same seed", () => {
    expect(playReduced(testInput("quick 0"))).toEqual(matches[0]);
    expect(matches[1]).not.toEqual(matches[0]);
  });

  it("gets the score from valid events", () => {
    for (const { events, score } of matches) {
      for (const side of sides) {
        const goals = events.filter(
          (event) => event.type === "shot" && event.side === side && event.outcome === "goal",
        );
        expect(goals).toHaveLength(score[side]);
      }
    }
    for (const event of matches.slice(0, 20).flatMap(({ events }) => events)) {
      expect(quickEventSchema.parse(event)).toEqual(event);
    }
  });

  it("lets only players on the pitch take part, within the limits of substitutions", () => {
    let sentOff = 0;
    for (const [index, { events }] of matches.entries()) {
      const input = testInput(seeds[index] as string);
      for (const side of sides) {
        const pitch = new Set<string>(input[side].lineup.map(({ playerId }) => playerId));
        const windows = new Set<string>();
        let made = 0;
        let absent = 0;
        for (const event of events.filter((found) => found.side === side)) {
          if (event.type === "substitution") {
            // An injured player already left.
            pitch.delete(event.offId);
            if (pitch.has(event.onId)) absent++;
            pitch.add(event.onId);
            windows.add(`${event.period} ${event.minute}`);
            made++;
            continue;
          }
          if (!pitch.has(event.playerId)) absent++;
          if (event.type === "card" && event.card !== "yellow") {
            pitch.delete(event.playerId);
            sentOff++;
          }
        }
        expect(absent).toBe(0);
        expect(made).toBeLessThanOrEqual(5);
        expect(windows.size).toBeLessThanOrEqual(3);
      }
    }
    expect(sentOff).toBeGreaterThan(0);
  });

  it("abandons a match in which a team runs out of players", () => {
    const input = testInput("few", 1, 2, { minimumPlayers: 11 });
    input.home.automaticSubstitutions = input.away.automaticSubstitutions = false;
    const reasons = seeds.map((seed) => playReduced({ ...input, seed }).reason);
    expect(new Set(reasons)).toEqual(new Set(["played", "abandoned"]));
  });
});

describe("the statistical engine", () => {
  it("repeats itself with the same seed", () => {
    expect(seeds.map((seed) => statistical(seed))).toEqual(seeds.map((seed) => statistical(seed)));
    expect(new Set(seeds.map((seed) => JSON.stringify(statistical(seed)))).size).toBeGreaterThan(5);
  });
});

describe("both quick engines", () => {
  const engines = {
    reduced: (seed: string, rules: Partial<MatchRules>, home: number, away: number) =>
      playReduced(testInput(seed, home, away, rules)),
    statistical,
  };

  it.each(Object.entries(engines))("%s: goes to extra time and kicks only if drawn", (_, play) => {
    let kicks = 0;
    for (const seed of seeds) {
      const plain = play(seed, {}, 1, 2);
      expect(plain.shootout).toBeUndefined();
      const { score, shootout } = play(seed, { extraTime: true, shootout: true }, 1, 2);
      if (plain.score.home !== plain.score.away) expect(score).toEqual(plain.score);
      expect(shootout !== undefined).toBe(score.home === score.away);
      if (!shootout) continue;
      kicks++;
      expect(shootout.home).not.toBe(shootout.away);
      const most = Math.max(shootout.home, shootout.away);
      if (most > 5) expect(Math.abs(shootout.home - shootout.away)).toBe(1);
    }
    expect(kicks).toBeGreaterThan(10);
  });

  it.each(Object.entries(engines))("%s: favors the stronger team, home or away", (_, play) => {
    const strength = (club: number) => {
      const { attack, defense } = teamStrength(chooseTeam(testSquad(club)));
      return attack + defense;
    };
    const ranking = Array.from({ length: 20 }, (_, index) => index + 1).sort(
      (a, b) => strength(b) - strength(a),
    );
    const [best = 0, worst = 0] = [ranking[0], ranking.at(-1)];
    const wins = (home: number, away: number, side: Side) =>
      seeds.filter((seed) => {
        const { score } = play(seed, {}, home, away);
        return score[side] > score[side === "home" ? "away" : "home"];
      }).length / seeds.length;
    expect(wins(best, worst, "home")).toBeGreaterThan(0.6);
    expect(wins(worst, best, "away")).toBeGreaterThan(0.5);
  });
});

it("makes a team with fewer good players weaker", () => {
  const team = chooseTeam(testSquad(1));
  const tired = team.players.map((player) => ({
    ...player,
    attributes: Object.fromEntries(
      Object.entries(player.attributes).map(([name, value]) => [name, value - 90]),
    ) as typeof player.attributes,
  }));
  const before = teamStrength(team);
  const after = teamStrength({ ...team, players: tired });
  expect(after.attack).toBeLessThan(before.attack);
  expect(after.defense).toBeLessThan(before.defense);
});
