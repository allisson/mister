import type { Berth, EntityId, Stage } from "@mister/core";

type ClubId = EntityId<"club">;
export type StandingsSource = Exclude<Berth, { from: "list" }>;

export type BerthProblem = {
  reason: "missingStandings" | "vacantBerth";
  /** Position in the berths of the stage. */
  berth: number;
  /** The place in the standings nobody can fill. */
  place?: number;
  /** The club that already had another berth. */
  clubId?: ClubId;
};

export type Entrants = { ok: true; clubIds: ClubId[] } | { ok: false; problems: BerthProblem[] };

/**
 * The clubs of a stage. `standingsOf` gives the final order of another stage, one list for each of
 * its groups, or undefined when it has none. Any berth left without a club is reported, and then no
 * club is returned.
 */
export function resolveBerths(
  stage: Stage,
  standingsOf: (source: StandingsSource) => readonly (readonly ClubId[])[] | undefined,
): Entrants {
  const problems: BerthProblem[] = [];
  const entrants = new Set<ClubId>();
  const vacancies: {
    berth: number;
    place?: number;
    clubId?: ClubId;
    /** Who comes next in the standings. */
    substitutes: readonly ClubId[];
  }[] = [];

  // Every club takes its own berth first, so that no substitute takes the place of one of them.
  stage.berths.forEach((source, berth) => {
    if (source.from === "list") {
      for (const clubId of source.clubIds) {
        if (entrants.has(clubId)) vacancies.push({ berth, clubId, substitutes: [] });
        entrants.add(clubId);
      }
      return;
    }
    const groups = standingsOf(source);
    const gone = new Set<ClubId>();
    let isKnown = groups !== undefined;
    for (const { stageId, first, last } of (source.from === "priorStandings" && source.except) ||
      []) {
      const left = standingsOf({ ...source, stageId });
      if (!left) isKnown = false;
      for (const clubs of left ?? []) for (const id of clubs.slice(first - 1, last)) gone.add(id);
    }
    if (!groups || !isKnown) {
      problems.push({ reason: "missingStandings", berth });
      return;
    }
    for (const standings of groups) {
      const substitutes = source.replace
        ? standings.slice(source.last).filter((clubId) => !gone.has(clubId))
        : [];
      for (let place = source.first; place <= source.last; place++) {
        const clubId = standings[place - 1];
        if (clubId === undefined) vacancies.push({ berth, place, substitutes });
        else if (gone.has(clubId)) continue;
        else if (entrants.has(clubId)) vacancies.push({ berth, place, clubId, substitutes });
        else entrants.add(clubId);
      }
    }
  });

  for (const { substitutes, ...vacancy } of vacancies) {
    const substitute = substitutes.find((clubId) => !entrants.has(clubId));
    if (substitute === undefined) problems.push({ reason: "vacantBerth", ...vacancy });
    else entrants.add(substitute);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, clubIds: [...entrants] };
}
