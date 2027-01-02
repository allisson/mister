import {
  type AssetId,
  type Career,
  type CareerTitle,
  type ClubCard,
  type CommandResponse,
  careerIdSchema,
  clubCard,
  engineVersion,
  type Lineup,
  type LiveChange,
  liveChangeSchema,
  type MatchChanges,
  type Moment,
  momentSchema,
  type OpenMatch,
  type Tactic,
  type Terms,
  tacticSchema,
  type World,
  worldAssets,
} from "@mister/core";
import {
  type Asset,
  type BaseDatabase,
  compareWorlds,
  composeWorld,
  type Pack,
  type PackProblem,
  readPack,
} from "@mister/data-packs";
import { demoDatabase, generateWorld, pyramid } from "@mister/generator";
import { type Film, filmMatch } from "@mister/match-viewer/film";
import {
  advancedDay,
  availableSquad,
  type CalendarItem,
  type CareerView,
  type ClubList,
  type ClubView,
  type CommandHandlers,
  type CompetitionItem,
  type CompetitionView,
  type ContractsView,
  calendarView,
  careerView,
  clubList,
  clubView,
  competitionList,
  competitionView,
  contractsView,
  type DealView,
  dealViews,
  type ExhibitionChoice,
  exhibition,
  firstDivisions,
  fixLineup,
  gameHandlers,
  hasReached,
  historyView,
  type Interest,
  type LeagueSummary,
  LiveMatch,
  type LiveResult,
  type LiveTeam,
  leagueSummary,
  type MarketRow,
  type MarketSearch,
  type MarketSummary,
  type MatchTeams,
  type MatchView,
  type MessageItem,
  type MessageView,
  marketSummary,
  matchdayView,
  messageList,
  messageView,
  type NewCareer,
  nextManagerMatch,
  openDivisions,
  type PlanView,
  type PlayerMarket,
  type PlayerView,
  type PreMatch,
  planView,
  playerMarket,
  playerView,
  preMatchView,
  processCommand,
  type ReportView,
  type RoundView,
  type RulesView,
  reportView,
  roundView,
  rulesView,
  type Scorer,
  type SeasonSummary,
  type SeasonView,
  type StageView,
  scorersView,
  searchMarket,
  seasonView,
  stageView,
  startCareer,
  suggestLineup,
  suspendedIn,
  tacticInUse,
  termsOutlook,
  unregisteredFor,
  watchedRows,
  watchPending,
} from "@mister/simulation";
import {
  type CareerSession,
  type MisterStorage,
  type Rollback,
  type Save,
  StorageError,
} from "@mister/storage";

export interface OpenCareer extends CareerView {
  readOnly: boolean;
  /** Only on the opening that recovered the career. */
  rollback: Rollback | undefined;
}

export interface CareerSummary extends CareerTitle {
  id: string;
  clock: number;
  savedAt: number;
}

export type SaveSummary = Pick<Save, "id" | "kind" | "name" | "clock" | "savedAt">;

export interface PackSummary {
  id: string;
  name: string;
  version: string;
}

export interface NewCareerOptions extends ClubList {
  database: { id: string; version: string };
  packs: PackSummary[];
  /** Bytes the new career will take, approximately. */
  size: number;
}

/** A club, person or other entity as the preview shows it. */
export interface PackSubject {
  collection: string;
  id: string;
  name: string;
  club?: ClubCard;
}

/**
 * For an image, whether there is one. Undefined when the value is absent, or when only the name of
 * the field can describe it.
 */
export type PreviewValue = string | number | boolean | undefined;

export interface PackPreview {
  pack: PackSummary;
  /** The installed version that this one replaces. */
  replaces: string | undefined;
  conflicts: (PackSubject & {
    field: string;
    lost: { pack: string; value: PreviewValue };
    won: { pack: string; value: PreviewValue };
  })[];
  changes: (PackSubject & {
    kind: "added" | "updated" | "removed";
    fields: { field: string; before: PreviewValue; after: PreviewValue }[];
  })[];
  /** How many there are in all, because the lists above stop at `previewLimit`. */
  totals: { conflicts: number; changes: number };
}

export type PackResult<T> = { ok: true; value: T } | { ok: false; problems: PackProblem[] };

export const previewLimit = 50;

