import {
  type Competition,
  competitionSchema,
  type RegulationDraft,
  type StageCalendar,
} from "@mister/core";
import { clubs, regions } from "./clubs";
import { id } from "./world";

// The Brazilian national divisions, with invented clubs. docs/spec.md explains each rule, and
// `sources` says which ones are official and which ones only approximate what is not known yet.

const A = "BRA-SERIE-A";
const B = "BRA-SERIE-B";
const C = "BRA-SERIE-C";
const D = "BRA-SERIE-D";
const R = "BRA-REGIONAL";

type StageDraft = RegulationDraft["stages"][number];
type LeagueDraft = Extract<StageDraft, { type: "roundRobin" }>;
type KnockoutDraft = Extract<StageDraft, { type: "knockout" }>;
type BerthDraft = StageDraft["berths"][number];
type SourceDraft = NonNullable<RegulationDraft["sources"]>[number];

/** The clubs of 2027 by position in `clubs`, both included. */
const list = (first: number, last: number): BerthDraft => ({
  from: "list",
  clubIds: Array.from({ length: last - first + 1 }, (_, index) => id("CLUB", first + index)),
});
const stage = (stageId: string, first: number, last: number): BerthDraft => ({
  from: "stage",
  stageId,
  first,
  last,
  replace: false,
});
type Places = { stageId: string; first: number; last: number };
const prior = (
  competitionId: string,
  stageId: string,
  first: number,
  last: number,
  except?: Places[],
): BerthDraft => ({
  from: "priorStandings",
  competitionId,
  stageId,
  first,
  last,
  replace: false,
  ...(except && { except }),
});

const wednesday: StageCalendar["slots"] = [
  { weekday: "wednesday", time: "19:30" },
  { weekday: "wednesday", time: "19:00" },
  { weekday: "wednesday", time: "20:00" },
];
const weekend: StageCalendar["slots"] = [
  { weekday: "saturday", time: "16:00" },
  { weekday: "saturday", time: "18:30" },
  { weekday: "saturday", time: "21:00" },
  { weekday: "sunday", time: "16:00" },
  { weekday: "sunday", time: "18:30" },
];
const window = (
  from: string,
  until: string,
  changes: Partial<StageCalendar> = {},
): StageCalendar => ({
  from,
  until,
  slots: weekend,
  lastMatchday: { weekday: "sunday", time: "16:00" },
  midweek: wednesday,
  spread: true,
  spareSlots: wednesday,
  minRestHours: 66,
  attempts: 60,
  ...changes,
});
/** Both legs on the same day of the week, so that two of them always fit in two weeks. */
const legs = (from: string, until: string, weekday: "saturday" | "sunday" = "saturday") =>
  window(from, until, {
    slots: ["16:00", "18:30", "21:00"].map((time) => ({ weekday, time })),
    lastMatchday: { weekday, time: "16:00" },
  });

const league = (
  stage: Pick<LeagueDraft, "id" | "clubs" | "berths" | "calendar" | "groups"> & {
    legs?: number;
  },
): LeagueDraft => ({
  type: "roundRobin",
  legs: 2,
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: [
    "wins",
    "goalDifference",
    "goalsScored",
    "headToHeadOfTwo",
    "fewerReds",
    "fewerYellows",
    "drawLots",
  ],
  ...stage,
});
const knockout = (
  stage: Pick<KnockoutDraft, "id" | "berths" | "calendar" | "ties"> & Partial<KnockoutDraft>,
): KnockoutDraft => ({
  type: "knockout",
  clubs: stage.ties.length * 2,
  seeds: "berths",
  host: "campaign",
  level: "shootout",
  ...stage,
});
const neighbors = (count: number, names?: string[]) => ({
  by: "region" as const,
  count,
  ...(names && { names }),
  regionIds: Object.keys(regions).map((code) => `BRA-REGION-${code}`),
});

type Rules = Pick<RegulationDraft, "stages" | "outputs" | "sources">;

