import type { MatchView } from "@mister/simulation";

export const matchDayPath = "/jogo";
export const historyPath = "/historico";
type Key = Pick<MatchView, "competitionId" | "season" | "matchday">;
export const reportPath = ({ competitionId, season, matchday }: Key) =>
  `/partidas/${competitionId}/${season}/${matchday}`;
export const seasonPath = ({ competitionId, season }: Omit<Key, "matchday">) =>
  `${historyPath}/${competitionId}/${season}`;

export const competitionsPath = "/competicoes";
export const competitionPath = (id: string) => `${competitionsPath}/${id}`;
export const rulesPath = (id: string, season: number) =>
  `${competitionPath(id)}/regulamento?temporada=${season}`;
/** The matchday of a match, or the other ties of its stage. */
export const matchdayPath = ({ competitionId, season, matchday, stage }: MatchView) =>
  `${competitionPath(competitionId)}?temporada=${season}&fase=${stage.id}&rodada=${matchday}`;