/** Steps of the match engine in one call: a minute of play. */
const filmSteps = 1200;

/** A season match that is ready to be watched. */
export interface WatchedMatch {
  teams: MatchTeams;
  round: RoundView;
  /** Where the manager left it. Null at kickoff. */
  watched: Moment | null;
  assistantSubstitutes: boolean;
}

interface PlayingMatch {
  match: LiveMatch;
  /** Changes of a match left halfway, still to be made again. */
  due: MatchChanges;
  /** Whether it belongs to the career. */
  isStored: boolean;
}

const textFields = ["name", "primaryColor", "secondaryColor", "birthDate"];
const numberFields = ["capacity", "supporters"];
const imageFields = ["badge", "photo"];

let demoBase: BaseDatabase | undefined;
function baseDatabase(): BaseDatabase {
  const { id, version, seed } = demoDatabase;
  demoBase ??= { id, version, world: generateWorld(seed) };
  return demoBase;
}

/**
 * Everything the interface can ask for. It owns the open career and runs inside the Worker, one
 * call at a time. Results are copies, small enough to send on every change.
 */
export class GameService {
  private session: CareerSession | undefined;
  private live: PlayingMatch | undefined;
  private staged: { pack: Pack; assets: Map<AssetId, Asset> } | undefined;

  constructor(
    private readonly storage: MisterStorage,
    private readonly handlers: CommandHandlers = gameHandlers,
  ) {}

  // Careers

  async careers(): Promise<CareerSummary[]> {
    const saves = await this.storage.careers();
    return saves.map(({ id, clock, savedAt, title }) => ({ id, clock, savedAt, ...title }));
  }

  async newCareerOptions(): Promise<NewCareerOptions> {
    const packs = await this.storage.packs();
    const { world } = compose(packs);
    let size = 2 * JSON.stringify(world).length;
    for (const id of worldAssets(world)) {
      size += (await this.storage.asset(id))?.bytes.length ?? 0;
    }
    const { id, version } = baseDatabase();
    const clubs = clubList(world, firstDivisions(pyramid));
    return { database: { id, version }, packs: packs.map(summary), ...clubs, size };
  }

  async createCareer(choice: NewCareer): Promise<string> {
    const { world, packs } = compose(await this.storage.packs());
    const { id, version } = baseDatabase();
    const career = startCareer(choice, {
      id: newCareerId(),
      database: { id, version },
      packs,
      competitions: [...pyramid],
      world,
    });
    await this.storage.createCareer(career);
    return career.id;
  }

  async openCareer(id: string): Promise<OpenCareer> {
    await this.close();
    const session = await this.storage.openCareer(careerIdSchema.parse(id));
    this.session = session;
    return this.view(session.rollback);
  }

  async currentCareer(): Promise<OpenCareer> {
    return this.view(undefined);
  }

  /** Lets another tab write. */
  async close(): Promise<void> {
    const { session } = this;
    this.session = undefined;
    await session?.close();
  }

  async deleteCareer(id: string): Promise<void> {
    if (this.session?.careerId === id) await this.close();
    await this.storage.deleteCareer(careerIdSchema.parse(id));
  }

  exportCareer(id: string, saveId?: string): Promise<Blob> {
    return this.storage.exportCareer(careerIdSchema.parse(id), saveId);
  }

  importCareer(file: Blob): Promise<string> {
    return this.storage.importCareer(file);
  }

  /** Applies one command and stores the result before answering. */
  async command(message: unknown): Promise<CommandResponse> {
    const session = this.open();
    const { career, response } = processCommand(session.career, this.handlers, message);
    // A rejected command or a retry leaves the career as it was.
    if (career !== session.career) {
      await session.commit(career);
      // At the kickoff, which comes before a match, and right after it.
      const { type } = message as { type: string };
      if (advancedDay(response)?.stopped || type === "PlayMatch") await session.autosave();
    }
    return response;
  }

  // Saves of the open career

  async saves(): Promise<SaveSummary[]> {
    const saves = await this.storage.saves(this.open().careerId);
    return saves
      .filter(({ kind }) => kind !== "current")
      .map(({ id, kind, name, clock, savedAt }) => ({
        id,
        kind,
        ...(name && { name }),
        clock,
        savedAt,
      }))
      .reverse();
  }

