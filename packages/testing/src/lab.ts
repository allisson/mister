import { createHash } from "node:crypto";
import type { Metrics } from "./metrics";
import { playFull, playQuick } from "./metrics";
import { inputOf, type LabMatch, scenarios } from "./scenarios";
import { comparedScenarios, engineTolerances, leagueTargets } from "./targets";

export interface Row {
  scenario: string;
  index: number;
  /** Changes when anything in the events of the match changes. */
  print: string;
  metrics: Metrics;
}

/** `name:index`, as the reports show it. */
export function findMatch(name: string): LabMatch {
  const [scenario = "", index = ""] = name.split(":");
  const match = scenarios[scenario]?.[Number(index)];
  if (!match || index === "") throw new Error(`Unknown match ${name}`);
  return match;
}

const printOf = (events: unknown) =>
  createHash("sha256").update(JSON.stringify(events)).digest("hex").slice(0, 8);

export function playRow(match: LabMatch): Row {
  const { events, metrics } = playFull(inputOf(match), match.subject);
  return { scenario: match.scenario, index: match.index, print: printOf(events), metrics };
}

const repeats = 20;

/** The same match in the quick engines, several times, because they take almost no time. */
export function playQuickRows(match: LabMatch): Row[] {
  const input = inputOf(match);
  const runs = Array.from({ length: repeats }, (_, run) =>
    playQuick({ ...input, seed: `${input.seed}:${run}` }, match.subject),
  );
  return (["reduced", "statistical"] as const).map((engine) => ({
    scenario: `${match.scenario}/${engine}`,
    index: match.index,
    print: printOf(runs.map(({ events }) => events[engine === "reduced" ? 0 : 1])),
    metrics: Object.fromEntries(
      Object.keys(runs[0]?.[engine] ?? {}).map((name) => [
        name,
        runs.reduce((sum, run) => sum + (run[engine][name] ?? 0), 0) / repeats,
      ]),
    ),
  }));
}

export interface Summary {
  matches: number;
  /** Mean and standard deviation of each metric. */
  metrics: Record<string, [mean: number, deviation: number]>;
  prints: string[];
}
export type Report = Record<string, Summary>;

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/** Brings the matches of each scenario together, in their order. */
export function summarize(rows: readonly Row[]): Report {
  const report: Report = {};
  for (const scenario of new Set(rows.map((row) => row.scenario).sort())) {
    const found = rows.filter((row) => row.scenario === scenario).sort((a, b) => a.index - b.index);
    const [first] = found;
    if (!first) continue;
    report[scenario] = {
      matches: found.length,
      metrics: Object.fromEntries(
        Object.keys(first.metrics).map((name) => {
          const values = found.map((row) => row.metrics[name] ?? 0);
          const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
          const spread = values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
          const deviation = Math.sqrt(spread / Math.max(1, values.length - 1));
          return [name, [round(mean), round(deviation)]];
        }),
      ),
      prints: found.map((row) => row.print),
    };
  }
  return report;
}

export interface Problems {
  /** Averages of the league outside what real leagues show. */
  outOfRange: string[];
  /** Averages of a quick engine too far from those of the full one. */
  apart: string[];
  /** Averages further from the baseline than chance explains. */
  drifted: string[];
  /** Matches with other events than in the baseline, as `scenario:index`. */
  changed: string[];
}

/** Standard errors. One metric in 15,000 gets here by chance. */
const tolerance = 4;

export function compare(report: Report, baseline: Report): Problems {
  const problems: Problems = { outOfRange: [], apart: [], drifted: [], changed: [] };
  for (const [name, { min, max }] of Object.entries(leagueTargets)) {
    const mean = report.league?.metrics[name]?.[0];
    if (mean !== undefined && (mean < min || mean > max)) {
      problems.outOfRange.push(`league ${name}: ${mean}, expected ${min} to ${max}`);
    }
  }
  for (const scenario of comparedScenarios) {
    for (const engine of ["reduced", "statistical"]) {
      for (const [name, most] of Object.entries(engineTolerances)) {
        const full = report[scenario]?.metrics[name]?.[0];
        const quick = report[`${scenario}/${engine}`]?.metrics[name]?.[0];
        if (full !== undefined && quick !== undefined && Math.abs(full - quick) > most) {
          problems.apart.push(`${scenario} ${name}: ${quick} in the ${engine} engine, ${full}`);
        }
      }
    }
  }
  for (const [scenario, { metrics, matches, prints }] of Object.entries(report)) {
    const before = baseline[scenario];
    if (!before) continue;
    for (const [name, [mean, deviation]] of Object.entries(metrics)) {
      const [old, oldDeviation] = before.metrics[name] ?? [mean, deviation];
      const error = Math.sqrt(
        (deviation * deviation) / matches + (oldDeviation * oldDeviation) / before.matches,
      );
      // Rounding alone makes a difference when a metric never varies.
      if (Math.abs(mean - old) > tolerance * error + 0.0002) {
        problems.drifted.push(`${scenario} ${name}: ${old} before, ${mean} now`);
      }
    }
    prints.forEach((print, index) => {
      if (print !== before.prints[index]) problems.changed.push(`${scenario}:${index}`);
    });
  }
  return problems;
}
