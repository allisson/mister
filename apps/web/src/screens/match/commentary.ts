import type { MatchEvent, Period, PersonId, Side } from "@mister/match-engine";
import type { Goal } from "@mister/match-viewer";
import type { MatchTeams, TeamPlayer } from "@mister/simulation";
import type { useTranslation } from "@mister/ui";
import { shortName } from "../../format";

type Translate = ReturnType<typeof useTranslation>["t"];

const starts: Record<Period, number> = {
  firstHalf: 0,
  secondHalf: 45,
  extraFirstHalf: 90,
  extraSecondHalf: 105,
  shootout: 120,
};
/** The clock means nothing in a shootout. */
const shootoutLabel = "Pên.";
const lengthOf = (period: Period) => (period.startsWith("extra") ? 15 : 45);

/** 37:05, or 45+2 in added time. */
export function clockText(period: Period, time: number): string {
  if (period === "shootout") return shootoutLabel;
  const minutes = Math.floor(time / 60_000);
  const length = lengthOf(period);
  const start = starts[period];
  if (minutes >= length) return `${start + length}+${minutes - length + 1}`;
  return `${start + minutes}:${String(Math.floor(time / 1000) % 60).padStart(2, "0")}`;
}

/** 38' for something that happened at 37:05. */
export const minuteText = ({ period, time }: Pick<MatchEvent, "period" | "time">) =>
  minuteLabel({ period, minute: Math.floor(time / 60_000) + 1 });

/** The same for what a career keeps, which already comes in minutes. */
export function minuteLabel({ period, minute }: { period: Period; minute: number }): string {
  if (period === "shootout") return shootoutLabel;
  const length = lengthOf(period);
  const start = starts[period];
  return minute > length ? `${start + length}+${minute - length}'` : `${start + minute}'`;
}

export function playersOf({ home, away }: MatchTeams): Map<PersonId, TeamPlayer> {
  const everyone = [home, away].flatMap(({ lineup, bench }) => [...lineup, ...bench]);
  return new Map(everyone.map((player) => [player.id, player]));
}

/** An event in words, or null when it is not worth telling. */
export function commentary(
  t: Translate,
  event: MatchEvent,
  teams: MatchTeams,
  players: Map<PersonId, TeamPlayer>,
): string | null {
  const nameOf = (id: PersonId) => players.get(id)?.name ?? "";
  const clubOf = (side: Side) => shortName(teams[side].club.name);
  const name = "playerId" in event ? nameOf(event.playerId) : "";
  if (event.period === "shootout") {
    if (event.type === "periodStarted") return t("commentary.startShootout");
    if (event.type !== "shootoutKick")
      return event.type === "finished" ? t("commentary.finished") : null;
    const values = { name, club: clubOf(event.side) };
    return t(event.scored ? "commentary.kickScored" : "commentary.kickMissed", values);
  }
  switch (event.type) {
    case "periodStarted":
      return t(event.period === "firstHalf" ? "commentary.start" : "commentary.startPeriod");
    case "addedTime":
      return t("commentary.addedTime", { count: event.minutes });
    case "periodEnded":
      return t(event.period === "firstHalf" ? "commentary.endFirstHalf" : "commentary.endPeriod");
    case "finished":
      return t(event.reason === "played" ? "commentary.finished" : "commentary.abandoned");
    case "goal":
      if (event.ownGoal) return t("commentary.ownGoal", { name });
      return event.assistId
        ? t("commentary.goalAssist", { name, assist: nameOf(event.assistId) })
        : t("commentary.goal", { name });
    case "shot":
      if (event.style === "header") return t("commentary.shotHeader", { name });
      if (event.style === "freeKick") return t("commentary.shotFreeKick", { name });
      if (event.style === "penalty") return t("commentary.shotPenalty", { name });
      return t(`commentary.shot${((event.sequence % 3) + 1) as 1 | 2 | 3}`, { name });
    case "save":
      if (event.held) return t("commentary.saveHeld", { name });
      return t(event.sequence % 2 ? "commentary.save1" : "commentary.save2", { name });
    case "block":
      return t("commentary.block", { name });
    case "woodwork":
      return t("commentary.woodwork");
    case "card":
      return t(`commentary.${event.card}`, { name });
    case "foul":
      return t("commentary.foul", { name, opponent: nameOf(event.opponentId) });
    case "offside":
      return t("commentary.offside", { name });
    case "injury":
      return t("commentary.injury", { name });
    case "substitution":
      return t("commentary.substitution", {
        club: clubOf(event.side),
        off: nameOf(event.offId),
        on: nameOf(event.onId),
      });
    case "restart":
      return event.kind === "corner" || event.kind === "penalty"
        ? t(`commentary.${event.kind}`, { club: clubOf(event.side) })
        : null;
    default:
      return null;
  }
}

export function goalsOf(events: readonly MatchEvent[], side: Side) {
  return events.filter((event): event is Goal => event.type === "goal" && event.side === side);
}

/** The score of a shootout until now. */
export const kicksOf = (events: readonly MatchEvent[]): Record<Side, number> => {
  const count = (side: Side) =>
    events.filter((event) => event.type === "shootoutKick" && event.side === side && event.scored)
      .length;
  return { home: count("home"), away: count("away") };
};
