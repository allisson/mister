import { benchLimit } from "@mister/core";
import type { LineupProblem } from "@mister/simulation";
import { useMarketText, useSeasonText, useTacticsText } from "@mister/ui";
import type { PersonId } from "./moves";

export const problemKey = (problem: LineupProblem) =>
  problem.reason + ("id" in problem ? problem.id : "");

/** Why a lineup cannot play, in words. */
export function useProblemText(nameOf: (id: PersonId) => string) {
  const tt = useTacticsText();
  const ts = useSeasonText();
  const tm = useMarketText();
  return (problem: LineupProblem): string => {
    switch (problem.reason) {
      case "notInSquad":
        return tt("problem.notInSquad", { name: nameOf(problem.id) });
      case "suspended":
        return ts("problem.suspended", { name: nameOf(problem.id) });
      case "unregistered":
        return tm("unregisteredProblem", { name: nameOf(problem.id) });
      case "noKeeper":
        return tt("problem.noKeeper");
      case "missing":
      case "benchFull":
        return tt(`problem.${problem.reason}`, { limit: benchLimit, count: problem.count });
    }
  };
}
