# Mister | Game specification

Planning version 1.0 • 2027-01-01 • Track implementation in [roadmap.md](roadmap.md)

## 1. Product and approved decisions

Mister is an original browser-based football management game. Managers make decisions, see the team respond on the pitch and follow the consequences over decades. Championship Manager 03/04 inspires the pacing and information density. Mister uses original artwork, interfaces, writing, default data and algorithms.

| Decision | Commitment |
|---|---|
| D01 and C4 | Moderate management complexity with deep simulation. Prioritize pace, then tactical impact and continuity across seasons. Target 4–10 hours per season at normal speed with highlights. |
| D02 | Free single-player game without ads, purchases, mandatory accounts or server dependencies. The PWA works offline after setup. |
| D03–04 | TypeScript, React, Vite and Three.js. Modular monorepo with a simulation independent of the UI. |
| D05–06 and A3 | Spatial agents, low-poly 3D and tactical views. Switch between commentary, highlights and full coverage without restarting. |
| D07 | Attributes from 1 to 20. No visible absolute overall rating. |
| D08–09 and B2 → B3 | Declarative rules for each competition edition. Start in Brazil in 2027 with approximate formats, then increase fidelity as regulations are verified. |
| D10 | No programmed career limit. Players retire and new generations emerge. |
| D11 | Mobile-first from the first screen, with compact tables and accessible controls. |
| D12 | The first playable release covers one league and one full season. Divisions A–D are the national alpha target. |

### Reference journey

1. Start a career. Choose the manager's name and birth date, a club and an optional seed. Review the installed packs and estimated storage before creation. Countries, detail levels and difficulty join the form with the phases that give them effect.
2. Create a manager and take over a club. The full release also supports starting unemployed and receiving offers based on reputation.
3. Open Home to see the next opponent, league position, actionable alerts and Continue. The inbox groups nonessential news.
4. Choose the starting eleven, substitutes, captain, set-piece takers and game plan. Explain every eligibility issue and offer an assistant recommendation.
5. Watch the match, adjust the team and review the report. Return to the calendar with the result, standings and fitness updated together.
6. End the season by recording the champion and history. From the alpha onward, assemble the next edition and continue even outside the national divisions.

The manager controls football operations, the squad and sporting budgets. The board approves construction, sets goals and can dismiss the manager. Beginner, normal and advanced modes change assistance, report accuracy and board patience. Match rules stay the same. Optional sandbox mode disables dismissal. Holidays delegate duties with configurable return conditions.

## 2. Architecture and boundaries

| pnpm workspace | Responsibility |
|---|---|
| apps/web | React, Vite, React Router, the game service and its Worker, screens, installation and updates |
| packages/ui | Tailwind CSS, accessible components on native elements, translations with i18next and themes |
| packages/core | IDs, money, clock, events, contracts as Zod schemas with inferred types, and reproducible randomness |
| packages/simulation | World state, commands, calendar, AI decisions and period closing |
| packages/competitions | Rules interpreter, draws, fixtures, standings and qualification slots |
| packages/match-engine | Pitch, agents, officiating and statistics without the DOM |
| packages/match-viewer | Three.js, cameras, interpolation and replay |
| packages/storage | Dexie over IndexedDB, transactions, migrations and backups |
| packages/data-packs | Pack schemas built on core, JSON, ZIP via fflate and pack composition |
| packages/generator | Fictional world and youth development |
| packages/testing | Scenarios, statistical lab and long simulations |

Create packages as needed. Core must not import React, Three.js, storage, networking or the device clock. Competitions and matches depend on core. Simulation coordinates both. Adapters provide persistence and messaging. Run the same engine in the Worker and headless tests. Consider Rust/WASM only after profiling. Lint and format with Biome. The address and React state hold the state of the interface. Add Zustand or Radix UI when a screen needs more than that.

### Execution protocol

- One Worker owns the open career and every access to storage. It answers the page one call at a time, so that two calls never change the career together. It wraps the command processor in packages/simulation, which also runs without a browser. UI commands carry commandId, careerId, expectedRevision, type and payload. Examples include SetPlan, AdvanceDay, StartMatch, ChangeTactics and SubmitOffer.
- Validate revision, actor, phase and rules before applying a command. Return the revision, events and changes or an error identifying the field and reason. Each accepted command adds one to the revision. Retrying a command must not duplicate effects: the career keeps its last 100 responses and returns the original one. Reusing a commandId with different content is an error, and a retry older than that is rejected as stale. A second tab opens the career read-only while another writer is active.
- Queries return projections such as ClubView and PlayerView, with ratings already on the 1 to 20 scale and without ability, potential or hidden attributes. Paginate a query when its result can grow without limit. A squad and the list of clubs are sent whole. Avoid transferring the whole world on each change. Send spatial samples in bounded batches and allow cancellation at safe progress checkpoints.
- Fix the seed, engine version, settings and event order. Results are the same [on every device](adr/0001-same-results-on-every-device.md). Isolate random streams by domain and match. Use fixed steps and stable internal IDs to break queue ties. Sporting draws follow competition rules. Cameras, frame rate and audio never consume simulation randomness.
- Record accepted commands at their simulated time. Compare state summaries when replaying the same version, database, seed and commands. Cross-version reproduction requires migration.

## 3. Data model

IDs are immutable and independent of names, standings and seasons. Database IDs are uppercase text such as BRA-CLUB-0001. Entities created during a career use a saved counter and the reserved career: prefix, which packs cannot use. Terms follow the [glossary](../GLOSSARY.md). Separate database definitions, mutable career state and history by edition.

