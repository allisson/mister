import {
  calendarDateSchema,
  dayNumber,
  type EntityId,
  type Instant,
  localDay,
  localInstant,
  type RandomState,
  type Regulation,
  type Slot,
  type Stage,
  weekdays,
} from "@mister/core";
import { shuffled } from "./draw";
import type { Pairing } from "./round-robin";

type ClubId = EntityId<"club">;
type StadiumId = EntityId<"stadium">;

/** A match that holds its clubs and its stadium, in any competition. */
export type Booking = {
  homeId: ClubId;
  awayId: ClubId;
  stadiumId: StadiumId;
  kickoff: Instant;
};
export type ScheduledMatch = Pairing & Booking;

export type CalendarProblem =
  /** `weeks` also counts the ones in the middle of a week. */
  | { reason: "seasonTooShort"; matchdays: number; weeks: number }
  | {
      reason: "noFreeMoment";
      match: Pairing;
      /** Moments that were too close to another match of one of the clubs. */
      rest: number;
      /** Moments when the stadium already had a match on that day. */
      stadium: number;
    };

export type StageSchedule =
  { ok: true; matches: ScheduledMatch[] } | { ok: false; problems: CalendarProblem[] };

/** The rules of one stage in one season. */
export type StageSeason = {
  stage: Stage;
  regulation: Pick<Regulation, "seasonStart" | "timeZone">;
  /** The year the season starts. */
  season: number;
};

/** Every week of the stage, with the moments its rules allow. */
function stageWeeks({ stage: { calendar }, regulation, season }: StageSeason) {
  const { seasonStart, timeZone } = regulation;
  const dayOf = (monthDay: string) =>
    dayNumber(
      calendarDateSchema.parse(`${monthDay < seasonStart ? season + 1 : season}-${monthDay}`),
    );
  const from = dayOf(calendar.from);
  const until = dayOf(calendar.until);
  // Day 0 was a Thursday.
  const daysUntil = (day: number, { weekday }: Slot) =>
    (((weekdays.indexOf(weekday) - day - 4) % 7) + 7) % 7;
  const [firstSlot] = calendar.slots;
  const firstDay = firstSlot ? from + daysUntil(from, firstSlot) : from;

  const moment = (week: number, slot: Slot) => {
    const start = firstDay + (week - 1) * 7;
    return localInstant(start + daysUntil(start, slot), slot.time, timeZone);
  };
  const breaks = (calendar.breaks ?? []).map((pause) => [dayOf(pause.from), dayOf(pause.until)]);
  const allowed = (instant: Instant) => {
    const day = localDay(instant, timeZone);
    return (
      from <= day &&
      day <= until &&
      !breaks.some(([first = 0, last = 0]) => first <= day && day <= last)
    );
  };
  /** All the moments of the stage after `after`, in order. */
  const momentsAfter = (after: Instant) => {
    const moments = new Set<Instant>();
    for (let week = 1; firstDay + (week - 1) * 7 <= until; week++) {
      for (const slot of [...calendar.slots, ...calendar.spareSlots]) {
        const instant = moment(week, slot);
        if (instant > after && allowed(instant)) moments.add(instant);
      }
    }
    return [...moments].sort((a, b) => a - b);
  };
  /** The moments of each matchday, or how many matchdays fit when they are not enough. */
  const matchdays = (count: number): Instant[][] | number => {
    const { midweek = [], slots, lastMatchday, spread } = calendar;
    const all: number[] = [];
    for (let week = 0; firstDay + (week - 1) * 7 <= until; week++) all.push(week);
    const fits = (week: number, slots: readonly Slot[]) =>
      slots.every((slot) => allowed(moment(week, slot)));
    const weeks = all.filter((week) => {
      return week > 0 && fits(week, breaks.length > 0 ? [...slots, lastMatchday] : [lastMatchday]);
    });
    const spare = all.filter((week) => midweek.length > 0 && fits(week, midweek));
    const extra = Math.max(0, count - weeks.length);
    if (extra > spare.length) return weeks.length + spare.length;
    const used =
      spread && count > 1 && extra === 0
        ? Array.from(
            { length: count },
            (_, index) => weeks[Math.round((index * (weeks.length - 1)) / (count - 1))] as number,
          )
        : weeks.slice(0, count);
    const rounds = used.map((week) => ({ week, slots, last: lastMatchday }));
    for (let index = 0; index < extra; index++) {
      const week = spare[Math.floor(((2 * index + 1) * spare.length) / (2 * extra))] as number;
      rounds.push({ week, slots: midweek, last: midweek[0] as Slot });
    }
    return rounds
      .sort((a, b) => moment(a.week, a.last) - moment(b.week, b.last))
      .map(({ week, slots, last }, index) =>
        (index === count - 1 ? [last] : slots).map((slot) => moment(week, slot)),
      );
  };
  return { momentsAfter, matchdays };
}

const hour = 3_600_000;
/** From kickoff to the planned end. A club is busy for that long even without any rest. */
export const matchLength = 2 * hour;