const checkedOn = "2027-01-02";
const source = (
  topic: string,
  status: SourceDraft["status"],
  url?: keyof typeof pages,
): SourceDraft => ({ topic, status, ...(url && { url: pages[url], checkedOn }) });
const pages = {
  a: "https://pt.wikipedia.org/wiki/Campeonato_Brasileiro_de_Futebol_de_2027_-_S%C3%A9rie_A",
  b: "https://www.365scores.com/pt-br/news/magazine/serie-b-2027-veja-participantes-datas-formato/",
  c: "https://www.cbf.com.br/futebol-brasileiro/noticias/campeonato-brasileiro/campeonato-brasileiro-serie-c/titulo-do-maringa-encerra-ultima-serie-c-com-20-clubes",
  c2028:
    "https://www.diariodoaco.com.br/noticia/139217-serie-c-passa-a-ter-novo-formato-em-2027-e-2028",
  d: "https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Brasileiro_Serie_D_2026_2def4ff8f2.pdf",
  d2027: "https://pt.wikipedia.org/wiki/Campeonato_Brasileiro_de_Futebol_de_2027_-_S%C3%A9rie_D",
};

const serieA = (berths: BerthDraft[], breaks: StageCalendar["breaks"]): Rules => ({
  stages: [
    league({
      id: "league",
      clubs: 20,
      berths,
      calendar: window("01-27", "12-01", breaks && { breaks }),
    }),
  ],
  outputs: [
    { stageId: "league", first: 1, last: 1, award: "champion" },
    { stageId: "league", first: 17, last: 20, award: "relegation", to: B },
  ],
});

const serieB = (berths: BerthDraft[], until = "11-28"): Rules => ({
  stages: [
    league({ id: "league", clubs: 20, berths, calendar: window("03-20", "11-13") }),
    knockout({
      id: "playoffs",
      berths: [stage("league", 3, 6)],
      calendar: legs("11-14", until),
      ties: [
        [1, 4],
        [2, 3],
      ],
      host: "first",
      level: "host",
      clearsCautions: true,
    }),
  ],
  outputs: [
    { stageId: "league", first: 1, last: 1, award: "champion" },
    { stageId: "league", first: 1, last: 2, award: "promotion", to: A },
    { stageId: "playoffs", first: 1, last: 2, award: "promotion", to: A },
    { stageId: "league", first: 17, last: 20, award: "relegation", to: C },
  ],
});

const serieC = (
  first: LeagueDraft,
  seeds: number[][],
  [from, until]: [string, string],
  relegated: [number, number],
): Rules => ({
  stages: [
    first,
    league({
      id: "second",
      clubs: 8,
      berths: [stage("league", 1, first.groups ? 4 : 8)],
      groups: { by: "seed", seeds },
      calendar: window(from, until),
    }),
    knockout({
      id: "final",
      berths: [stage("second", 1, 1)],
      calendar: legs("10-18", "10-31", "sunday"),
      ties: [[1, 2]],
    }),
  ],
  outputs: [
    { stageId: "final", first: 1, last: 1, award: "champion" },
    { stageId: "second", first: 1, last: 2, award: "promotion", to: B },
    {
      stageId: "league",
      first: relegated[0],
      last: relegated[1],
      award: "relegation",
      to: D,
    },
  ],
});

/** Groups of six send four each, in this order: the 1st to 4th of a group, then of the next one. */
const crossed = Array.from({ length: 8 }, (_, pair) =>
  (
    [
      [1, 8],
      [6, 3],
      [5, 4],
      [2, 7],
    ] as [number, number][]
  ).map(([a, b]): [number, number] => [pair * 8 + a, pair * 8 + b]),
).flat();
/** Winners of ties 1 and 6, 2 and 5, 3 and 8, and 4 and 7, and so on for every eight. */
const bracket = (ties: number) =>
  Array.from({ length: ties / 8 }, (_, block) =>
    (
      [
        [1, 6],
        [2, 5],
        [3, 8],
        [4, 7],
      ] as [number, number][]
    ).map(([a, b]): [number, number] => [block * 8 + a, block * 8 + b]),
  ).flat();

