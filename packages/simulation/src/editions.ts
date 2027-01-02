import {
  computeStandings,
  matchLength,
  type Result,
  regulationFor,
  resolveBerths,
  roundRobin,
  scheduleStage,
  shuffled,
} from "@mister/competitions";
import {
  type Career,
  type Club,
  type Competition,
  createRandomState,
  dateOfDay,
  type Edition,
  type EditionMatch,
  entityIdSchemas,
  instantSchema,
  localDay,
  type Regulation,
  type Stage,
  type StandingsRow,
  type World,
} from "@mister/core";
import { withFitness } from "./condition";
import { countMatch } from "./match-record";
import type { CommandContext } from "./processor";
import { managerClubId, nextManagerMatch, playOther, playOwn } from "./season-match";

/** The parts of a career that change while editions are played. */
export type EditionContext = Pick<CommandContext, "newNumber" | "queue" | "messages" | "editions">;

/** When the result of a match is known. */
export function matchEnd({ kickoff }: Pick<EditionMatch, "kickoff">) {
  return instantSchema.parse(kickoff + matchLength);
}

export function stageOf({ stages }: Regulation): Stage {
  return stages[0] as Stage;
}

/** The standings now, or the final ones once the edition is over. */
export function standingsOf({ regulation, lots, matches, final }: Edition): StandingsRow[] {
  if (final) return final.standings;
  const results = matches.flatMap(({ homeId, awayId, score }): Result[] =>
    score ? [{ homeId, awayId, homeGoals: score.home, awayGoals: score.away }] : [],
  );
  return computeStandings(stageOf(regulation), lots, results);
}

/** Undefined when a club is missing or the calendar cannot hold every match. */
function createEdition(
  { seed, world }: Career,
  { id: competitionId }: Competition,
  regulation: Regulation,
  season: number,
  editions: readonly Edition[],
): Edition | undefined {
  const stage = stageOf(regulation);
  const entrants = resolveBerths(stage, (source) =>
    source.from === "priorStandings"
      ? editions
          .find((edition) => {
            const isSource = edition.competitionId === source.competitionId;
            return isSource && edition.season === season - 1;
          })
          ?.final?.standings.map(({ clubId }) => clubId)
      : undefined,
  );
  if (!entrants.ok || entrants.clubIds.some((clubId) => !world.clubs[clubId])) return undefined;
  const { clubIds } = entrants;
  const id = entityIdSchemas.edition.parse(`career:${competitionId}-${season}`);
  const random = createRandomState(seed, `edition:${id}`);
  const schedule = scheduleStage(
    random,
    { stage, regulation, season },
    roundRobin(random, clubIds, stage.legs),
    // Every club of the list was found above.
    (clubId) => (world.clubs[clubId] as Club).stadiumId,
  );
  if (!schedule.ok) return undefined;
  const lots = shuffled(random, clubIds);
  return { id, competitionId, season, regulation, lots, matches: schedule.matches, players: {} };
}

/**
 * Puts the next matches in the queue. There is one event at a time for all that end together, and
 * another for the next kickoff of the manager.
 */
function queueMatches(career: Career, { editions, queue, newNumber }: EditionContext) {
  const next = nextManagerMatch({ ...career, editions });
  const isQueued = queue.some(({ type }) => type === "kickoff");
  if (next && !isQueued && next.match.kickoff > career.clock) {
    queue.push({ id: newNumber(), at: next.match.kickoff, type: "kickoff" });
  }
  const index = queue.findIndex(({ type }) => type === "matches");
  if (index >= 0) queue.splice(index, 1);
  const ends = editions.flatMap(({ matches }) =>
    matches.filter(({ score }) => !score).map((match) => matchEnd(match)),
  );
  if (ends.length === 0) return;
  const at = instantSchema.parse(Math.min(...ends));
  queue.push({ id: newNumber(), at, type: "matches" });
}

/**
 * Starts this year's edition of every competition. A career that is already past the first match
 * waits for the next year, so that no result is ever invented.
 * shortcut: assumes that seasons start in January, until a competition has another calendar.
 */
