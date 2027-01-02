# Mister | Implementation roadmap

Plan dated 2027-01-01 • [Specification](spec.md) • Next task **F14.3**

Decisions D01–D12, A3, B2 progressing to B3 and C4 are approved. Open checkboxes below represent pending implementation work.

## How to resume

1. Read the referenced specification section and locate the first open task whose prerequisites are met. Fxx.y identifies the phase and checkbox position.
2. Deliver a small change with regression tests. Check touch, keyboard, portrait and landscape for UI changes. Test reopening and migration for persistence changes.
3. Check each item only after verifying its outcome. When closing a phase, log the version, commands run, evidence, remaining issues and next task. Update the pointer above.
4. Record the scenario and seed for failing tests. Update both documents when contracts or scope change.

| Milestone | Required phases | Demonstration |
|---|---|---|
| Prototype | 00–07 | Open offline, advance the fictional league and resume a save |
| First playable release | 00–12 | Manage a club through the final matchday with 3D matches |
| National alpha | 00–20 | Play multiple seasons across four divisions with transfers and squad renewal |
| National beta | 00–25 | Play the integrated calendar and validate on real devices |
| 1.0 | Phase 25 exit | Publish after resolving blockers and repeating release tests |
| Expansions | 26–28 | Editor, international expansion and optional modules |

Dependencies indicate minimum starting requirements. Each milestone requires all phases in its range. The national cup enters after alpha and is part of 1.0. Mobile UI and testing start in the foundation phase.

## F00 — Foundation

Dependencies — · Specification § 2, 9

- [x] Initialize Git if needed, pnpm workspaces, strict TypeScript, Vite and React. Pin versions and commit the lockfile.
- [x] Build a responsive pt-BR shell with theme, focus, navigation and initial manifest.
- [x] Configure lint, type checking, Vitest, Testing Library, Playwright and build in CI.
- [x] **Acceptance** — A clean install builds and opens at 320 px and on desktop without horizontal page scrolling.

## F01 — Domain contracts

Dependencies 00 · Specification § 2–3

- [x] Model IDs, entities, money, dates, revisions and events.
- [x] Implement domain-specific random streams and a Worker protocol with command validation.
- [x] Reject stale revisions and make retries idempotent.
- [x] **Acceptance** — Repeating the sequence with the same seed produces identical state, even after a duplicate command.

## F02 — Fictional world

Dependencies 01 · Specification § 3, 6

- [x] Generate regions, clubs, positions, ages and relative strengths with original identities.
- [x] Build a demo database with 20 clubs, stadiums and playable squads.
- [x] Check references, collisions and position distribution.
- [x] **Acceptance** — Every club can field eleven including a goalkeeper plus a bench. The same seed regenerates the same IDs.

## F03 — Saves and packs

Dependencies 02 · Specification § 4

- [x] Create Dexie tables, career isolation, a single writer, revisions and three rotating autosaves.
- [x] Implement JSON and ZIP previews, dependencies, roster replacement, conflict handling and atomic application.
- [x] Implement .mister archives, isolated import, migration and recovery from storage exhaustion.
- [x] **Acceptance** — Invalid packs leave data unchanged. Exports open offline in a clean profile with badges and squads intact.

## F04 — Installable app

Dependencies 03 · Specification § 1, 9

- [x] Run the command processor in a Worker. Build career creation, resume, settings and pack management via touch and drag and drop.
- [x] Implement mobile and desktop navigation, Home, squad, profiles, filters and compact tables.
- [x] Prepare complete caching, offline readiness and deferred updates.
- [x] **Acceptance** — After setup, reopen in airplane mode, create a career, import a pack and view the squad offline.

## F05 — Clock and schedule

Dependencies 01, 04 · Specification § 5

- [x] Implement a stable queue, time zones, simultaneous events, holidays and stops.
- [x] Connect Continue, calendar and messages to the Worker with progress and safe cancellation.
- [x] Persist queue and random state between advances.
- [x] **Acceptance** — Resuming before a deadline stops on the same date without repeating events. Cover year rollover.

## F06 — Declarative competitions

Dependencies 05 · Specification § 5