  async saveAs(name: string): Promise<void> {
    await this.open().saveAs(name);
  }

  async loadSave(id: string): Promise<void> {
    await this.open().load(id);
  }

  async deleteSave(id: string): Promise<void> {
    const session = this.open();
    if (session.readOnly) throw new StorageError("readOnly");
    await this.storage.deleteSave(id);
  }

  // Queries about the open career

  async club(id: string): Promise<ClubView | null> {
    return clubView(this.open().career, id);
  }

  async clubs(): Promise<ClubList> {
    const { career } = this.open();
    return clubList(career.world, openDivisions(career));
  }

  async player(id: string): Promise<PlayerView | null> {
    return playerView(this.open().career, id);
  }

  async messages(): Promise<MessageItem[]> {
    return messageList(this.open().career);
  }

  async plan(): Promise<PlanView> {
    const { career } = this.open();
    const suspended = suspendedIn(nextManagerMatch(career)?.edition);
    return planView(career, suspended, unregisteredFor(career));
  }

  /** The lineup with who cannot play replaced by the assistant. */
  async fixLineup(): Promise<Lineup> {
    return fixLineup(this.open().career);
  }

  /** Who the assistant would play with a tactic. */
  async suggestLineup(tactic: Tactic): Promise<Lineup> {
    const { career } = this.open();
    return suggestLineup(availableSquad(career), tacticSchema.parse(tactic));
  }

  async message(id: number): Promise<MessageView | null> {
    return messageView(this.open().career, id);
  }

  async calendar(): Promise<CalendarItem[]> {
    return calendarView(this.open().career);
  }

  async league(): Promise<LeagueSummary | null> {
    return leagueSummary(this.open().career);
  }

  async competition(id: string, season?: number): Promise<CompetitionView | null> {
    return competitionView(this.open().career, id, season);
  }

  /** Every division in a season, in order. */
  async competitions(season: number): Promise<CompetitionItem[]> {
    return competitionList(this.open().career, season);
  }

  /** The tables or the ties of a stage. */
  async stage(
    id: string,
    season: number,
    stageId: string,
    group?: number,
  ): Promise<StageView | null> {
    return stageView(this.open().career, id, season, stageId, group);
  }

  async rules(id: string, season: number): Promise<RulesView | null> {
    return rulesView(this.open().career, id, season);
  }

  async matchday(
    id: string,
    season: number,
    matchday: number,
    group?: number,
  ): Promise<MatchView[]> {
    return matchdayView(this.open().career, id, season, matchday, group);
  }

  async scorers(id: string, season: number, by: "goals" | "assists"): Promise<Scorer[]> {
    return scorersView(this.open().career, id, season, by);
  }

  async preMatch(): Promise<PreMatch | null> {
    return preMatchView(this.open().career, engineVersion);
  }

  async report(id: string, season: number, matchday: number): Promise<ReportView | null> {
    return reportView(this.open().career, id, season, matchday);
  }

  async history(): Promise<SeasonSummary[]> {
    return historyView(this.open().career);
  }

  async market(): Promise<MarketSummary> {
    return marketSummary(this.open().career);
  }

  async searchMarket(search: MarketSearch): Promise<{ total: number; rows: MarketRow[] }> {
    return searchMarket(this.open().career, search);
  }

  async watched(): Promise<MarketRow[]> {
    return watchedRows(this.open().career);
  }

  /** Every negotiation, newest first. */
  async deals(): Promise<DealView[]> {
    return dealViews(this.open().career);
  }

  async marketPlayer(id: string): Promise<PlayerMarket | null> {
    return playerMarket(this.open().career, id);
  }

  /** What the assistant expects the player to say to these terms. */
  async outlook(id: string, terms: Terms): Promise<Interest | null> {
    return termsOutlook(this.open().career, id, terms);
  }

  async contracts(): Promise<ContractsView> {
    return contractsView(this.open().career);
  }

  async season(id: string, season: number): Promise<SeasonView | null> {
    return seasonView(this.open().career, id, season);
  }

  async image(id: AssetId): Promise<Blob | undefined> {
    const asset = await this.storage.asset(id);
    return asset && new Blob([asset.bytes], { type: asset.type });
  }

  // Matches being watched, one at a time

