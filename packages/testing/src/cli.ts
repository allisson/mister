import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { advanceMatch, createMatch, type Decision, type MatchEvent } from "@mister/match-engine";
import {
  compare,
  findMatch,
  playQuickRows,
  playRow,
  type Report,
  type Row,
  summarize,
} from "./lab";
import { inputOf, scenarios } from "./scenarios";
import { comparedScenarios, leagueTargets } from "./targets";

const baselineFile = "packages/testing/src/baseline.json";

if (isMainThread) await main();
else for (const name of workerData as string[]) parentPort?.postMessage(playRow(findMatch(name)));

/** Plays the matches in several threads. The order they end in does not matter. */
function playAll(names: readonly string[], workers: number): Promise<Row[]> {
  const rows: Row[] = [];
  const threads = Array.from({ length: workers }, (_, part) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: names.filter((_, index) => index % workers === part),
    });
    return new Promise<void>((resolve, reject) => {
      worker.on("message", (row: Row) => {
        rows.push(row);
        if (rows.length % 100 === 0) console.error(`${rows.length}/${names.length}`);
      });
      worker.on("error", reject);
      worker.on("exit", () => resolve());
    });
  });
  return Promise.all(threads).then(() => rows);
}

/** Everything that happened in one match, and why each player did what he did with the ball. */
function explain(name: string) {
  const match = createMatch(inputOf(findMatch(name)));
  const lines: (MatchEvent | Decision)[] = [];
  match.onDecision = (decision) => lines.push(decision);
  while (match.state.phase !== "finished") lines.push(...advanceMatch(match, 1));
  for (const line of lines) console.log(JSON.stringify(line));
}

async function main() {
  const { values } = parseArgs({
    options: {
      /** Only one scenario. */
      scenario: { type: "string" },
      /** Shows one match, like `league:12`, one event or decision per line. */
      match: { type: "string" },
      /** Leaves the full engine out. */
      quick: { type: "boolean", default: false },
      workers: { type: "string", default: "4" },
      /** Writes the whole report, with the number of every match, to a file. */
      output: { type: "string" },
      /** Accepts these results as the new baseline. */
      update: { type: "boolean", default: false },
    },
  });
  if (values.match) {
    explain(values.match);
    return;
  }
  const chosen = values.scenario ? [values.scenario] : Object.keys(scenarios);
  const names = chosen.flatMap((scenario) => {
    const matches = scenarios[scenario];
    if (!matches) throw new Error(`Unknown scenario ${scenario}`);
    return matches.map(({ index }) => `${scenario}:${index}`);
  });
  const rows = values.quick ? [] : await playAll(names, Number(values.workers));
  for (const scenario of comparedScenarios.filter((name) => chosen.includes(name))) {
    rows.push(...(scenarios[scenario] ?? []).flatMap(playQuickRows));
  }
  const report = summarize(rows);
  for (const [scenario, { matches, metrics }] of Object.entries(report)) {
    console.log(`\n${scenario} (${matches} matches)`);
    for (const [name, [mean, deviation]] of Object.entries(metrics)) {
      const target =
        scenario === "league" && Object.entries(leagueTargets).find((t) => t[0] === name);
      const error = (deviation / Math.sqrt(matches)).toFixed(3);
      const range = target ? `  ${target[1].min} to ${target[1].max}` : "";
      console.log(`  ${name.padEnd(16)} ${mean.toFixed(3).padStart(9)} ±${error}${range}`);
    }
  }
  if (values.output) writeFileSync(values.output, JSON.stringify({ report, rows }));
  const baseline: Report = existsSync(baselineFile)
    ? JSON.parse(readFileSync(baselineFile, "utf8"))
    : {};
  const { outOfRange, apart, drifted, changed } = compare(
    report,
    values.update ? report : baseline,
  );
  for (const line of outOfRange) console.log(`OUT OF RANGE ${line}`);
  for (const line of apart) console.log(`APART ${line}`);
  for (const line of drifted) console.log(`DRIFTED ${line}`);
  if (changed.length > 0) {
    console.log(`CHANGED ${changed.length} matches: ${changed.slice(0, 20).join(" ")}`);
  }
  if (values.update) writeFileSync(baselineFile, `${JSON.stringify({ ...baseline, ...report })}\n`);
  if (outOfRange.length + apart.length + drifted.length + changed.length > 0) process.exitCode = 1;
}
