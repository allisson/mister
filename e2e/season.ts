import { careerIdSchema } from "../packages/core/src";
import { demoCompetition, demoDatabase, generateWorld } from "../packages/generator/src";
import { advancedDay, gameHandlers, processCommand, startCareer } from "../packages/simulation/src";
import { testCommand } from "../packages/simulation/src/scenario";

/** A career played until after the end of the league, as JSON. */
export function playSeason(): string {
  let career = startCareer(
    { manager: "Ana", birthDate: "1985-01-01", clubId: "BRA-CLUB-0001", seed: "season" },
    {
      id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
      database: { id: demoDatabase.id, version: demoDatabase.version },
      packs: [],
      competitions: [demoCompetition],
      world: generateWorld(demoDatabase.seed),
    },
  );
  for (let number = 1; ; number++) {
    const command = testCommand(career, number, "AdvanceDay", { holidayUntil: "2027-12-15" });
    const result = processCommand(career, gameHandlers, command);
    career = result.career;
    if (advancedDay(result.response)?.stopped) return JSON.stringify(career);
  }
}