/** What already holds the clubs and the stadiums. */
function createOccupancy(bookings: readonly Booking[], minRestHours: number, timeZone: string) {
  const kickoffs = new Map<ClubId, Instant[]>();
  const stadiumDays = new Set<string>();
  const dayOf = (stadiumId: StadiumId, kickoff: Instant) =>
    `${stadiumId} ${localDay(kickoff, timeZone)}`;

  function add({ homeId, awayId, stadiumId, kickoff }: Booking) {
    for (const clubId of [homeId, awayId]) {
      kickoffs.set(clubId, [...(kickoffs.get(clubId) ?? []), kickoff]);
    }
    stadiumDays.add(dayOf(stadiumId, kickoff));
  }
  for (const booking of bookings) add(booking);

  return {
    add,
    conflict({ homeId, awayId, stadiumId, kickoff }: Booking): "rest" | "stadium" | undefined {
      const tooClose = [homeId, awayId].some((clubId) =>
        kickoffs
          .get(clubId)
          ?.some((other) => Math.abs(other - kickoff) < matchLength + minRestHours * hour),
      );
      if (tooClose) return "rest";
      return stadiumDays.has(dayOf(stadiumId, kickoff)) ? "stadium" : undefined;
    },
  };
}

/** The first of `moments` that is free, or how many of them each rule refused. */
function firstFree(
  occupancy: ReturnType<typeof createOccupancy>,
  match: Omit<Booking, "kickoff">,
  moments: readonly Instant[],
): { ok: true; kickoff: Instant } | { ok: false; rest: number; stadium: number } {
  const refused = { rest: 0, stadium: 0 };
  for (const kickoff of moments) {
    const conflict = occupancy.conflict({ ...match, kickoff });
    if (!conflict) return { ok: true, kickoff };
    refused[conflict]++;
  }
  return { ok: false, ...refused };
}

/**
 * Gives every pairing a date. `bookings` are the matches of other stages and competitions, which
 * stay where they are, so schedule the most important competition first. A match that does not fit
 * in its matchday goes to the next free moment. If one fits nowhere, no match is returned.
 */
export function scheduleStage(
  random: RandomState,
  stageSeason: StageSeason,
  pairings: readonly Pairing[],
  stadiumOf: (homeId: ClubId) => StadiumId,
  bookings: readonly Booking[] = [],
): StageSchedule {
  const { calendar } = stageSeason.stage;
  const { momentsAfter, matchdays } = stageWeeks(stageSeason);
  const last = Math.max(0, ...pairings.map(({ matchday }) => matchday));
  const rounds = matchdays(last);
  if (typeof rounds === "number") {
    return { ok: false, problems: [{ reason: "seasonTooShort", matchdays: last, weeks: rounds }] };
  }

  const occupancy = createOccupancy(
    bookings,
    calendar.minRestHours,
    stageSeason.regulation.timeZone,
  );
  const matches: ScheduledMatch[] = [];
  const book = (match: ScheduledMatch) => {
    occupancy.add(match);
    matches.push(match);
  };

  const postponed: { match: Pairing & { stadiumId: StadiumId }; after: Instant }[] = [];
  for (let matchday = 1; matchday <= last; matchday++) {
    const slots = rounds[matchday - 1] as Instant[];
    // Drawn, so that the same clubs do not always play at the same time.
    const drawn = shuffled(
      random,
      pairings.filter((pairing) => pairing.matchday === matchday),
    );
    for (const [index, pairing] of drawn.entries()) {
      const match = { ...pairing, stadiumId: stadiumOf(pairing.homeId) };
      const turn = index % slots.length;
      const free = firstFree(occupancy, match, [...slots.slice(turn), ...slots.slice(0, turn)]);
      if (free.ok) book({ ...match, kickoff: free.kickoff });
      else postponed.push({ match, after: Math.min(...slots) as Instant });
    }
  }

  // Only now, so that a postponed match never moves one that fits in its matchday.
  const problems: CalendarProblem[] = [];
  for (const { match, after } of postponed) {
    const free = firstFree(occupancy, match, momentsAfter(after).slice(0, calendar.attempts));
    if (free.ok) {
      book({ ...match, kickoff: free.kickoff });
      continue;
    }
    const { matchday, homeId, awayId } = match;
    const { rest, stadium } = free;
    problems.push({
      reason: "noFreeMoment",
      match: { matchday, homeId, awayId },
      rest,
      stadium,
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    matches: matches.sort(
      (a, b) => a.kickoff - b.kickoff || a.matchday - b.matchday || (a.homeId < b.homeId ? -1 : 1),
    ),
  };
}

/**
 * Moves one match to the next free moment after `after`. `bookings` are all the others. When there
 * is none, the match keeps its date and the problem says what was in the way.
 */
export function rescheduleMatch(
  stageSeason: StageSeason,
  match: ScheduledMatch,
  after: Instant,
  bookings: readonly Booking[],
): { ok: true; match: ScheduledMatch } | { ok: false; problem: CalendarProblem } {
  const { calendar } = stageSeason.stage;
  const free = firstFree(
    createOccupancy(bookings, calendar.minRestHours, stageSeason.regulation.timeZone),
    match,
    stageWeeks(stageSeason).momentsAfter(after).slice(0, calendar.attempts),
  );
  if (free.ok) return { ok: true, match: { ...match, kickoff: free.kickoff } };
  const { matchday, homeId, awayId } = match;
  const { rest, stadium } = free;
  return {
    ok: false,
    problem: {
      reason: "noFreeMoment",
      match: { matchday, homeId, awayId },
      rest,
      stadium,
    },
  };
}
