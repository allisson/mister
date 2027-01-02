import type { World } from "@mister/core";

/** Keeps the answer for as long as the collection it was computed from, which never changes. */
export function remembered<K extends object, V>(compute: (key: K) => V): (key: K) => V {
  const answers = new WeakMap<K, V>();
  return (key) => {
    let answer = answers.get(key);
    if (answer === undefined) {
      answer = compute(key);
      answers.set(key, answer);
    }
    return answer;
  };
}

const byClub = remembered(
  (teams: World["teams"]) =>
    new Map<string, World["teams"][keyof World["teams"]]>(
      Object.values(teams).flatMap((team) =>
        team.category === "senior" ? [[team.clubId, team]] : [],
      ),
    ),
);
/** Clubs that can be managed are the ones with a senior team. */
export const seniorTeam = ({ teams }: Pick<World, "teams">, clubId: string) =>
  byClub(teams).get(clubId);