const serieD = (berths: BerthDraft[], from = "04-01"): Rules => ({
  stages: [
    league({
      id: "groups",
      clubs: 96,
      berths,
      groups: neighbors(16),
      calendar: window(from, "05-30"),
    }),
    knockout({
      id: "second",
      berths: [stage("groups", 1, 4)],
      calendar: legs("05-31", "06-13"),
      ties: crossed,
      host: "first",
      clearsCautions: true,
    }),
    knockout({
      id: "third",
      berths: [stage("second", 1, 32)],
      calendar: legs("07-11", "07-25"),
      ties: bracket(32),
    }),
    knockout({
      id: "round-of-16",
      berths: [stage("third", 1, 16)],
      calendar: legs("07-26", "08-08"),
      ties: bracket(16),
    }),
    knockout({
      id: "quarterfinals",
      berths: [stage("round-of-16", 1, 8)],
      calendar: legs("08-09", "08-22"),
      seeds: "campaign",
      ties: [
        [1, 8],
        [4, 5],
        [2, 7],
        [3, 6],
      ],
      clearsCautions: true,
    }),
    knockout({
      id: "semifinals",
      berths: [stage("quarterfinals", 1, 4)],
      calendar: legs("08-23", "08-31"),
      ties: [
        [1, 2],
        [3, 4],
      ],
    }),
    knockout({
      id: "playoffs",
      berths: [stage("quarterfinals", 5, 8)],
      calendar: legs("08-23", "08-31"),
      seeds: "campaign",
      ties: [
        [1, 4],
        [2, 3],
      ],
      level: "host",
    }),
    knockout({
      id: "final",
      berths: [stage("semifinals", 1, 2)],
      calendar: legs("09-01", "09-12", "sunday"),
      ties: [[1, 2]],
    }),
  ],
  outputs: [
    { stageId: "final", first: 1, last: 1, award: "champion" },
    { stageId: "quarterfinals", first: 1, last: 4, award: "promotion", to: C },
    { stageId: "playoffs", first: 1, last: 2, award: "promotion", to: C },
    { stageId: "groups", first: 6, last: 6, award: "relegation", to: R },
  ],
});

/** Invented, to feed the last division until the state championships exist. */
const regional = (
  clubs: number,
  berths: BerthDraft[],
  promoted: number,
  names?: string[],
): Rules => ({
  stages: [
    league({
      id: "groups",
      clubs,
      berths,
      groups: neighbors(4, names),
      calendar: window("04-01", "08-15"),
    }),
  ],
  outputs: [{ stageId: "groups", first: 1, last: promoted, award: "promotion", to: D }],
});

const competition = (
  competitionId: string,
  name: string,
  shortName: string,
  versions: [fromSeason: number, rules: Rules][],
): Competition =>
  competitionSchema.parse({
    id: competitionId,
    name,
    shortName,
    regulations: versions.map(([fromSeason, rules], index) => ({
      competitionId,
      version: index + 1,
      fromSeason,
      seasonStart: "01-01",
      timeZone: "America/Sao_Paulo",
      cautionLimit: 3,
      forfeitGoals: 3,
      ...rules,
    })),
  });

const promotedFromB = [prior(B, "league", 1, 2), prior(B, "playoffs", 1, 2)];
const promotedFromD = [prior(D, "quarterfinals", 1, 4), prior(D, "playoffs", 1, 2)];
const stayInC = (last: number) =>
  prior(C, "league", 1, last, [{ stageId: "second", first: 1, last: 2 }]);
const stayInD = prior(D, "groups", 1, 5, [
  { stageId: "quarterfinals", first: 1, last: 4 },
  { stageId: "playoffs", first: 1, last: 2 },
]);

