import {
  campaignOrder,
  formGroups,
  matchLength,
  regulationFor,
  resolveBerths,
  type StandingsSource,
  scheduleStage,
  shuffled,
  stageOrder,
  stagePairings,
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
  type World,
} from "@mister/core";
import { withFitness } from "./condition";
import { countMatch } from "./match-record";
import type { CommandContext } from "./processor";
import { managerClubId, nextManagerMatch, playOther, playOwn } from "./season-match";
import { isOver, resultOf, rulesOf, stageResults } from "./stages";

/** The parts of a career that change while editions are played. */
export type EditionContext = Pick<CommandContext, "newNumber" | "queue" | "messages" | "editions">;

/** When the result of a match is known. */
export function matchEnd({ kickoff }: Pick<EditionMatch, "kickoff">) {
  return instantSchema.parse(kickoff + matchLength);
}

/** The final order of a stage of this season or of the one before, for the berths of another. */
function orderOf(editions: readonly Edition[], { competitionId, season }: SeasonOf) {
  return (source: StandingsSource) => {
    const isPrior = source.from === "priorStandings";
    const edition = editions.find(
      (edition) =>
        edition.competitionId === (isPrior ? source.competitionId : competitionId) &&
        edition.season === (isPrior ? season - 1 : season),
    );
    return edition?.stages.find(({ id }) => id === source.stageId)?.order;
  };
}
type SeasonOf = Pick<Edition, "competitionId" | "season">;

/** The edition with one more stage. Undefined when a club is missing or there is no calendar. */
function withStage(
  { seed, world }: Pick<Career, "seed" | "world">,
  edition: Edition,
  stage: Stage,
  editions: readonly Edition[],
): Edition | undefined {
  const { id, regulation, season, matches, stages } = edition;
  const entrants = resolveBerths(
    stage,
    orderOf([...editions.filter((other) => other.id !== id), edition], edition),
  );
  if (!entrants.ok || entrants.clubIds.some((clubId) => !world.clubs[clubId])) return undefined;
  const { clubIds } = entrants;
  const isFirst = stages.length === 0;
  const random = createRandomState(seed, `edition:${id}${isFirst ? "" : `:${stage.id}`}`);
  const results = matches.flatMap(resultOf);
  const groups = formGroups(
    stage,
    clubIds,
    campaignOrder(regulation.stages, edition.lots, results),
    (clubId) => world.cities[(world.clubs[clubId] as Club).cityId]?.regionId,
  );
  const pairings = stagePairings(random, stage, groups);
  const schedule = (stadiumOf: (clubId: Club["id"]) => Club["stadiumId"]) =>
    scheduleStage(random, { stage, regulation, season }, pairings, stadiumOf, matches);
  // Every club of the list was found above.
  const stadiumOf = (clubId: Club["id"]) => (world.clubs[clubId] as Club).stadiumId;
  let scheduled = schedule(stadiumOf);
  const isNeeded = !isFirst || regulation.outputs.some(({ to }) => to);
  if (!scheduled.ok && isNeeded) {
    // An edition that started has to go on, and the divisions depend on one another. Clubs of a pack
    // that share a stadium then play there on the same day.
    scheduled = schedule((clubId) => entityIdSchemas.stadium.parse(clubId));
  }
  if (!scheduled.ok) return undefined;
  const last = Math.max(0, ...matches.map(({ matchday }) => matchday));
  const added = scheduled.matches.map(({ matchday, ...match }) => ({
    stageId: stage.id,
    matchday: last + matchday,
    ...match,
    stadiumId: stadiumOf(match.homeId),
  }));
  const { lots } = edition;
  return {
    ...edition,
    lots: [
      ...lots,
      ...shuffled(
        random,
        clubIds.filter((clubId) => !lots.includes(clubId)),
      ),
    ],
    stages: [...stages, { id: stage.id, firstMatchday: last + 1, groups }],
    matches: [...matches, ...added].sort((a, b) => a.kickoff - b.kickoff),
  };
}

