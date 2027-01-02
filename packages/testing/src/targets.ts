/**
 * What an average match between clubs of one league should look like, chosen before tuning the
 * engine. Results follow the Brazilian Série A of 2022 to 2026 (1,900 matches, 2.50 goals), and
 * `europe` the five largest European leagues from 2023 to 2026 (5,256 matches). The source of both
 * is football-data.co.uk, read on 2027-01-01. `estimate` has no source and only avoids absurdity.
 */
export const leagueTargets = {
  goals: { min: 2.3, max: 2.8, source: "brazil" },
  wins: { min: 0.44, max: 0.51, source: "brazil" },
  draws: { min: 0.23, max: 0.29, source: "brazil" },
  losses: { min: 0.23, max: 0.3, source: "brazil" },
  shots: { min: 22, max: 28, source: "europe" },
  onTarget: { min: 7.5, max: 10, source: "europe" },
  corners: { min: 8, max: 11, source: "europe" },
  fouls: { min: 21, max: 27, source: "europe" },
  yellows: { min: 3.5, max: 5, source: "europe" },
  reds: { min: 0.1, max: 0.3, source: "europe" },
  offsides: { min: 2, max: 6, source: "estimate" },
  throwIns: { min: 28, max: 50, source: "estimate" },
  passes: { min: 750, max: 1250, source: "estimate" },
  passesCompleted: { min: 0.7, max: 0.88, source: "estimate" },
  penalties: { min: 0.15, max: 0.45, source: "estimate" },
  liveMinutes: { min: 50, max: 65, source: "estimate" },
} as const;

/**
 * How far the averages of the reduced and statistical engines can be from those of the full one, in
 * the scenarios where only the strength of the teams changes. Chosen before tuning them.
 */
export const engineTolerances = {
  goalsFor: 0.3,
  goalsAgainst: 0.3,
  wins: 0.08,
  draws: 0.08,
  losses: 0.08,
  shots: 3,
  onTarget: 1.5,
  yellows: 0.6,
  reds: 0.15,
  injuries: 0.3,
  substitutions: 1,
} as const;
export const comparedScenarios = ["league", "neutral", "uneven"] as const;