- [x] Validate versions, stage graphs, entry references, outputs and replacements.
- [x] Generate league cycles, byes, home assignments, points and ordered tie-breakers.
- [x] Implement time reservations, minimum rest, stadium conflicts and rescheduling.
- [x] **Acceptance** — A 20-club double round robin yields 380 games, 38 per club and 19 at home. Odd leagues distribute byes. Impossible schedules produce diagnostics.

## F07 — Demo league

Dependencies 06 · Specification § 1, 5

- [x] Integrate entrants, temporary statistical results, standings, matchdays and champion.
- [x] Apply results once and freeze final standings.
- [x] Automate the entire journey with a halfway interruption.
- [x] **Acceptance** — Run 38 matchdays offline. Total goals for equal total goals against. The champion survives reopening.

## F08 — Spatial match simulation

Dependencies 01, 02 · Specification § 7

- [x] Build pitch, ball, agents, fixed steps, intentions and simultaneous resolution.
- [x] Implement possession, movement, passing, shooting, saves, rebounds, pressing, fouls and restarts.
- [x] Cover offside, cards, injuries, added time, substitutions, extra time and shootouts.
- [x] **Acceptance** — A headless match finishes and reproduces the same event stream after half-time recovery.

## F09 — Match lab

Dependencies 08 · Specification § 7, 10

- [x] Build a batch runner with seed, version and metric export.
- [x] Generate pairs with reversed venues, different strength levels and tactical settings.
- [x] Compare full, reduced and statistical engines. Document thresholds and tolerances before calibration.
- [x] **Acceptance** — Run 1,000 reproducible matches and identify regressions by scenario and seed.

## F10 — Three.js viewer

Dependencies 04, 08 · Specification § 7, 9

- [x] Interpolate samples on a 3D pitch with original players, kits, animations and lightweight stadium.
- [x] Add sideline and overhead cameras, markers, bottom panel and adaptive quality.
- [x] Implement commentary, highlights, goals, pause, speeds, replay and graphics recovery.
- [x] **Acceptance** — Switch modes and lose graphics context without changing goal order or advancing while paused.

## F11 — Lineup and tactics

Dependencies 08, 10 · Specification § 6–7

- [x] Create a formation editor with touch, keyboard and dragging, substitutes, captain and set-piece takers.
- [x] Validate eligibility and apply team plans, roles, instructions and set pieces.
- [x] Implement live changes, substitution queue, delegation and tactics files.
- [x] **Acceptance** — Explain ineligibility. Apply each substitution once at a legal stoppage. A paired experiment shows how width affects positioning.

## F12 — First playable season

Dependencies 07, 09, 11 · Specification § 1, 7

- [x] Replace the temporary simulator for the user's match and integrate simultaneous rival fixtures.
- [x] Connect pre-match preparation, match, report, fitness recovery, standings and history.
- [x] Save before, during and after matches. Implement instant results with identical policies.
- [x] **Acceptance** — Complete all 38 manager fixtures offline, including resumption. Identical commands yield the same score in instant and broadcast modes.

## F13 — Brazilian pyramid

Dependencies 12 · Specification § 5

- [x] Register edition rules, sources and approximation status for A–D.
- [x] Implement regional groups, four-team pools, knockout rounds, playoffs, promotion and relegation.
- [x] Generate regional clubs, provisional schedules and fallback qualification rules until state competitions exist.
- [x] **Acceptance** — Advance from 2027 to 2028 with Série C growing from 24 to 28 without duplicate clubs. Test 2026 Série D separately.

## F14 — Market and contracts

Dependencies 12 · Specification § 8

- [x] Implement search, comparison, shortlists, reports and dynamic value.
- [x] Create offers, counteroffers, fund reservations, expiration and personal terms.
- [ ] Cover free agents, purchases, loans, options, obligations, swaps, trials, pre-contracts and renewals.
- [ ] **Acceptance** — Expired offers release funds. Completed deals update contracts once and respect registration and windows.

## F15 — Finances

Dependencies 14 · Specification § 8

- [ ] Create currency ledgers, cash balances, budgets and installment forecasts.
- [ ] Post revenue, wages, bonuses, debts, infrastructure, travel and sell-on payments.
- [ ] Model inflation, crises and board approval.
- [ ] **Acceptance** — Closing balances reconcile with entries. Resuming on a due date never duplicates payments.

