# Mister — Contributor instructions

Mister is an original, offline-first football management PWA. Prioritize fast play, meaningful tactical choices and a world that stays coherent over decades.

## Start each session

1. Read the user's request and inspect the working tree. Preserve unrelated changes. If Git is initialized, use `git status --short` and inspect relevant diffs.
2. Read [roadmap.md](roadmap.md) for progress and [spec.md](spec.md) for product behavior and technical contracts. Read the relevant sections before editing. The roadmap tracks delivery, the specification defines behavior, and this file guides implementation.
3. For a general request to continue, check the next-task pointer against open boxes, dependencies and the implementation log. Select the first eligible unfinished task. In Fxx.y, y is the one-based checkbox position within the phase, including the acceptance box.
4. For a specific request, follow its scope. Report material conflicts with the plan and keep approved changes consistent across both documents. Do not infer completion from a file's existence.
5. State the intended change and how you will verify it. Work in small, testable increments. Avoid scaffolding future phases just to match the planned directory tree.

Keep repository documentation, code identifiers, comments and test names in English. The initial player-facing locale is Brazilian Portuguese (pt-BR). Use translation keys from the first screen. Communicate with the user in their preferred language.

## Setup and commands

Use pnpm workspaces, strict TypeScript, Vite and React. Check the root manifest, lockfile and CI before choosing commands. During initial bootstrap, create missing tooling as its roadmap task comes due. Pin the package manager and commit the lockfile with dependency changes.

These are the root commands. Check available scripts with `pnpm run`. If scripts differ, use the actual commands and keep this list current. Playwright builds the app and serves it on port 4327. Install its browsers once with `pnpm exec playwright install chromium webkit`.

| Purpose | Command |
|---|---|
| Reproduce a locked install | `pnpm install --frozen-lockfile` |
| Run the local app | `pnpm dev` |
| Check style and types | `pnpm lint` and `pnpm typecheck` |
| Apply formatting and safe fixes | `pnpm format` |
| Run Vitest once | `pnpm exec vitest run` |
| Build production assets | `pnpm build` |
| Measure the match engines and compare them with the baseline | `pnpm lab` |
| Run browser journeys | `pnpm exec playwright test` |

## Protect the architecture

- Keep domain types, IDs, the simulation clock and seeded randomness in `packages/core`. Keep React, Three.js, browser storage, network access and wall-clock time out of simulation logic.
- Put rules and scheduling in `packages/competitions`, spatial play in `packages/match-engine` and world coordination in `packages/simulation`. Keep the engine runnable in headless tests.
- The Worker owns active career state. Route mutations through validated, revision-checked, idempotent commands. Use paginated projections and bounded batches. Keep UI state in the address and in React, out of the Worker.
- Use fixed simulation steps, stable event ordering and separate seeded streams by domain and match. Never use `Math.random()`, render frames or device time to decide sporting events.
- Three.js in `packages/match-viewer` consumes simulation output. Replays, cameras and playback speed cannot change results. Instant and watched user matches use the same engine with identical outcomes for the same inputs and decisions.
- Define competitions through typed, versioned rules per edition. Avoid country-name branches and hardcoded league sizes. Preserve completed editions. Verify official rules before claiming fidelity and label approximations.

## Protect careers and user data

- Ship fictional players, clubs, badges and kits. Keep personal saves, imported packs, real rosters and unlicensed assets out of Git, fixtures, logs and builds. Use synthetic test data.
- Treat JSON and ZIP packs as untrusted local data. Validate schema versions, paths, sizes, references and conflicts in staging. Reject executable content and remote dependencies. Apply confirmed changes atomically. Existing careers keep their snapshots.
- Keep IndexedDB access behind Dexie adapters. Preserve one writer per career, transactional checkpoints and backward compatibility. Migrate a copy, verify it and retain a recoverable previous revision.
- Keep saves separate from the PWA cache. Never clear user data to resolve a migration or cache issue. Defer updates to safe checkpoints.

## Verify the change

Run focused tests first, then the applicable project checks. Add a regression test for each corrected defect. Select checks according to the change.

| Change | Evidence to collect |
|---|---|
| Simulation | Same seed, version, configuration and commands reproduce the event stream, including after resume. Record failing seeds. After a change to a match engine, run `pnpm lab`. Accept the new numbers with `pnpm lab --update` only when the change was intended and the league stays inside its ranges. |
| Competitions | Verify fixture counts, eligibility, tie-breaks, unique qualification slots, scheduling conflicts and season rollover. |
| Storage or packs | Test invalid input, rollback, migration, interruption and export/import into a clean profile. |
| UI | Use Testing Library and Playwright where appropriate. Check 320 px portrait, landscape, desktop, touch, keyboard, visible focus and alternatives to dragging. |
| PWA or rendering | Test a production build offline after setup. Check recovery after backgrounding or graphics loss. Distinguish emulation from real-device results. |
| Documentation | Check relative links, examples, task counts and references affected by the edit. |

## Finish and hand off

- Review the diff for accidental changes, private data and unrelated formatting. Never discard another contributor's work.
- Mark only verified tasks in `roadmap.md`. Keep the acceptance box open until its full scenario passes. Advance the next-task pointer to the first eligible open item.
- When closing a phase, update the implementation log with date, version, commands, evidence, remaining issues and next task. Record partial progress if another session must resume unfinished work.
- Summarize what changed, checks run, failures or unverified behavior, and the next task when relevant. Clearly distinguish planned tooling from commands actually executed.
- Keep all shared project instructions in this file.
