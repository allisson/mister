import {
  type EntityId,
  entityIdSchemas,
  type Regulation,
  type RoundRobinStage,
  regulationSchema,
} from "@mister/core";

/** CLUB-01, CLUB-02 and so on. */
export function testClubs(count: number): EntityId<"club">[] {
  return Array.from({ length: count }, (_, index) =>
    entityIdSchemas.club.parse(`CLUB-${String(index + 1).padStart(2, "0")}`),
  );
}

/** The demo league of docs/spec.md, with as many clubs as the test needs. */
export function testStage(count = 20, changes: Partial<RoundRobinStage> = {}): RoundRobinStage {
  return {
    id: "liga",
    type: "roundRobin",
    clubs: count,
    berths: [{ from: "list", clubIds: testClubs(count) }],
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
    ...changes,
  };
}

export function testRegulation(changes: Partial<Regulation> = {}): Regulation {
  return regulationSchema.parse({
    competitionId: "DEMO-LIGA",
    version: 1,
    fromSeason: 2027,
    seasonStart: "01-01",
    timeZone: "America/Sao_Paulo",
    stages: [testStage()],
    cautionLimit: 3,
    forfeitGoals: 3,
    outputs: [{ stageId: "liga", first: 1, last: 1, award: "champion" }],
    ...changes,
  });
}
