import { type Competition, competitionSchema } from "@mister/core";
import { id } from "./world";

/**
 * The only league of the careers from before the national divisions, which go on with it. It has
 * fictional dates and the first 20 clubs.
 */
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
          clubs: 20,
          berths: [
            {
              from: "list",
              clubIds: Array.from({ length: 20 }, (_, index) => id("CLUB", index + 1)),
            },
          ],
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