const repeated = source("repeated", "approximation");
const sourcesOfB = [
  source("format", "announced", "b"),
  source("playoffLevel", "approximation", "b"),
];
const sourcesOfC = [source("finalLevel", "approximation"), source("cautions", "approximation")];
const sourcesOfD = [
  source("format2026", "official", "d"),
  source("dates", "announced", "d2027"),
  source("regionalRelegation", "approximation"),
];
/** Nine clubs each in 2027. Later the clubs move, and the groups only have letters. */
const zones = ["north", "northeast", "southeast", "south"];
const invented = [source("invented", "approximation")];

const secondVersionOfC = (berths: BerthDraft[]): Rules => ({
  ...serieC(
    league({
      id: "league",
      clubs: 28,
      berths,
      groups: neighbors(2),
      calendar: window("04-01", "09-10"),
    }),
    // First and fourth of a group with the second and third of the other.
    [
      [1, 4, 6, 7],
      [2, 3, 5, 8],
    ],
    ["09-11", "10-17"],
    [12, 14],
  ),
  sources: [
    source("format2028", "announced", "c2028"),
    source("second2028", "approximation"),
    ...sourcesOfC,
  ],
});

/** The divisions from the first to the last. Every club of the database is in one of them. */
export const pyramid: readonly Competition[] = [
  competition(A, "Liga Nacional Série A", "Série A", [
    [
      2027,
      {
        ...serieA([list(1, 20)], [{ from: "06-24", until: "07-25" }]),
        sources: [source("format", "announced", "a")],
      },
    ],
    [
      2028,
      {
        ...serieA([prior(A, "league", 1, 16), ...promotedFromB], undefined),
        sources: [source("format", "announced", "a"), repeated],
      },
    ],
  ]),
  competition(B, "Liga Nacional Série B", "Série B", [
    [2027, { ...serieB([list(21, 40)], "11-27"), sources: sourcesOfB }],
    [
      2028,
      {
        ...serieB([
          prior(B, "league", 3, 16, [{ stageId: "playoffs", first: 1, last: 2 }]),
          prior(A, "league", 17, 20),
          prior(C, "second", 1, 2),
        ]),
        sources: [...sourcesOfB, repeated],
      },
    ],
  ]),
  competition(C, "Liga Nacional Série C", "Série C", [
    [
      2027,
      {
        ...serieC(
          league({
            id: "league",
            clubs: 24,
            berths: [list(41, 64)],
            legs: 1,
            calendar: window("04-03", "09-05"),
          }),
          [
            [1, 4, 5, 8],
            [2, 3, 6, 7],
          ],
          ["09-06", "10-17"],
          [23, 24],
        ),
        sources: [source("format", "announced", "c"), ...sourcesOfC],
      },
    ],
    [2028, secondVersionOfC([stayInC(22), prior(B, "league", 17, 20), ...promotedFromD])],
    [2029, secondVersionOfC([stayInC(11), prior(B, "league", 17, 20), ...promotedFromD])],
  ]),
  competition(D, "Liga Nacional Série D", "Série D", [
    [2027, { ...serieD([list(65, 160)], "04-03"), sources: sourcesOfD }],
    [
      2028,
      {
        ...serieD([stayInD, prior(C, "league", 23, 24), prior(R, "groups", 1, 5)]),
        sources: [...sourcesOfD, repeated],
      },
    ],
    [
      2029,
      {
        ...serieD([stayInD, prior(C, "league", 12, 14), prior(R, "groups", 1, 4)]),
        sources: [...sourcesOfD, repeated],
      },
    ],
  ]),
  competition(R, "Liga Regional", "Regional", [
    [2027, { ...regional(36, [list(161, clubs.length)], 5, zones), sources: invented }],
    [
      2028,
      {
        ...regional(32, [prior(R, "groups", 6, 9), prior(D, "groups", 6, 6)], 4),
        sources: invented,
      },
    ],
    [
      2029,
      {
        ...regional(32, [prior(R, "groups", 5, 8), prior(D, "groups", 6, 6)], 4),
        sources: invented,
      },
    ],
  ]),
];