  /** Starts a match that is never stored, in the place of the last one. */
  async startExhibition(choice: ExhibitionChoice): Promise<MatchTeams> {
    const { career } = this.open();
    const { input, teams } = exhibition(career, choice);
    const match = new LiveMatch(input, teams.side, tacticInUse(career.plan));
    this.live = { match, due: [], isStored: false };
    return teams;
  }

  /**
   * Goes on with the match that StartMatch kicked off, from the kickoff: playing it again gives the
   * same pictures until the moment where the manager left.
   */
  async watchMatch(): Promise<WatchedMatch | null> {
    const { career } = this.open();
    const found = watchPending(career);
    const round = roundView(career);
    if (!found || !round || !career.match) return null;
    const { input, teams, plan } = found;
    const { changes, watched } = career.match;
    const match = new LiveMatch(input, teams.side, tacticInUse(plan));
    this.live = { match, due: [...changes], isStored: true };
    const { assistantSubstitutes } = changes.at(-1)?.change ?? plan;
    return { teams, round, watched, assistantSubstitutes };
  }

  /** Plays the next minute of it. */
  async film(): Promise<Film> {
    const { match, due } = this.playing();
    const [next] = due;
    const film = filmMatch(match.match, filmSteps, (state) =>
      next ? hasReached(state, next.moment) : false,
    );
    match.keep();
    if (next && (film.isFinished || hasReached(match.match.state, next.moment))) {
      due.shift();
      const { ok } = match.change(next.moment, next.change);
      if (!ok) throw new StorageError("damaged", "A change of the match is no longer possible");
      return { ...film, isFinished: false };
    }
    return film;
  }

  /** The team of the manager at the moment being watched. */
  async liveTeam(moment: Moment): Promise<LiveTeam> {
    return this.playing().match.at(momentSchema.parse(moment));
  }

  /** Changes the team at a moment. What came after it is forgotten, and has to be filmed again. */
  async changeTeam(given: Moment, change: LiveChange): Promise<LiveResult> {
    const live = this.playing();
    const moment = momentSchema.parse(given);
    const made = { moment, change: liveChangeSchema.parse(change) };
    const result = live.match.change(moment, made.change);
    const session = this.open();
    const { match } = session.career;
    if (result.ok && live.isStored && match) {
      await session.note({ ...match, watched: moment, changes: [...match.changes, made] });
    }
    return result;
  }

  /** Where the manager is, to go on from there another day. */
  async keepMoment(moment: Moment, score: OpenMatch["score"]): Promise<void> {
    const session = this.open();
    const { match } = session.career;
    // The last one can arrive after the match ended, or in a career that is only being read.
    if (match && !session.readOnly) await session.note({ ...match, watched: moment, score });
  }

  /** What PlayMatch needs to end the match as it was watched. */
  async matchChanges(): Promise<MatchChanges> {
    const { career } = this.open();
    return careerView(career).match === "open" ? (career.match?.changes ?? []) : [];
  }

  // Packs

  async packs(): Promise<PackSummary[]> {
    return (await this.storage.packs()).map(summary);
  }

  /** Reads a file and says what installing it would do. Nothing is stored until `installPack`. */
  async previewPack(file: Blob): Promise<PackResult<PackPreview>> {
    this.staged = undefined;
    const reading = await readPack(file);
    if (!reading.ok) return reading;
    const { pack, assets } = reading;
    const installed = await this.storage.packs();
    const { id } = pack.manifest;
    const after = composeWorld(baseDatabase(), withPack(installed, pack));
    if (!after.ok) return after;
    this.staged = { pack, assets };

    const before = compose(installed).world;
    const names = new Map(
      [...installed, pack].map((pack) => [pack.manifest.id, summary(pack).name]),
    );
    const conflicts = after.conflicts.filter(({ lost, won }) =>
      [lost.packId, won.packId].includes(id),
    );
    const changes = compareWorlds(before, after.world);
    const side = (field: string, { packId, value }: { packId: string; value: unknown }) => ({
      pack: names.get(packId) ?? packId,
      value: preview(field, value),
    });
    return {
      ok: true,
      value: {
        pack: summary(pack),
        replaces: installed.find(({ manifest }) => manifest.id === id)?.manifest.version,
        conflicts: conflicts.slice(0, previewLimit).map(({ collection, id, field, lost, won }) => ({
          ...subject(after.world, collection, id),
          field,
          lost: side(field, lost),
          won: side(field, won),
        })),
        changes: changes.slice(0, previewLimit).map(({ collection, id, kind, fields }) => ({
          ...subject(kind === "removed" ? before : after.world, collection, id),
          kind,
          fields: fields.map((field) => ({
            field,
            before: preview(field, entity(before, collection, id)?.[field]),
            after: preview(field, entity(after.world, collection, id)?.[field]),
          })),
        })),
        totals: { conflicts: conflicts.length, changes: changes.length },
      },
    };
  }