## F16 — Training and health

Dependencies 11, 13 · Specification § 6

- [ ] Implement weekly cycles, preseason, recovery and individual focus.
- [ ] Integrate development by minutes, potential, age, familiarity and facilities.
- [ ] Implement risk, diagnosis, treatment and gradual return.
- [ ] **Acceptance** — Unavailable players cannot take the pitch. Paired trials distinguish heavy workloads from recovery.

## F17 — Autonomous clubs

Dependencies 13–16 · Specification § 8

- [ ] Define club and coach profiles, needs and target lists.
- [ ] Implement selection, rotation, negotiation, tactical changes and responses to red cards.
- [ ] Apply identical budget and eligibility restrictions to everyone.
- [ ] **Acceptance** — Run an unattended season with valid lineups, recorded commitments and an AI decision log.

## F18 — Staff and scouting

Dependencies 17 · Specification § 6, 8

- [ ] Create jobs, contracts, skills and facilities rated 1–20.
- [ ] Add task delegation, scouting trips and recommendations.
- [ ] Show assessment ranges and reduce uncertainty through observation.
- [ ] **Acceptance** — Delegating and reclaiming duties never duplicates tasks. UI queries conceal hidden potential.

## F19 — Career and board

Dependencies 18 · Specification § 1, 8

- [ ] Implement objectives, confidence, supporters, reputation, conversations and promises.
- [ ] Add difficulty, sandbox mode, unemployed starts and board requests.
- [ ] Create a managerial job market, dismissals and subsequent offers.
- [ ] **Acceptance** — A dismissed manager joins a new club with history intact. Sandbox mode prevents dismissal.

## F20 — World renewal

Dependencies 19 · Specification § 3, 6, 10

- [ ] Generate regional youth players, promote them to senior teams and handle retirements.
- [ ] Preserve history and monitor goalkeeper availability and age distribution.
- [ ] Integrate annual contract, squad and division transitions.
- [ ] **Acceptance** — Simulate 10 full seasons with filled slots, playable squads and valid historical IDs.

## F21 — Cups and state competitions

Dependencies 20 · Specification § 5

- [ ] Implement national cup, state tournaments, super cup and Northeast regional competition.
- [ ] Replace provisional rankings with state qualification, verified priorities and replacement rules.
- [ ] Test postponements, shared stadiums, prizes and suspensions.
- [ ] **Acceptance** — A club outside national divisions can return through state competition. No club has overlapping fixtures.

## F22 — Continental integration

Dependencies 21 · Specification § 3, 5

- [ ] Add active and passive neighboring countries with fictional clubs and a transfer market.
- [ ] Configure primary and secondary tournaments, cross-qualification and draws.
- [ ] Update league reputations, travel and continental slots.
- [ ] **Acceptance** — An already qualified champion triggers the correct replacement. A foreign club can win without a playable home league.

## F23 — History and analysis

Dependencies 20, 22 · Specification § 10

- [ ] Build dashboards for records, careers, titles and season summaries.
- [ ] Derive xG, maps, passes, shots, ratings and other metrics from events.
- [ ] Compact old details and preserve favorites and permanent totals.
- [ ] **Acceptance** — Reports match events. Cleanup preserves champions, records and career totals.

## F24 — Performance and longevity

Dependencies 23 · Specification § 9–10

- [ ] Measure p95 and FPS on desktop, Android and iOS with documented devices and scenarios.
- [ ] Tune Worker batches, virtualization, graphics resources and save sizes.
- [ ] Run headless scenarios lasting 10, 30, 50 and 100 seasons.
- [ ] **Acceptance** — Publish measurements and deviations, fix schedule deadlocks, uncontrolled growth and data loss. Repeat tests after fixes.

## F25 — Beta and 1.0 release

Dependencies 24 · Specification § 1–10

- [ ] Audit edition rules, discrepancies, fictional data and asset licenses.
- [ ] Test installation, portrait, landscape, accessibility, offline mode, migration, backup and mid-match updates.
- [ ] Deploy a static HTTPS beta, collect issues, fix them and repeat critical journeys.
- [ ] **Acceptance** — No known career blockers or save loss. Confirm targets or record accepted deviations before tagging 1.0 with release notes and a rollback plan.

