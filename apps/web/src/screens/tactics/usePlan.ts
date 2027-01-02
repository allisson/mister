import type { Plan } from "@mister/core";
import { useCallback, useMemo, useState } from "react";
import { GameError } from "../../game/connection";
import { useAnswer, useGame } from "../../game/GameProvider";
import type { Players } from "./moves";

/** The plan of the career, changed on the screen at once and stored right after. */
export function usePlan() {
  const { attempt, send, stored } = useGame();
  const answer = useAnswer((game) => stored().then(() => game.plan()));
  const [changed, setChanged] = useState<Plan>();
  const change = useCallback(
    (plan: Plan) => {
      setChanged(plan);
      attempt(async () => {
        const response = await send("SetPlan", plan);
        if (response.status === "rejected") {
          throw new GameError("unexpected", JSON.stringify(response.error));
        }
      });
    },
    [attempt, send],
  );
  const players: Players = useMemo(
    () => new Map(answer?.squad.map((player) => [player.id, player])),
    [answer],
  );
  return { plan: changed ?? answer?.plan, players, change };
}