  /** Installs the last previewed file, in the place of an older version or after the others. */
  async installPack(): Promise<PackResult<null>> {
    if (!this.staged) throw new StorageError("notFound", "No pack was previewed");
    const { pack, assets } = this.staged;
    const result = await this.setPacks(withPack(await this.storage.packs(), pack), assets);
    if (result.ok) this.staged = undefined;
    return result;
  }

  /** Moves a pack one place. The last one wins. */
  async movePack(id: string, step: -1 | 1): Promise<PackResult<null>> {
    const packs = await this.storage.packs();
    const from = packs.findIndex(({ manifest }) => manifest.id === id);
    const [pack, other] = [packs[from], packs[from + step]];
    if (pack && other) {
      packs[from] = other;
      packs[from + step] = pack;
    }
    return this.setPacks(packs);
  }

  async removePack(id: string): Promise<PackResult<null>> {
    const packs = await this.storage.packs();
    return this.setPacks(packs.filter(({ manifest }) => manifest.id !== id));
  }

  usage(): ReturnType<MisterStorage["usage"]> {
    return this.storage.usage();
  }

  private async setPacks(packs: Pack[], assets?: Map<AssetId, Asset>): Promise<PackResult<null>> {
    const composition = await this.storage.setPacks(baseDatabase(), packs, assets);
    return composition.ok ? { ok: true, value: null } : composition;
  }

  private playing(): PlayingMatch {
    if (!this.live) throw new StorageError("notFound", "No match being watched");
    return this.live;
  }

  private open(): CareerSession {
    if (!this.session) throw new StorageError("notFound", "No open career");
    return this.session;
  }

  private view(rollback: Rollback | undefined): OpenCareer {
    const session = this.open();
    return { ...careerView(session.career), readOnly: session.readOnly, rollback };
  }
}

function newCareerId(): Career["id"] {
  return careerIdSchema.parse(crypto.randomUUID());
}

/** Installed packs were accepted together, so they fail only if the base changed since. */
function compose(packs: readonly Pack[]) {
  const composition = composeWorld(baseDatabase(), packs);
  if (!composition.ok) throw new StorageError("incompatiblePacks", composition.problems[0]?.packId);
  return composition;
}

function summary({ manifest: { id, name, version } }: Pack): PackSummary {
  return { id, name: name ?? id, version };
}

function withPack(packs: readonly Pack[], pack: Pack): Pack[] {
  const isSame = ({ manifest }: Pack) => manifest.id === pack.manifest.id;
  return packs.some(isSame)
    ? packs.map((other) => (isSame(other) ? pack : other))
    : [...packs, pack];
}

function entity(world: World, collection: string, id: string) {
  const entities = world[collection as keyof World] as Record<string, Record<string, unknown>>;
  return entities[id];
}

/** Names the entity. Teams and contracts have no name, and borrow the club's or the person's. */
function subject(world: World, collection: string, id: string): PackSubject {
  const found = entity(world, collection === "players" ? "people" : collection, id);
  const clubId = collection === "clubs" ? id : found?.clubId;
  const club = Object.values(world.clubs).find((club) => club.id === clubId);
  const person = collection === "contracts" && entity(world, "people", String(found?.personId));
  const name = (person || (collection === "teams" ? club : found))?.name ?? id;
  const isClub = collection === "clubs" || collection === "teams";
  return {
    collection,
    id,
    name: String(name),
    ...(isClub && club && { club: clubCard(world, club) }),
  };
}

function preview(field: string, value: unknown): PreviewValue {
  if (imageFields.includes(field)) return value !== undefined;
  if (textFields.includes(field) && typeof value === "string") return value;
  if (numberFields.includes(field) && typeof value === "number") return value;
  return undefined;
}