## F26 — Pack editor

Dependencies 25 · Specification § 4

- [ ] Publish a versioned schema, fictional examples and a validator with error locations.
- [ ] Build a visual editor with conflict preview and JSON and ZIP export.
- [ ] **Acceptance** — Export and reimport preserve entities, rules and visual identities.

## F27 — International expansion

Dependencies 25 · Specification § 3, 5, 9

- [ ] Add English and a second playable country with a cross-year season and its own currency.
- [ ] Implement additional formats, national teams and activation of leagues in existing careers with migration.
- [ ] **Acceptance** — Two distinct national seasons coexist without country-specific changes to the core.

## F28 — Optional modules

Dependencies 25 · Specification § 7–10

- [ ] Evaluate ambient audio, new cameras, youth competitions, additional cups and challenges.
- [ ] Specify optional sync and conflict resolution before implementation.
- [ ] **Acceptance** — Each enabled module passes save regression tests and local mode remains complete without an account.

## Implementation log

| Date | Phase and version | Evidence and outcome | Open issue | Next task |
|---|---|---|---|---|
| 2027-01-01 | Planning | Scope approved and documents prepared | Implementation pending | F00.1 |
| 2027-01-01 | F00.1, F00.2 and F00.4, unreleased | Clean clone: frozen install, lint, typecheck, 3 Vitest tests, build and 39 Playwright tests passed in Chromium (320 px, landscape, desktop) and emulated WebKit (320 px). The keyboard test is skipped in WebKit. | F00.3: the CI workflow is written but has not run on GitHub. No real-device test. | F00.3 |
| 2027-01-01 | F00 closed, unreleased | The CI workflow passed on GitHub for 3d2936d ([PR #1](https://github.com/allisson/mister/pull/1)): install, lint, typecheck, Vitest, build and Playwright. | No real-device test. | F01.1 |
| 2027-01-01 | F01 closed, unreleased | `packages/core` and `packages/simulation`. Lint, typecheck, 72 Vitest tests, build and 43 Playwright tests passed locally. A 30-command sequence, with every command sent once in Node and twice in the browser, ends in identical state in Node, Chromium and emulated WebKit. | The commands are synthetic test commands. The Worker file arrives in F04. No real-device test. | F02.1 |
| 2027-01-01 | F02 closed, unreleased | `packages/generator` and `checkWorld` in `packages/core`. Lint, typecheck, 114 Vitest tests, build and 47 Playwright tests passed locally. All 20 clubs fill the seven formations of the specification from main positions, with at least 12 players left for the bench. The database is identical in Node, Chromium and emulated WebKit, and its fingerprint is fixed by a test. | Strength, wages, cash and debt await calibration in F09, F14 and F15. Keep the full record of accepted commands in F03, since a career holds only the last 100 responses. No real-device test. | F03.1 |
| 2027-01-01 | F03 closed, unreleased | `packages/storage` and `packages/data-packs`. Lint, typecheck, 206 Vitest tests, build and 54 Playwright tests passed locally. Invalid packs, archives and migrations leave every table identical. In Chromium and emulated WebKit, an exported career opens in a clean profile without network, with the same badges and squads, and a second tab writes only after the first closes. Chromium refuses an import on a simulated full disk and stores nothing. On a Mac, storing a command took 5.3 ms at p95 in Chromium and 3 ms in WebKit, over 40 runs of a career with the demo database. | No screens: they arrive in F04, along with offline opening of the whole app. Decide there on cosmetic updates to existing careers. Pack limits await measurement on phones. Only format version 1 exists, so migration was tested with a synthetic older version. No real-device test. | F04.1 |
| 2027-01-01 | F04 closed, unreleased | The Worker, every screen of the approved layouts and the installable app. Lint, typecheck, 242 Vitest tests, build and 112 Playwright tests passed locally. In Chromium and emulated WebKit, a production build reopened without network installs a pack, creates a career and shows the squad and a profile, also after a reload. A new version waits, and activates when accepted or when the game reopens. A second tab only reads. A damaged career is recovered and explained. On a Mac with Chromium 161 and the demo database, p95 over 30 or more runs was 17 ms to open a profile, 18 ms to open the squad and 102 ms to reopen the game with its career. | The game has no command of its own yet, so the path through the Worker is proven with a synthetic one. Airplane mode was tested by cutting the browser's network, not on a phone. No real-device test, because it needs hosting over HTTPS. Pack limits await measurement on phones. | F05.1 |
| 2027-01-01 | F04 on a real phone, 1a6431b | The published game on a Galaxy A54 (Android 16, Chrome 159). In airplane mode it opened in a new tab, installed a pack, created a career and showed the squad and a profile, also after a reload. With the demo database, p95 was 47 ms to open a profile and 50 ms to open the squad (30 runs each), and 338 ms to reopen the game with its career (20 runs). A synthetic 97.5 MB ZIP with 49 images took about 0.9 s to preview and 0.8 s to install, in a single run. Two layout defects appeared and were fixed with regression tests: the buttons of the pack preview were cut by the navigation, and the message of success covered a landscape screen and stayed after leaving it. | The fixes were checked in emulation, not on the phone. Not tested on a phone: the game installed on the home screen, 200 MB extracted or 5,000 files in a pack, the system file picker, recovery after Android ends the browser, and any iPhone. | F05.1 |
| 2027-01-01 | PR #6 on the same phone, 11432d6 | The published fix on the Galaxy A54: both buttons of a long and a short preview are whole above the navigation, upright and on its side, and the message of success takes one row and leaves with the screen. The phone moved from the previous version through "Atualizar agora". | The update ran without a career stored. | F05.1 |
| 2027-01-01 | F05 closed, unreleased | The event queue, its time zones, Continue, holidays, messages and the calendar, with career format 2. Lint, typecheck, 275 Vitest tests, build and 124 Playwright tests passed locally, 12 skipped. Tests with synthetic events cover ties, a deadline in the middle of a day, and resuming from it without repeating anything. Two full years stop on the same six dates, and a career saved, reloaded and sent every command twice ends identical. A career exported from the published game in format 1 was imported, migrated and advanced to December 1, 2027. On the Galaxy A54, with the demo database, a day took 21 ms at p50 and 33 ms at p95 over 80 days. There the game also paused in the background and stopped by touch. | No match or required decision exists yet, so only tests use a required stop. Contract renewal is provisional until F14. The phone ran a local build over USB. Migration of a career stored on the phone, rather than imported, was not tested there. No iPhone. | F06.1 |
| 2027-01-01 | F05 on the same phone, 101c640 | The published game on the Galaxy A54. A synthetic career created there by the previous version stayed in format 1, and "Atualizar agora" moved the game to format 2. The career opened unchanged, advanced to December 1 and December 31, reopened without network and went back to its start. The saves screen only let the user delete the state from before the migration. Loading and exporting it now work, with regression tests. | The fix was checked in emulation, not on the phone. Not tested: a long career stored on the phone, the game installed on the home screen, and any iPhone. | F06.1 |
| 2027-01-01 | F05 on the same phone, b3e49e7 | The state from before the migration loads and exports on the Galaxy A54. Two defects found there are fixed, with regression tests. "Atualizar agora" once took over a minute and showed nothing: the game now says it is updating and stays usable until the browser changes the version. Chrome on Android saved exports as ".mister.zip": they now keep ".mister". Both fixes ran on the phone from a local build, with a version held back on purpose and an export imported through the system picker. | The slow change did not happen again in five later updates, and its cause is unknown. Not tested: a long career stored on the phone, the game installed on the home screen, and any iPhone. | F06.1 |
| 2027-01-01 | F06 closed, unreleased | `packages/competitions`: regulations, berths, round robins, standings, calendars and rescheduling. Lint, typecheck, 370 Vitest tests, build and 128 Playwright tests passed locally, 12 skipped. The demo league has 380 matches, 38 per club and 19 at home, on 38 weekends of 2027. Round robins are complete and balanced from 2 to 40 clubs and from 1 to 4 legs, and its dates fit every year from 2027 to 2056. Odd leagues give each club one bye per leg. Schedules that do not fit return no match and name the rule in the way. Breaking 15 rules on purpose made a test fail each time, one of them after a test was added. | Nothing in the game uses the package yet, and it ran only in Node. Regulations are not in the database or in packs. No cause of postponement exists. The 66 hours come from the 2022 rules of the CBF. | F07.1 |
| 2027-01-01 | F07 closed, unreleased | The demo league in the game: yearly editions, a provisional simulator, standings, matchdays, champion, stops after each match, and the approved screens, with career format 3 and engine version 2. Lint, typecheck, 395 Vitest tests, build and 140 Playwright tests passed locally, 12 skipped. In Chromium and emulated WebKit, 38 matchdays run without network, closed and reopened after the 19th, and end with a champion and final standings that survive a reload, with as many goals for as against. Node and both browsers play an identical season. A season interrupted halfway, with every command sent twice, ends identical too. Two careers made by the build of 3703e43 were opened by the new one in Chromium: the one in February joined the 2027 edition, the one in August waits for 2028, and both kept their previous state. An edition takes about 60 KB of the career. Breaking nine rules on purpose made a test fail each time, one of them after a test was added. | The simulator gives only scores and was not compared with real leagues. Packs cannot change the league. No real-device test, and the time of a day with matches was not measured on a phone. | F08.1 |
| 2027-01-01 | F08 closed, unreleased | `packages/match-engine` plays whole matches without a screen: 50 ms steps, decisions four times per second, every restart, offside, advantage, cards, injuries, added time, substitutions, extra time and shootouts. The game still uses the provisional simulator until F12. Lint, typecheck, 432 Vitest tests and build passed. The full Playwright run had 144 passed and 12 skipped. After it, two constants of saves and blocks and one unit test changed, and the unit tests and the reproduction journey ran again. A match resumed at half-time, or saved and read back every 1,237 steps, gives the same events. Node, Chromium and emulated WebKit play an identical match. Eleven rules were broken on purpose: three were missed at first, and the tests now catch all. 150 matches between demo clubs averaged 3.5 goals, 25 shots, 1,280 passes with two thirds completed, 17 fouls, 3.2 cards and 20% draws, and the clearly stronger team won 46 of 61 and lost 7. Shootout kicks went in 71% of the time. A match took 0.9 s in the median and 1.1 s at most over 30 on a Galaxy A54, before the last constants changed, and 0.45 s on the development Mac. Goals, corners, offsides, throw-ins and passes completed are not calibrated against real leagues, which is F09. Next task F09.1. |
| 2027-01-01 | F09 closed, unreleased | `packages/testing` with `pnpm lab`: 1,010 matches in ten scenarios, ranges from real leagues, a baseline of averages and of every match, and the explanation of one match. `playReduced`, `playStatistical` and `teamStrength` in `packages/match-engine`, and expected goals on each shot. Lint, typecheck, 464 Vitest tests and build passed, and Playwright had 144 passed and 12 skipped. Three whole runs, with four and two threads, gave the same matches as the baseline, and the last took 4 min 20 s alone on the development Mac. A change made on purpose to the accuracy of shots was reported by metric, scenario and match. Ten rules broken on purpose made a test fail, one of them after its test was improved. The 380 league matches average 2.59 goals, 50% home wins, 24% draws, 25.6 shots, 9.3 corners, 23.1 fouls, 4.1 yellow cards and 60 minutes of play, all inside the ranges. Before, they had 3.5 goals, 16% draws, 3.2 corners and 81 minutes of play. The lab also found two defects, corrected with tests: shots that the goalkeeper touched on their way in counted as own goals, and some balls went through the goalkeeper. | Offsides, throw-ins, passes, penalties and time of play have ranges without a source. In a sample of 48 matches, fewer than half of the goals had an assist and defenders scored about a quarter of them, which looks unlike real football and has no range yet. The time of a match was not measured again on a phone. Each tactical scenario has only 60 matches, enough for large effects. Nothing in the game uses the engines until F12. | F10.1 |
| 2027-01-02 | F10 closed, unreleased | `packages/match-viewer` films a match of the full engine and shows it in 3D with Three.js 0.188.0, and an exhibition match under More uses it. Six viewing modes, five speeds, two cameras, goal replays, commentary, statistics, lineups and three qualities. Lint, typecheck, 493 Vitest tests and build passed, and Playwright had 156 passed and 12 skipped. The same match gives the same goals in the same order in every mode, with the picture lost and brought back on the way, in Chromium and emulated WebKit, and its clock stays still while paused. On a Galaxy A54 the full engine of F09 takes 0.80 s per match at the median (p95 0.91 s, 30 matches, in the page). | The frame rate was not measured on a real phone, so the 30 FPS target still waits. No test on a real iPhone. The ball changes place at once in a restart, and the camera cuts with it. A goalkeeper can save a ball that his hands do not reach, because the engine accepts it. Players cross each other near the goal. Tactical changes in F11 must play the match again from the moment that is being watched. | F11.1 |
| 2027-01-02 | F10 on a real phone, 560f7be | A production build of this commit on a Galaxy A54 (Android 16, Chrome 159, Mali-G68), served over USB, with a synthetic career. The full match at 1× drew 60 frames per second with both cameras in high quality and with the side camera in automatic quality, which never had to simplify, both in portrait (768 × 472 canvas) and at the size of a landscape screen, emulated on the phone (1664 × 660). The 95th percentile between frames was 16.8 ms, and the slowest frame took 33.3 ms. Battery saver drew 30, as intended. Preparing the match took about 1.5 s. | Each measurement took 8 to 12 s, so heat over a whole match is not measured, and neither are goal replays, higher speeds, a phone really turned on its side or an iPhone. | F11.1 |
| 2027-01-02 | F11 closed, unreleased | The tactics screen, with the approved design: seven formations whose places move by touch, keyboard and dragging, a bench, a captain and takers, thirteen team instructions, eleven roles besides the standard one, individual instructions, set-piece spots, an assistant and tactic files. Career format 4 keeps the plan, and older careers migrate to the team that was being picked for them. The exhibition match plays it, and a change goes back to the moment being watched. In the lab, the 1,010 earlier matches did not change by a single event. In the same 60 matches, the team with the ball was 39.5 m wide with narrow play, 46.1 m with normal and 51.8 m with wide. Lint, typecheck, build and 575 Vitest tests passed. In the full Playwright run 170 passed, 12 were skipped and 2 failed, because the options button is not shown at 320 px: with the test corrected, its file passed in all four projects. | Nothing of this phase was tried on a real phone, where applying a change plays the rest of the match again. Roles and the smaller instructions were measured over 12 matches each, enough to see what they change and not how much they are worth. High pressing won slightly more than it cost in the lab (1.70 goals to 1.12). In landscape the pitch needs scrolling. Only injuries stop the match for a decision. | F12.1 |
| 2027-01-02 | F11 on a real phone, ff43c54 | A production build of this commit on a Galaxy A54 (Android 16, Chrome 159), served over USB, with a synthetic career created there by 560f7be. "Atualizar agora" took 1.6 s, the career moved to format 4 with a 4-4-2, and the state from before it is kept under Salvamentos. Tapping two shirts, dragging one onto another or to a new place, undoing and scrolling from the grass all work by touch, and dragging kept 60 frames per second. The tactics screen opens without the server. In an exhibition match, "Mudar o time" opened in about 0.3 s and applying a change early in the match took 2.3 to 2.4 s, because the rest of the match is played again. No defects found. | Not measured: changes late in the match, an injury pause, a whole match, and an iPhone. | F12.1 |
| 2027-01-02 | F12 closed, unreleased | The calendar stops at each match of the manager, with the approved design: a pre-match screen, the match in the full engine, the round as it goes, a match report, top scorers, player numbers and a season summary with its history. The assistant replaces only who cannot play. Cards suspend, and final energy becomes condition that recovers by the day. Watching, leaving and coming back, and the instant result end in the same score, because the match is played from the stored plan and changes. Career format 5 migrates older careers, whose earlier goals stay without a scorer. In the browser, a season of 38 matches was played offline, with the game closed and reopened halfway. The full Playwright run of 188 tests had 176 passes, 12 skips and no failures; after a last change to the mode list, the league, tactics, exhibition and advance files ran again with 42 passes and 2 failures: a holiday until December takes about 27 s and went over the 30 s limit of its test. With a longer limit, that file passed in all four projects. Lint, typecheck, build and 598 Vitest tests passed. `pnpm lab` did not change from the baseline. | A holiday through a whole season now takes about 27 s on a Mac with two browsers running, since the matches of the club use the full engine. One season added about 0.5 MB to a career, and nothing compacts it yet. A release that changes the engine restarts an open match from kickoff, with a notice. | F13.1 |
| 2027-01-02 | F12 on a real phone, before the merge | A production build on a Galaxy A54 (Android 16, Chrome 159), served over USB, with a synthetic career created there by ff43c54 and advanced to June. "Atualizar agora" took 2.0 s, the career moved to format 5 with the same scores, and the state from before it is kept. An instant result took 1.5 s, the match was ready to watch in 2.2 s and ran at 60 frames per second at 1× and 16×. A tab closed in the interval came back to the same moment in 2.5 s. A holiday over the last 24 matches took 35 s, and the season closed with its champion, history and the next league. A match was also played without the server. Two defects were found and corrected, and checked again there: the report wrote the next rival in lower case, and the button for the viewing mode covered the title of the interval. | Not measured: an injury pause, a suspended player, a match in landscape, battery and an iPhone. | F13.1 |
| 2027-01-02 | F13 closed, unreleased | New careers start in any of 196 fictional clubs over four national divisions and a regional league, with the approved design: groups, two-leg ties, shootouts, promotion, relegation and a screen with the rules, sources and approximation status of each edition. Clubs can be filtered by division and state. A test advances 2027 to 2028 with Série C growing from 24 to 28 and no repeated club, others follow 14 seasons of moves and a whole career in Série D, and the Série D of 2026 is tested apart. Career format 6 migrates older careers, which keep their league of 20 clubs. Recovery between matches changed, because the squads of Série B averaged 55% of condition and now stay between 93% and 95%, so the engine version went to 4. Lint, typecheck, build and 639 Vitest tests passed. `pnpm lab` did not change from the baseline. The full Playwright run of 192 tests had 176 passes, 12 skips and 4 failures, all of one test that expected the first round in March; with the new date, that file passed in all four projects. | A level tie in the promotion playoffs of Série D goes to the better campaign, as the official rules say, while the approved prototype showed a shootout. Each day writes the whole career again, 8 to 9 MB, and a season adds about 1.4 MB. Compaction stays for F23. | F14.1 |
| 2027-01-02 | F13 on a real phone, before the merge | Production builds on a Galaxy A54 (Android 16, Chrome 159), served over USB, with synthetic careers. A career created by 19affb0 and advanced to June moved to format 6 in 2.0 s with its 120 scores unchanged, and the state from before is kept. A career of 9 MB opened in 0.6 s. Over five months of holiday in it, a day took 0.14 s (median), and 0.3 s at most without a match of the club. The 10 days with one took 1.3 to 1.5 s, because that match uses the full engine, as in F12. A second leg was watched until the shootout and finished with an instant result. Two details were corrected and checked again there: the pause before a shootout was called an interval, and each kick was shown from 10 s before it. | The goal of 1 s for each day is not met on the days of the club's own match. Not measured: a whole season on the phone, landscape, battery and an iPhone. | F14.1 |
| 2027-01-02 | F14 first part, unreleased | Search with filters, comparison, watched players, the report of the assistant, value, purchases, sales, free players, renewals and dismissals, with the approved design. Other clubs answer, make offers and sign free players. Career format 7 migrates older careers, the base 1.2.0 adds 200 free players, and the engine version went to 5. Lint, typecheck, build and 589 Vitest tests passed. The full Playwright run of 204 tests had 186 passes, 12 skips and 6 failures. Four were one test that expected a single notice of contracts in the calendar, and two were timeouts of the storage tests while other tests ran on the same computer. Both files passed in all projects when run again. On a Galaxy A54 (Android 16, Chrome 159), a career of F13 advanced to April moved to format 7 in 2.4 s with the scores of the checked matchday unchanged, a search took about 0.1 s, and a day of a five-month holiday took 0.14 s (median), as in F13. | The 16 days with a match of the club took 1 to 1.5 s, as before. Loans, swaps, trials and pre-contracts are the second part, and the acceptance waits for them. `pnpm lab` was not run, because the match engine did not change. | F14.3 |