| Entity | Essential fields and relationships |
|---|---|
| Country and region | Confederation, association, currency, time zone, cities, name pools and local calendar |
| Club | City, stadium, original identity, rivalries, supporters, reputations, philosophy, cash, debts and facilities |
| Team | Club, senior, reserve or under-20 category, squad and tactical plans |
| Person | Birth date, nationalities, characteristics, role, contracts and history. The ID stays the same when a player retires and becomes a manager. |
| Player | Positions, feet, height, weight, attributes, potential, morale, fitness, injuries and suspensions |
| Contract | Employer, term, amounts, temporary loan, rights and obligations |
| Registration | Player, team, edition, window and eligibility. Registration is independent of employment. |
| Competition | Organizer, rule versions, stages and qualification sources |
| Edition | Period, frozen rule version, participants, fixtures, sanctions and results |
| Match | Edition, stage, clubs, venue, kickoff, seed, lineups, events and score |
| Career | Manager, the team in charge of or none, world, competitions, editions, clock, event queue, messages, revision, resolved packs, versions and random state |

Store money as integer minor units with its currency, moments as UTC milliseconds and birth and contract dates as calendar dates. A team holds its squad as a list of person IDs, and a player belongs to one squad at a time. Fields arrive with the phase that uses them: foreign players, name pools, local calendars, managers, injuries, suspensions, loans, contract clauses, club philosophy and staff roles are not in the first contracts.

A loaned player keeps the parent contract and may appear only for the eligible team. Preserve historical references after retirement. Playable countries run full simulation. Active countries keep squads and a simplified market. Passive countries retain standings, reputation and key players. Choose levels at creation. Mid-career activation is an expansion feature.

## 4. Data Packs and saves

Ship only fictional clubs, players, badges and kits. Use cities, palettes and strength ranges consistent with each region, with original visual identities. Real cities and states host invented clubs. Exclude real-world packs, automatic download links and imported data from telemetry, public tests and builds.

The demo database, mister-br-2027, is generated on the device from a fixed seed, so every career starts from the same world and packs can rely on its IDs. The career seed decides only what happens afterwards. It has 196 clubs in the 27 states, 20 each in the Série A and the B, 24 in the C, 96 in the D and 36 in the regional league, weaker from one division to the next. Cities with a local rivalry have two to four clubs. Each club has a stadium and a senior squad of 26 Brazilian players who can fill every formation in section 6 from their main positions and leave at least 12 on the bench. Wages, cash and debt are provisional until phases 14 and 15. A change to the generated world raises the database version. Existing careers keep their snapshot.

Accept one JSON file or ZIP through the file picker or drag and drop. Minimal JSON override for an existing test club:

```json
{
  "manifest": {
    "id": "exemplo.guanabara",
    "version": "1.0.0",
    "name": "Cores da Guanabara",
    "schemaVersion": 1,
    "baseId": "mister-br-2027",
    "dependencies": []
  },
  "clubs": [
    {
      "id": "BRA-CLUB-0001",
      "name": "Atlético da Guanabara",
      "primaryColor": "#C62828",
      "secondaryColor": "#171717"
    }
  ]
}
```

The name is optional, and the interface shows the ID without it. In a ZIP, manifest.json contains the inner manifest object. Each collection has a JSON file of the same name. The collections are countries, regions, cities, stadiums, clubs, teams, players and contracts. Staff, competitions, rules, history, rivalries, finances and namePools are refused as not supported yet and arrive with the phases that model them. Until then, a club's rivals are its rivalIds field. A player's record joins the person and the football side. Values use the scale of the game: attributes from 100 to 2000 and money in minor units. Store club badges and player photos under assets/ and refer to them by relative path in the badge and photo fields. Kits arrive with the phase that draws them.

Limits are 100 MB for the file, 200 MB and 5,000 files extracted, 20 MB for each JSON, and 2 MB and 1024 × 1024 pixels for each image. They have not been measured on phones. Every problem names a reason and, when they apply, the pack, file, collection, ID and field.

1. Read into staging. Check size and entry limits before and during extraction. Reject external paths, duplicate entries, executables, scripts, remote URLs, nested archives and invalid images. Accept PNG, JPEG and WebP with pixel limits.
2. Compose the base, dependencies and user-selected order. Reject cycles and missing dependencies. Matching IDs update supplied fields, explicit arrays replace entire arrays and omitted fields remain unchanged. New IDs require complete records. Show conflicts by entity and field. A conflict is two packs giving different values to the same field, and changing the base is not one. The last pack in the user's order wins, with dependencies always applied first. A dependency names a pack and its lowest accepted version. Removing a pack that another needs is refused.
3. To replace a full squad, declare replaceRoster with a team and final list of IDs. This is the only way to change the squad of an existing team. A player who leaves loses the contract with that club and becomes free, unless the pack places the player elsewhere. A newcomer needs a contract with the club, existing or in the pack. Reject a player left in two squads, and any player whose contract does not match a squad. Registrations join this operation when they exist.
4. Validate references, colors, dates, slot counts and rules. Preview changes and report errors by file, ID and field. Cancellation or failure leaves the previous database intact.
5. Store the packs and their order in IndexedDB, and compose the base again when a career is created. Freeze a logical snapshot and assets at career creation. Store each image once, by the hash of its content, for as long as a career or an installed pack uses it. Removing an original pack must not break saves. Packs never change an existing career, not even its images. Every new career uses all installed packs, in their order. A preview lists at most 50 changes and 50 conflicts, with the totals, and shows neither the values of hidden attributes nor those of lists.

### Recovery and portability