/** Undefined when a club is missing or the calendar cannot hold every match. */
export function createEdition(
  career: Pick<Career, "seed" | "world">,
  { id: competitionId }: Competition,
  regulation: Regulation,
  season: number,
  editions: readonly Edition[],
): Edition | undefined {
  const id = entityIdSchemas.edition.parse(`career:${competitionId}-${season}`);
  const edition: Edition = {
    id,
    competitionId,
    season,
    regulation,
    lots: [],
    stages: [],
    matches: [],
    players: {},
  };
  return withStage(career, edition, regulation.stages[0] as Stage, editions);
}

/** Ends the stages without a match to play, and starts the ones that waited for them. */
export function withNextStages(
  career: Pick<Career, "seed" | "world">,
  given: Edition,
  editions: readonly Edition[],
): Edition {
  let edition = {
    ...given,
    stages: given.stages.map((stage) => {
      const isOpen = ({ stageId, score }: EditionMatch) => stageId === stage.id && !score;
      if (stage.order || given.matches.some(isOpen)) return stage;
      const results = stageResults(given, stage.id);
      return { ...stage, order: stageOrder(rulesOf(given, stage.id), stage, given.lots, results) };
    }),
  };
  for (const stage of edition.regulation.stages) {
    const started = new Map(edition.stages.map(({ id, order }) => [id, order]));
    const isReady = stage.berths.every(
      (berth) => berth.from !== "stage" || started.get(berth.stageId),
    );
    if (started.has(stage.id) || !isReady) continue;
    const next = withStage(career, edition, stage, editions);
    if (!next) throw new Error(`The stage ${stage.id} could not start`);
    edition = next;
    if (stage.clearsCautions) {
      const players = Object.entries(edition.players).map(([id, player]) => [
        id,
        { ...player, cautions: 0 },
      ]);
      edition.players = Object.fromEntries(players);
    }
  }
  return edition;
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
    if (!edition.matches.some((match) => !match.score && matchEnd(match) <= clock)) continue;
    const players = { ...edition.players };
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
      const banned = countMatch(players, match, played, edition.regulation.cautionLimit);
      fitness.push(played.fitness);
      const { report, ...record } = played.record;
      if (!isOwn) return { ...match, ...record };
      const isMine = (id: string) => players[id as keyof typeof players]?.clubId === clubId;
      const suspended = [...banned].filter(isMine);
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
    const next = withNextStages(career, { ...edition, matches, players }, editions);
    editions[index] = next;
    if (!isOver(next)) continue;
    if (isOwnEdition(next, clubId)) isLast = true;
    else editions[index] = closed(next, false);
  }
  if (isLast) queue.push({ id: newNumber(), at: clock, type: "editionEnd" });
  queueMatches(career, context);
  return withFitness(career.world, new Map(fitness.flatMap((changes) => [...changes])));
}

/** Whether the manager follows it. Without a club, all of them. */
const isOwnEdition = ({ lots }: Edition, clubId: Club["id"] | undefined) =>
  !clubId || lots.includes(clubId);

/** Writes the champion. What happened in each match stays only when the manager followed them. */
function closed(edition: Edition, isOwn: boolean): Edition {
  const output = edition.regulation.outputs.find(({ award }) => award === "champion");
  const order = edition.stages.find(({ id }) => id === output?.stageId)?.order;
  const championId = output && order?.[0]?.[output.first - 1];
  return {
    ...edition,
    matches: isOwn ? edition.matches : edition.matches.map(({ incidents: _, ...match }) => match),
    final: championId ? { championId } : {},
  };
}

/** Closes the editions of the manager that have just ended, with a message about each. */
export function closeEditions(
  career: Pick<Career, "clock" | "world" | "teamId">,
  { editions, messages, newNumber }: EditionContext,
) {
  for (const [index, edition] of editions.entries()) {
    if (edition.final || !isOver(edition)) continue;
    editions[index] = closed(edition, true);
    messages.push({
      id: newNumber(),
      at: career.clock,
      type: "leagueEnded",
      personIds: [],
      editionId: edition.id,
      read: false,
    });
  }
}
