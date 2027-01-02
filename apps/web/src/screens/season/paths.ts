import type { MatchView } from "@mister/simulation";

export const matchDayPath = "/jogo";
export const historyPath = "/historico";
type Key = Pick<MatchView, "competitionId" | "season" | "matchday">;
export const reportPath = ({ competitionId, season, matchday }: Key) =>
  `/partidas/${competitionId}/${season}/${matchday}`;
export const seasonPath = ({ competitionId, season }: Omit<Key, "matchday">) =>
  `${historyPath}/${competitionId}/${season}`;