- Isolate careers. Store the career and the command together after every accepted command. Keep independent manual saves and three rotating autosaves per career. Loading an older save continues the same career from that point, after turning the present into an autosave. Keep the initial world and every accepted command, so that a career can be replayed. Save before and after matches and at important stops. A match left halfway keeps the plan of its kickoff, the changes of the manager and the moment being watched, every minute and at every change. Going on plays it again from the kickoff, which gives the same match with all its pictures. In another version of the engine it starts over, because the same commands could tell another story.
- Commit the revision and active pointer atomically. After interruption, recover the latest valid revision, disclose any rollback and keep the damaged one. The state from before a migration also stays, and the user can load or export it. If space runs out, preserve the previous save and offer export and selective cleanup. Apart from the rotation of autosaves, the game never deletes anything by itself. Web Locks give each career one writer. Opening a career waits up to 2 seconds for a page that is closing, such as after a reload. Another tab opens it read-only, never takes over an active writer, and can try again once that tab closes.
- Export .mister as a self-contained ZIP with manifest, initial world, one save, its commands, engine, database and pack versions, assets and a SHA-256 of each file. The career carries its competitions with every rule version, and each edition a copy of the one it uses. The hashes reveal damage, not deliberate changes, so validate everything on import. Restore as a new career. Test in a profile without installed packs.
- Migrate a copy, validate it and only then promote it, keeping the original. Clearly reject incompatible future versions. Show estimated storage use, request persistence when available and warn that clearing browser data may erase careers.

## 5. Calendar and competitions

Use timestamps and competition time zones. Model seasons by start and end dates, including August–May. Order the queue by time, priority and ID. At equal times, process eligibility changes before lineup selection and finish simultaneous matches before calculating standings and qualification. Stop for required decisions, fixtures, deadlines, major injuries or selected events. Holidays honor return conditions.

- Continue sends one AdvanceDay command per day until something stops the game, so that stopping or closing the game never loses more than the day under way. A day goes to 9:00 of the next date where the manager works. An event that stops leaves the clock at its own moment, after everything simultaneous has happened. The game pauses while hidden.
- A notice stops the game, except on holiday. A required decision always does. A holiday lasts until a date at most one year ahead. National public holidays arrive with the local calendars. Each stop makes an autosave. Stopping by hand does not, because the day is already stored.
- Every year has four notices: contracts that end in the year on July 1 and December 1, contracts renewed or ended on December 31 and the new year on January 1. News of a negotiation of the club also stops the game, except on holiday.
- Messages store a type and the people involved, and the interface writes the text. The 200 most recent stay.
- The simulation has its own table of time zones, for Brazil only and without daylight saving. Packs with another zone are refused. A career that already holds one uses the time of Brasília.

### Declarative regulations

Each version defines effective dates, entries, stages, transitions, dates, priorities, squad restrictions, discipline, substitutions, prizes and outputs. Resolve the applicable version when an edition begins. Future changes preserve earlier results. Implement typed operators in code with JSON parameters. Never execute pack code or branch on country names.

The league of the careers from before phase 13, which the game calls Liga Nacional and which they go on with, its club IDs filled in by the generator:

```json
{
  "competitionId": "DEMO-LIGA",
  "version": 1,
  "fromSeason": 2027,
  "seasonStart": "01-01",
  "timeZone": "America/Sao_Paulo",
  "stages": [{
    "id": "liga",
    "type": "roundRobin",
    "clubs": 20,
    "berths": [{ "from": "list", "clubIds": ["BRA-CLUB-0001", "…"] }],
    "legs": 2,
    "points": { "win": 3, "draw": 1, "loss": 0 },
    "tieBreakers": ["wins", "goalDifference", "goalsScored", "headToHead", "drawLots"],
    "calendar": {
      "from": "03-08",
      "until": "12-19",
      "slots": [
        { "weekday": "saturday", "time": "16:00" },
        { "weekday": "saturday", "time": "18:30" },
        { "weekday": "saturday", "time": "21:00" },
        { "weekday": "sunday", "time": "16:00" },
        { "weekday": "sunday", "time": "18:30" }
      ],
      "lastMatchday": { "weekday": "sunday", "time": "16:00" },
      "spareSlots": [{ "weekday": "wednesday", "time": "19:30" }],
      "minRestHours": 66,
      "attempts": 60
    }
  }],
  "outputs": [{ "stageId": "liga", "first": 1, "last": 1, "award": "champion" }]
}
```

The rules in code today, in packages/competitions:

- **Format.** An edition has stages, each of 2 to 128 clubs: a round robin of up to 8 legs, or ties of two legs. Any other format is refused. A stage starts as soon as the ones it takes clubs from have ended.
- **Groups.** A round robin can have groups of the same size, by position among its clubs or by neighborhood: clubs follow an order of regions, and each group takes the next ones. Places count inside each group.
- **Ties.** The regulation pairs numbered clubs, by the order of their berths or by everything they did in the edition. It says who plays the second leg at home, the first of the pair or the best campaign, and what settles a level tie: kicks, or the host of the second leg. There is no extra time and away goals are not worth more. Goals of a shootout count neither in the score nor for the scorers.
- **Berths.** A stage takes clubs from a list, from the final order of a stage of the season before, in any competition and without who left for another division, or from another stage of the edition. Berths are in order of priority. A club with two of them keeps the first, and the next club in the same standings takes the other when the berth allows it. A berth left without a club stops the edition and is reported.
- **Order of matches.** Clubs are drawn with the seed. Each leg repeats the order of the first, with home and away exchanged in the even ones. No club has more than two matches in a row at home or away, except with four clubs in two or more legs, where it can be three.
- **Ties.** Points come first. Clubs still tied go on to the next criterion and never back to an earlier one. Head to head counts points and then goal difference, only in matches among the clubs still tied, and a regulation can skip it for more than two. Fewer red and then fewer yellow cards can also decide. Lots are drawn once per edition and always come last.
- **Dates.** One matchday a week, in the time zone of the competition, with the matches spread over the moments of the regulation and the last matchday all at once. A regulation can have breaks, spread the free weeks, and use the middle of some weeks when weekends are not enough. The old league runs from March 13 to November 28, 2027. Its dates are fictional.
- **Limits.** 66 hours from the planned end of a match, two hours after kickoff, to the next kickoff of the same club, and one match per stadium per day. A match that does not fit goes to the next free moment, up to a number of attempts and the last day of the stage. An impossible calendar returns no match at all and lists each one that did not fit, with the rule in the way. The 66 hours come from article 25 of the [2022 general regulations of the CBF](https://fpfpara.com.br/images/blog/RGC%202022.pdf). In 2026 the CBF [announced a manual](https://www.cbf.com.br/a-cbf/noticias/noticias-institucionais/a/cbf-divulga-manual-de-competicoes-documento-que-substituira-o-regulamento-geral-das-competicoes) to replace them, and its number was not checked.

How competitions run in a career:

- **Editions.** New ones start every January 1, with new draws from the seed of the career. Careers that started before phase 13 go on with their single league of 20 clubs. The others have the five divisions below, and every club is in exactly one of them. A career that is already past the first match of the year waits for the next one, because results are never invented. The competition is frozen when the career starts, and packs cannot change it yet. A club added by a pack does not play in it.
- **Impossible calendar.** When packs leave no date for every match, the career goes on without that edition, and a message explains it.
- **Results.** All the matches that end at the same moment, two hours after kickoff, get their scores in one event. A score never changes. After the last match of a stage its final order is written once, and after the last one of the edition its champion. Neither is ever computed again. When an edition without the club of the manager closes, it forgets who scored and was booked in each match, and keeps every score, final order, champion and the numbers of each player. Phase 23 decides what else to compact.
- **Stops.** The game stops at the kickoff of each match of the manager's club and does not advance until it is played. On holiday the assistant picks the team for the tactic in use, and the match is played without stopping. The end of the competition of the club is a message. The other divisions close without one.
- **The manager's match.** `StartMatch` keeps the plan, and `PlayMatch` carries every change with its moment. `PlayMatch` alone is the instant result. Both play the match in the full engine from the kickoff, so the same changes give the same score. The command leaves the clock two hours after kickoff, with everything that happened until then. With the assistant off, an injury of the manager's team stops the instant result too.
- **The others.** They play in the reduced engine. The ones that kick off together are shown minute by minute beside the manager's match, with the table they make. In groups, only the ones of the same group.
- **Lineups.** A suspended player, an empty place or a full bench keeps the match from starting. The assistant can replace only who cannot play. A squad with fewer than eleven available goes on with the ones it has. With fewer than seven, before or during the match, the other club wins 3–0, or keeps its score when the lead is larger. If neither can play, it ends 0–0. The regulation has the number of goals.
- **Cards.** Every third yellow card and every expulsion suspend for one match of the same edition. Two yellow cards in a match are one expulsion, and do not count for the series. The regulation has the number of cards. A stage can clear the yellow cards from before it. Nothing goes on to the next edition.
- **Fitness.** The energy at the end of a match is the fitness of the player, and the next match starts from it. Players of the reduced engine lose what the full one takes on average for the same minutes and stamina. Each night gives back 2 points of 100, up to 3 more with the recovery attribute and a sixteenth of what is missing. A starter loses about 27 in the first division and 34 in the regional league, so at every level a week is enough for most and three days are not. A minor injury leaves a player at 60% at most and a serious one at 25%. They may play. How long an injury lasts comes in phase 16.
- **Records.** Every match keeps its score, goals with author and assist, and cards. The ones of the manager also keep lineups, substitutions, injuries, statistics and the fitness at the end. Each edition counts matches, goals, assists and cards by player. A season of the five divisions adds about 1.4 MB to a career of 7.8 MB, measured in one. Results from before career format 5 have no authors.

The full scope, delivered over the next phases:

- Stages form an acyclic graph within each edition. Support multiple round-robin cycles, byes, groups, four-team pools, table splits, carried points and knockout rounds. Swiss formats and opening and closing tournaments follow in expansion.
- Accept entries by list, prior standings, region, ranking, champion or stage outcome. Draw using pots, seeds and geographical constraints. Provide explicit comparison rules for the best teams across unequal groups.
- Knockouts support single matches, neutral venues, optional away goals and extra time, besides what ties do today. Keep shootout scores separate.
- Ordered tie-breakers may use head-to-head mini-tables, disciplinary records and reproducible draws. Specify whether criteria restart after a partial tie is resolved.
- Outputs grant titles, prizes or places in stages, editions or competitions. Resolve duplicate qualification using configured priorities and replacements. Report the source of any shortfall or excess and stop before committing the transition.
- Reserve windows by priority and check rest, travel, venue, international breaks and postponements. Limit rescheduling attempts and diagnose impossible calendars. A club cannot play simultaneous games.
- Apply registration, age, foreign-player quotas, cards, suspensions, windows, bench limits and substitutions per edition. Show the rule behind every restriction.

### Brazil and expansion

The national divisions, in `packages/generator/src/pyramid.ts`. All the clubs are invented, and the formats follow the real ones as far as they are known. The regulation screen shows the status and the source of each rule.

| Division | Format | Up and down | Status |
|---|---|---|---|
| Série A | 20 clubs, 38 matchdays, January 27 to December 1. In 2027 it stops from June 24 to July 25. | The last four go down. | Format and dates of 2027 announced |
| Série B | 20 clubs, 38 matchdays and playoffs of 3rd × 6th and 4th × 5th, March 20 to November 27. | The first two and the two winners go up. A level tie is for the best campaign. Four go down. | Announced. The rule for level ties comes from the press. |
| Série C 2027 | 24 clubs in a single leg, two groups of four (1, 4, 5, 8 and 2, 3, 6, 7) and a final, April 3 to October 31. | Two of each group go up. Two go down. | Announced. Kicks in the final are an approximation. |
| Série C from 2028 | 28 clubs in two groups of 14, home and away, then the same second stage with four of each group. | Four go up. The last three of each group go down. | 28 clubs, groups and six relegations announced. The rest repeats 2027. |
| Série D | 96 clubs in 16 groups of six, four go on, then ties up to the final, April 3 to September 12. | The four semifinalists and two winners of playoffs among the ones they beat go up. The last of each group goes down. | Format, bracket, kicks and tie-breakers of the official 2026 regulation, repeated. In the playoffs a level tie is for the best campaign, as its article 21 says. Relegation, groups by neighborhood and the dates of each stage are approximations. |
| Liga Regional | 36 clubs in four groups of nine in 2027, and 32 in groups of eight later, April 1 to August 15. It has no champion. | Five of each group go up in 2027 and four later. | Invented, until the state championships of phase 21 |

- From 2028 on, a season without published rules repeats the last ones known.
- The numbers close every year: the Série C of 2028 has 18 clubs that stay, four from the B and six from the D. The Série D has 74 that stay, two from the C and 20 from the regional league, and from 2029 on six and 16.
- The real places in the Série D come from state championships and rankings, which do not exist yet.
- The manager keeps the job whatever happens, and can start at any of the 196 clubs.

| Reference | Application |
|---|---|
| A and B | Verify promotion, playoffs, dates and tie-breakers for each edition before claiming fidelity. |
| C | The CBF announced 24 participants in 2027, two relegations and three stages. It has 28 in 2028. Test capacity changes between editions. |
| D | The 2026 regression scenario has 96 teams, 16 groups of six, four qualifiers per group and six promotions including playoffs. Validate 2027 separately. |
| Cups | Prioritize the national cup, state competitions, super cup and Northeast regional cup. Then add primary and secondary continental tournaments with neighboring countries in simplified mode. |
| Expansion | Other regional cups, continental super cup, club world tournament, youth competitions, national teams and additional playable countries. |

Record sources, dates, versions, differences and tests per edition. Published competition regulations take precedence over announcements. Label unverified rules as approximations. References accessed 2027-01-02 — [Série D regulation of 2026](https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Brasileiro_Serie_D_2026_2def4ff8f2.pdf), [Série C transition](https://www.cbf.com.br/futebol-brasileiro/noticias/campeonato-brasileiro/campeonato-brasileiro-serie-c/titulo-do-maringa-encerra-ultima-serie-c-com-20-clubes) and [2026 Série D format](https://www.cbf.com.br/futebol-brasileiro/noticias/PaysanduxManaus/827456/com-aumento-nas-cotas-de-participacao-cbf-realiza-conselho-tecnico-da-nova-serie-d).

## 6. Players, tactics and preparation

Show attributes from 1 to 20 and store them as integers from 100 to 2000. Assess players in the context of their roles and squad. Ability is the average of the key attributes of a position, for internal use only, and potential is the highest ability a player can reach. Scouting reduces uncertainty. UI queries must never expose potential or hidden attributes.

| Group | Attributes |
|---|---|
| Technical | Passing, finishing, crossing, dribbling, first touch, heading, marking, tackling, technique, long shots, free kicks, corners, penalties and long passing |
| Mental | Decisions, anticipation, vision, concentration, positioning, off-the-ball movement, teamwork, determination, leadership, courage, composure, creativity, aggression and discipline |
| Physical | Acceleration, pace, stamina, strength, agility, balance, jumping and recovery |
| Goalkeeping | Reflexes, handling, rushing out, one-on-ones, aerial ability, communication, distribution and positioning |
| Hidden | Potential, professionalism, ambition, consistency, adaptability, loyalty, injury proneness, pressure handling, temperament and learning ability |

Editable formations use coordinates normalized by attacking direction. Include 4-4-2, 4-3-3, 4-2-3-1, 3-5-2, 3-4-3, 4-1-4-1 and 5-3-2. Track positional familiarity and role proficiency. Provide sweeper keeper, ball-playing defender, attacking full-back, holding midfielder, deep-lying playmaker, attacking playmaker, box-to-box midfielder, winger, inside forward, target forward and false nine.

Team plans set mentality, tempo, width, defensive line, pressing, marking, passing, attacking direction, transitions, offside trap, time management, freedom and buildup. Roles supply defaults for runs, cover, dribbling, risk, finishing and crossing. Explicit individual instructions override compatible defaults. Regulations take precedence. Show conflicts. Save, import and export plans with interchangeable roles. Assign takers and attacking and defensive set-piece positions.

A career keeps one plan for the team in charge: up to five tactics, the one in use, the lineup and whether the assistant substitutes. A tactic has a formation of eleven slots, team instructions, and a role, individual instructions and set-piece spots in each slot. It names no players, so the lineup stays when the tactic changes, and each player goes to the closest slot. The place of a slot decides its position, and a role that the new position cannot have goes back to standard. The lineup has the starters by slot, a bench of up to 12, the captain and the takers in order. `SetPlan` stores the whole plan. It accepts an incomplete lineup, and no match starts until it is ready. The screen says each reason: no goalkeeper, empty slots, too many on the bench, a suspended player or one who left the squad. Quotas and injuries add their reasons in phases 13 and 16. Careers from before format 4 get a 4-4-2 and the eleven that was being picked for them.

Most instructions have three levels and mentality has five. The middle one changes nothing: a team without instructions plays exactly the matches of the lab before they existed. The instructions of a player take the lead over those of the team, and the screen warns when they disagree. Familiarity with a position comes from the data. Role proficiency has three levels, from the average of four visible attributes. Neither shows a number, and training changes them in phase 16.

A tactic file is JSON with the format `mister-tactic`, version 1, up to 64 KB, and the extension `.mister-tactic`. It is validated as a whole, and a refused file changes nothing.

Plan weekly physical, technical and tactical work, recovery, preseason and individual goals. Allow partial or full delegation. Load and rest affect fatigue and injury risk. Minutes, age, competition level, staff and facilities influence growth within dynamic potential limits. Generate original youth players by region and investment. Retain retired players' history.

## 7. Match engine and presentation

Measure the configurable pitch in meters. Agents have position, orientation, velocity, acceleration, intent and energy. Track ball trajectory in three dimensions, possession and last touch. Match states include preparation, live play, stoppage, restart, half-time, extra time, shootout and completion.

1. Apply valid commands and observe the pitch every 50 ms of simulated time. Reassess agents 2–5 times per simulated second and team shape on events. Every player looks at the pitch four times per second. A whole match takes about one second on a mid-range phone.
2. Generate legal actions. Off the ball, seek space, offer passing lanes, press, cover or recover shape. On the ball, evaluate passing, carrying, dribbling, shooting, crossing, shielding and waiting.
3. Score options by progress, scoring chance, turnover risk, pressure, instructions, attributes and fatigue. Separate decision quality from execution accuracy. The lab can list the factors of every decision of a match.
4. Resolve simultaneous intentions, movement, trajectories, challenges, interceptions, saves and rebounds. Officiating handles offside, advantage, fouls, cards, injuries, balls out of play, goals, added time and restarts.
5. Emit events with sequence, time, actors, location and outcome. Derive commentary, statistics and visuals from the same stream. Events determine the score. Goals [come from the ball](adr/0002-goals-come-from-the-ball.md) and not from a drawn chance. Each shot carries its expected goals, worked out before the outcome from the distance, the angle, the players in the way and the pressure, and not from who shoots.
6. Apply tactical changes at the next permitted step. Substitutions await legal stoppages. Revalidate limits and windows on execution. Pause freezes the clock. Stop at mandatory decisions unless delegated.

The engine in packages/match-engine receives players, lineups with coordinates, rules and a seed, and knows nothing about clubs or careers. `advanceMatch` plays any number of steps, returns the events and stops at every interval. Its state is plain data that can be saved at any step and resumed with the same events to the end. Trajectories are read from the state between calls and never stored. In a stoppage the ball keeps rolling, into the net after a goal, and is back in place three seconds before the restart. The manager's team plays the tactic in use. The others play 4-4-2 with their best available players, a bench of 12 and no instructions. A tired player loses the place to one of a similar level. It stays so until their managers decide in phase 17.

A change during a match goes back to the moment being watched. The Worker keeps the state of every minute, plays again from the closest one to that step, applies the change and goes on from there. What was seen stays, and what was discarded is never shown. Instructions, roles and places change at the next step. A substitution waits for a stoppage and, when it is asked for during one, happens before the restart. It is checked again then and happens once. An interval uses no window. The goalkeeper cannot leave the goal by a change of places. Changes last for that match only.

The assistant substitutes injured and tired players unless the manager turns that off. Without it, an injury of the manager's team stops the match in every viewing mode, and the injured player leaves at the restart if nobody was chosen. The captain's leadership counts in penalties and in the last ten minutes of a close match.

The default rules follow the [Laws of the Game 2026/27](https://www.theifab.com/laws/latest/the-players/): two halves of 45 minutes, five substitutions in three stoppages plus half-time, one more in extra time, and no match with fewer than seven players in a team. Such a match is abandoned with its score, and the competition decides the consequence. Extra time and a shootout depend on the match. Substitutions without orders replace injured players, tired players and a goalkeeper who was sent off. Consistency, pressure handling, temperament and injury proneness influence a match and never appear in its events.

These are approximations: added time is estimated from goals, cards, injuries and substitutions, every foul outside the box gives a direct free kick, an injured player always leaves, and there is no handball, video review, concussion substitution or time limit for restarts. Weather and referees do not vary.

In the last half hour a team that is losing moves four meters up and one that is winning moves back, on top of its instructions. It stays until rivals change their tactics in phase 17.

Run the full engine for the user's match including instant results, reduced simulation for other active games and statistical simulation in passive leagues. Share strength factors and calibrate distributions. `playReduced` plays attack by attack and tells who shot, scored, assisted, was booked, got injured or came on, in each minute. It has no ball and no places, so possession, passes, corners, fouls, offsides and expected goals are not available. `playStatistical` needs only the strength of each team and gives only the score. Both know extra time and shootouts. `teamStrength` is an attack and a defense taken from the lineup, and `goalRate` turns them into the average goals measured in the full engine. Tired players make a team weaker in both engines. Identical commands and automatic decisions must produce the same result across viewing modes. The Worker plays the match one minute at a time and sends the page its events and the positions of each step. The page keeps them only while the match is open, about 17 MB, and chooses what to show. Highlights and replays read that footage, so they cannot change the match.

Three.js interpolates samples at 30 or 60 FPS. Start with sideline and overhead cameras. Use original low-poly players with numbers, colors, skin tones, hair and running, shooting and saving animations. Provide a lightweight stadium, instancing, optional shadows and tactical markers. Offer full matches, extended highlights, key highlights, goals, text and instant results. Speeds are 1×, 2×, 4×, 8× and 16×. On graphics context loss continue in text and allow scene restoration. Every highlight starts 10 seconds before its event and ends 5 seconds after it. Extended highlights have goals, shots, woodwork, cards and injuries. Key highlights have goals, woodwork, penalties, red cards and shots with at least 0.10 expected goals. Between highlights the clock runs fast with the commentary. Each goal is replayed in slow motion, and the last 15 seconds can be shown again. The match stops at every interval and when the page is hidden, and only goes on when the manager asks. Quality is automatic, which drops shadows and resolution while the device stays below 40 FPS, high, or battery saver at 30 FPS without shadows.

An exhibition match is the manager's club against any other, home or away, with the squads as they are today. It changes nothing in the career and is lost when the manager leaves. Shirt numbers exist only in that match. Skin and hair come from the ID of the player, never from a nationality. Optional ambient audio and extra cameras follow later.

## 8. Management, AI and career

- **Market.** Search, filters, scouting, comparisons, shortlists and recommendations. Value reflects age, ability, potential estimate, contract, performance, reputation, demand and financial needs. Support purchases, sales, free agents, pre-contracts, trials, swaps and loans with optional or mandatory purchases.
- **Market today.** What phase 14 has so far. Loans, swaps, trials and pre-contracts come in its second part.
  - *Value.* Comes from level, age, potential, contract, matches and the reputation of the club, and is shown rounded. Potential is never shown as a number: the assistant writes about it. Up to three players are compared.
  - *Offers.* The other side answers in 1 to 3 days. What waits for an answer expires after 7 days. After three rounds without an agreement, nobody talks about that player for 30 days. Payment is at once. An offer reserves its amount and, with the player, the signing fee and the wage. It gives them back when it ends in any way. Everything is checked again on the day of the move.
  - *Money.* The transfer budget is half of the cash. The wage ceiling is 15% over the payroll at the start of the year.
  - *Terms.* Wage, up to 5 years counted from today even in a renewal, signing fee, role in the squad and release clause. A club that pays the clause needs only the player. Promises about the role are recorded, and phase 19 makes them count.
  - *Squads.* From 18 to 50 players, 2 of them goalkeepers, counting who is about to leave or arrive. A player can be let go for the wages until the end of the contract, 12 at most.
  - *Other clubs.* They answer, make offers for the players of the user and complete their squads with free players. They do not trade with each other before phase 17. None sells a player it cannot replace. At the end of the year they renew most contracts and let some veterans go.
  - *End of a contract.* Who was not renewed leaves for free on December 31. The assistant can renew for the user. It always does on holiday, when it also refuses offers, except a paid clause.
  - *Older careers.* They get the same market. The assistant starts renewing in them, as before, and the clause of a contract without one is 2.5 times the value. New careers start with about 200 free players.
- **Windows and registration.** January 4 to March 2 and July 19 to September 10. Agreements can be made at any time and wait for the window. Registration is automatic, and the player can play on the next day. A player plays for two clubs at most in a season, over all national divisions, and has up to three registrations. The sources are the [registration regulation of 2026](https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/Regulamento_Geral_de_Registros_459284e83c.pdf) (articles 53 and 75), the [Série A regulation of 2027](https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Brasileiro_Serie_A_2027_bf53ea2cb5.pdf) (articles 10 and 12) and [Law 14.597](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2023/lei/l14597.htm) (article 86, contracts of 3 months to 5 years). No edition of 2027 of the first one was found. Approximations: the windows apply to every division, while the regulation names only A, B and C; a free player can sign at any time, while the real rule asks for a contract that ended before the last window closed; the next-day rule was checked only for Série A. References accessed 2027-01-02.
- **Negotiations.** States include offer, counteroffer, club agreement, personal agreement, awaiting window, completed, rejected, expired and canceled. Reserve funds without double charging. Revalidate at completion. Release funds on withdrawal. Record installments, bonuses, sell-on clauses, buybacks and wage sharing.
- **Contracts.** Term, wages, signing fees, commissions, bonuses, raises, promotion, relegation, release clauses, automatic renewal, squad status and promises. Agents and players have priorities and limited patience.
- **Finances.** Maintain a club ledger with unique transaction sources, dates, currencies and integer amounts in minor units. Start with BRL. Record each exchange rate. Separate cash, commitments, wage budget and transfer funds. Track supporter, media, sponsorship, prize and sale revenue. Expenses include personnel, travel, maintenance, academy, health and debt. Crises can force sales, arrears and applicable sanctions. Inflation is configurable.
- **AI.** Apply the same financial, registration and squad rules as for the user. Clubs evaluate needs and candidates by philosophy, age, ambition and risk. Managers select by role, form, morale, fatigue, opponent and schedule. They react to scores and red cards, change jobs and retire.
- **Facilities and staff.** Rate training, academy, medical and scouting facilities from 1 to 20. The board considers requests. Assistants, coaches, goalkeeping coaches, scouts, analysts, doctors, physiotherapists and directors have contracts, skills and delegable duties.
- **Career.** Goals, derbies, finances, youth, squad relations and supporters affect confidence. Conversations, interviews, half-time talks and promises use local contextual options. After dismissal, keep the world running and offer suitable jobs. League reputations evolve with continental results, squads and finances.

## 9. Interface, PWA and quality

Support portrait from 320 px wide, landscape, tablet and desktop. Use navy, green, light and dark themes and contrasting club colors. Use translation keys for Brazilian Portuguese from the start, followed by English. Mobile navigation includes Home, Squad, Tactics, Calendar and More. Keep Continue accessible without covering content. Below 1024 px wide the navigation is at the bottom, and above it is a sidebar. The header shows the club and the date. Search, filters and sorting of a squad live in the address, so that going back keeps them. The game opens the last career used in that browser. The approved layouts of phase 4 show a club without a badge as a shield in its two colors with the first three letters of its name, and a player without a photo as initials.

Tables support priority columns, a pinned first column, local scrolling, sorting, filters, saved views and optional cards. Every drag action also works through selection and touch or keyboard. Target 44 px touch areas, visible focus, text scaling, reduced motion and cues beyond color. During matches provide collapsible bottom panels, optional full screen and battery saver.

Add Home, messages, manager, squad, profiles, comparisons, tactics, training, calendar, match, competitions, market, scouting, contracts, finances, board, staff, academy, history, world, settings, saves and packs as their phases arrive.

The game is at <https://mister.allisson.dev>, on Cloudflare Pages, which publishes `main` after every merge and nothing from other branches. `apps/web/public/_headers` keeps Cloudflare from injecting scripts. Deploy static files over HTTPS at the domain root, on a host that serves index.html for unknown paths, with a manifest, icons and Workbox via vite-plugin-pwa. Cache the shell, routes, Worker, database and essential local assets before showing offline readiness. Keep versioned caches separate from saves. Announce an update and never reload by itself. It activates when the user accepts, or the next time the game opens. The browser can take a while to change after the user accepts. Until then the game says so and stays usable. It then stores every pending call, closes the career and reloads. A career needs no extra backup, because each command is already stored and a migration keeps the original. Pause when hidden. Nothing else needs saving then. Resume from the latest consistent revision even after process termination.

| Indicator | Initial target |
|---|---|
| Navigation and profile opening | 200 ms and 150 ms respectively |
| Advancing a normal day and a busy day | 1 s and 5 s respectively |
| Career recovery | Up to 5 s |
| Moving scene | 30 FPS mobile and 60 FPS desktop |

Measure p95 latency over at least 30 runs, recording device, browser, database size and version. Separate cold and warm starts. Measure FPS in a repeatable sequence. Test Android, installed and browser-based iOS, and desktop. These targets await validation.

## 10. History, validation and evolution

Preserve champions, final tables, results, records, titles, promotions, relegations, managers, transfers and annual player summaries. Keep recent detail under a configurable retention policy, temporary replays and explicit favorites. Avoid storing full trajectories for every game by default.

Generate possession, shots, shots on target, xG based on chance features before the outcome, passing, tackles, interceptions, crosses, set pieces, cards, saves, distances and maps. Identify unavailable statistics in simplified simulations. Reconcile aggregates with events.

Use Vitest for rules and invariants, Testing Library for components and Playwright for user journeys and offline behavior. A headless lab compares thousands of games with paired seeds, varying home advantage, strength and one instruction at a time. Measure goals, draws, upsets, cards, injuries, conversion, pressing and width. Establish reference ranges before tuning.

`pnpm lab` plays 1,010 matches between the clubs of the demo league in four threads. The scenarios are the whole league, neutral ground, the five strongest clubs against the five weakest, and the 4-4-2 against itself, the 4-3-3, the 5-3-2, a wide and a narrow team and a high and a deep defense. Except in the league, every pair plays at both venues, and the tactical scenarios share their seeds, so that only the formation tells them apart. Roles and instructions join them in phase 11. `--scenario` plays one of them, `--match league:12` lists the events and decisions of one match, `--output` writes the numbers of every match and `--quick` leaves the full engine out.

The results are compared with a baseline kept in `packages/testing`. The lab fails and names the scenario, the metric or the match when an average of the league is outside its range, when an average is more than four standard errors from the baseline, when a quick engine is too far from the full one, or when any event of a match changed. CI repeats six of the matches. These ranges were set before the calibration. Results follow the Brazilian Série A from 2022 to 2026 (1,900 matches) and the rest follows the five largest European leagues from 2023 to 2026 (5,256 matches), both from [football-data.co.uk](https://www.football-data.co.uk/) accessed 2027-01-01.

| Average of a league match | Range | Brazil | Europe |
|---|---|---|---|
| Goals | 2.3 to 2.8 | 2.50 | 2.83 |
| Home wins, draws and away wins | 44 to 51%, 23 to 29% and 23 to 30% | 47.5%, 26.6% and 25.9% | 43.0%, 25.6% and 31.4% |
| Shots and shots on target | 22 to 28 and 7.5 to 10 | | 25.3 and 8.8 |
| Corners | 8 to 11 | | 9.7 |
| Fouls | 21 to 27 | | 23.6 |
| Yellow and red cards | 3.5 to 5 and 0.1 to 0.3 | | 4.1 and 0.19 |

The ranges of offsides (2 to 6), throw-ins (28 to 50), passes (750 to 1,250), passes completed (70 to 88%), penalties (0.15 to 0.45) and minutes with the ball in play (50 to 65) are approximations without a source. In the scenarios without tactics, the quick engines can be up to 0.3 goals per team, 8 points of wins, draws or losses, 3 shots, 1.5 shots on target, 0.6 yellow cards, 0.15 red cards, 0.3 injuries and one substitution away from the full one.

Run 10, 30, 50 and 100 seasons and monitor qualification slots, population, wages, cash, strength and save size.

The visual editor, other countries, national teams, optional cloud sync and challenges follow the national release. Multiplayer and monetization require future decisions. The roadmap defines deliverables and acceptance criteria. Record scope changes in both documents.
