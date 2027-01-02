import { type Competition, competitionSchema } from "@mister/core";
import { clubs } from "./clubs";
import { id } from "./world";

/** The league of the demo database, with fictional dates. docs/spec.md explains each rule. */
export const demoCompetition: Competition = competitionSchema.parse({
  id: "DEMO-LIGA",
  name: "Liga Nacional",
  regulations: [
    {
      competitionId: "DEMO-LIGA",
      version: 1,
      fromSeason: 2027,
      seasonStart: "01-01",
      timeZone: "America/Sao_Paulo",
      stages: [
        {
          id: "liga",
          type: "roundRobin",
          clubs: clubs.length,
          berths: [{ from: "list", clubIds: clubs.map((_, index) => id("CLUB", index + 1)) }],
          legs: 2,
          points: { win: 3, draw: 1, loss: 0 },
          tieBreakers: ["wins", "goalDifference", "goalsScored", "headToHead", "drawLots"],
          calendar: {
            from: "03-08",
            until: "12-19",
            slots: [
              { weekday: "saturday", time: "16:00" },
              { weekday: "saturday", time: "18:30" },
              { weekday: "saturday", time: "21:00" },
              { weekday: "sunday", time: "16:00" },
              { weekday: "sunday", time: "18:30" },
            ],
            lastMatchday: { weekday: "sunday", time: "16:00" },
            spareSlots: [{ weekday: "wednesday", time: "19:30" }],
            minRestHours: 66,
            attempts: 60,
          },
        },
      ],
      cautionLimit: 3,
      forfeitGoals: 3,
      outputs: [{ stageId: "liga", first: 1, last: 1, award: "champion" }],
    },
  ],
});