export function startEditions(career: Career, context: EditionContext): void {
  const { clock, competitions } = career;
  const { editions, messages, newNumber } = context;
  for (const competition of competitions) {
    const timeZone = competition.regulations[0]?.timeZone ?? "";
    const season = Number(dateOfDay(localDay(clock, timeZone)).slice(0, 4));
    const regulation = regulationFor(competition.regulations, season);
    if (!regulation) continue;
    const edition = createEdition(career, competition, regulation, season, editions);
    if (!edition) {
      messages.push({
        id: newNumber(),
        at: clock,
        type: "leagueNotHeld",
        personIds: [],
        read: false,
      });
    } else if (edition.matches.every(({ kickoff }) => kickoff > clock)) editions.push(edition);
  }
  queueMatches(career, context);
}

/** `startEditions` for a career outside a command, such as a new or a migrated one. */
export const withEditions = (career: Career): Career => outside(career, startEditions);

/** For a career from before the manager's matches stopped the calendar. */
export const withKickoff = (career: Career): Career => outside(career, queueMatches);

function outside(career: Career, change: (career: Career, context: EditionContext) => void) {
  let { nextEntityNumber } = career;
  const context: EditionContext = {
    newNumber: () => nextEntityNumber++,
    queue: [...career.queue],
    messages: [...career.messages],
    editions: [...career.editions],
  };
  change(career, context);
  const { queue, messages, editions } = context;
  return { ...career, queue, messages, editions, nextEntityNumber };
}

/**
 * Plays every match that has ended by now and has no score yet, so none is ever played twice.
 * Returns the world with what the matches took from the players.
 */
export function playMatches(
  career: Career,
  context: EditionContext & Pick<CommandContext, "own">,
): World {
  const { clock } = career;
  const { editions, queue, messages, newNumber } = context;
  const clubId = managerClubId(career);
  const fitness: Parameters<typeof withFitness>[1][] = [];
  let isLast = false;
  for (const [index, edition] of editions.entries()) {
    if (edition.final) continue;
    let { players } = edition;
    const matches = edition.matches.map((match) => {
      if (match.score || matchEnd(match) > clock) return match;
      const isHome = match.homeId === clubId;
      const isOwn = isHome || match.awayId === clubId;
      const side = isHome ? "home" : "away";
      const played = isOwn
        ? // Without one, the manager is on holiday. A team without changes can always play.
          (context.own ?? playOwn(career, { edition, match, side }))
        : playOther(career, edition, match);
      if (!played) throw new Error("The match could not be played");
      const counted = countMatch(players, match, played, edition.regulation.cautionLimit);
      players = counted.players;
      fitness.push(played.fitness);
      const { report, ...record } = played.record;
      if (!isOwn) return { ...match, ...record };
      const isMine = (id: string) => players[id as keyof typeof players]?.clubId === clubId;
      const suspended = [...counted.suspended].filter(isMine);
      if (suspended.length > 0) {
        messages.push({
          id: newNumber(),
          at: clock,
          type: "suspended",
          personIds: suspended,
          editionId: edition.id,
          read: false,
        });
      }
      if (!report) return { ...match, ...record };
      const after = [...played.fitness].map(([id, fitness]) => ({ id, fitness }));
      const own = after.filter(({ id }) => isMine(id));
      return { ...match, ...record, report: { ...report, fitness: own, suspended } };
    });
    editions[index] = { ...edition, matches, players };
    if (matches.every(({ score }) => score)) isLast = true;
  }
  if (isLast) queue.push({ id: newNumber(), at: clock, type: "editionEnd" });
  queueMatches(career, context);
  return withFitness(career.world, new Map(fitness.flatMap((changes) => [...changes])));
}

/** Writes the champion and the final standings of the editions that have just ended. */
export function closeEditions(
  { clock }: Career,
  { editions, messages, newNumber }: EditionContext,
) {
  for (const [index, edition] of editions.entries()) {
    if (edition.final || edition.matches.some(({ score }) => !score)) continue;
    const standings = standingsOf(edition);
    const output = edition.regulation.outputs.find(({ award }) => award === "champion");
    const champion = standings[(output?.first ?? 1) - 1];
    if (!champion) continue;
    editions[index] = { ...edition, final: { championId: champion.clubId, standings } };
    messages.push({
      id: newNumber(),
      at: clock,
      type: "leagueEnded",
      personIds: [],
      editionId: edition.id,
      read: false,
    });
  }
}
