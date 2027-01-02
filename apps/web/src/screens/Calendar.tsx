import type { CalendarItem, MatchView } from "@mister/simulation";
import { Button, Dialog, Icon, List, TextField, useMarketText, useTranslation } from "@mister/ui";
import { useState } from "react";
import { Link } from "react-router";
import {
  dayOfMonth,
  daysAfter,
  localDate,
  monthName,
  shortName,
  timeOfDay,
  weekday,
} from "../format";
import { useAnswer, useCareer, useGame } from "../game/GameProvider";
import { matchPath, Score, useOpponent, useOutcome } from "./Competition";
import { matchDayPath } from "./season/paths";
import { useMatchdayName } from "./season/stages";
import { ClubCrest, Loading, Screen, Section, useToday } from "./shared";

type Event =
  | "careerStart"
  | "contractsEnding"
  | "contractsRenewed"
  | "newYear"
  | "leagueEnded"
  | "leagueNotHeld"
  | "suspended";

export function Calendar() {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { timeZone, readOnly, match } = useCareer();
  const { progress } = useGame();
  const { today } = useToday();
  const items = useAnswer((game) => game.calendar());
  const [isLeaving, setLeaving] = useState(false);
  const [isPastShown, setPastShown] = useState(false);
  if (!items) return <Loading />;

  const months = Map.groupBy(items, ({ at }) => localDate(at, timeZone).slice(0, 7));
  const hidden = isPastShown ? [] : [...months.keys()].filter((month) => month < today.slice(0, 7));
  const detail = ({ type, count }: CalendarItem) =>
    type === "contractsEnding" && t("message.summary.contractsEnding", { count });
  const marketEvents = ["windowOpens", "windowCloses", "contractsEnded"] as const;
  const nameOf = (type: string) => {
    const event = marketEvents.find((known) => known === type);
    return event ? tm(`event.${event}`) : t(`calendar.event.${type as Event}`);
  };
  return (
    <Screen
      title={t("nav.calendar")}
      heading={
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{t("nav.calendar")}</h1>
          {!readOnly && !progress && !match && (
            <Button look="line" size="sm" onClick={() => setLeaving(true)}>
              <Icon name="holiday" className="size-4.5" />
              {t("holiday.title")}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex max-w-3xl flex-col gap-4">
        {hidden.length > 0 && (
          <Button look="text" size="sm" className="self-start" onClick={() => setPastShown(true)}>
            {t("calendar.showPast")}
          </Button>
        )}
        {[...months].map(([key, month]) =>
          hidden.includes(key) ? null : (
            <Section key={key} title={monthName(month[0]?.at ?? 0, timeZone)}>
              <List>
                {month.map((item) => (
                  <li key={`${item.at} ${item.type}`}>
                    {item.match ? (
                      <MatchRow match={item.match} />
                    ) : (
                      <div className="flex items-center gap-3 py-3">
                        <Day at={item.at} />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold">{nameOf(item.type)}</p>
                          {detail(item) && <p className="text-sm text-muted">{detail(item)}</p>}
                        </div>
                        {localDate(item.at, timeZone) === today && (
                          <p className="text-sm font-bold text-accent">{t("calendar.today")}</p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </List>
            </Section>
          ),
        )}
      </div>
      {isLeaving && <HolidayDialog today={today} onClose={() => setLeaving(false)} />}
    </Screen>
  );
}

function Day({ at }: { at: number }) {
  const { timeZone } = useCareer();
  return (
    <span className="w-11 shrink-0 text-center">
      <span className="block text-xl leading-tight font-bold">{dayOfMonth(at, timeZone)}</span>
      <span className="block text-sm text-muted">{weekday(at, timeZone)}</span>
    </span>
  );
}

function MatchRow({ match }: { match: MatchView }) {
  const { t } = useTranslation();
  const { timeZone, clock } = useCareer();
  const isNow = !match.score && match.kickoff <= clock;
  const outcomeOf = useOutcome();
  const nameOf = useMatchdayName();
  const { isHome, opponent } = useOpponent()(match);
  return (
    <Link to={isNow ? matchDayPath : matchPath(match)} className="flex items-center gap-3 py-2.5">
      <Day at={match.kickoff} />
      <ClubCrest club={opponent} className="h-8" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold wrap-anywhere">{shortName(opponent.name)}</span>
        <span className="block text-sm text-muted">
          {[t(isHome ? "match.home" : "match.away"), nameOf(match)].join(" · ")}
        </span>
      </span>
      <span className="shrink-0 text-right text-muted tabular-nums">
        {match.score ? (
          <>
            <span className="block text-lg text-ink">
              <Score score={match.score} />
            </span>
            <span className="block text-sm">{outcomeOf(match)}</span>
          </>
        ) : (
          timeOfDay(match.kickoff, timeZone)
        )}
      </span>
    </Link>
  );
}

function HolidayDialog({ today, onClose }: { today: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { startAdvance } = useGame();
  const [until, setUntil] = useState("");
  const [first, last] = [daysAfter(today, 1), daysAfter(today, 365)];
  return (
    <Dialog title={t("holiday.title")} onClose={onClose}>
      <p>{t("holiday.body")}</p>
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
          startAdvance(until);
        }}
      >
        <TextField
          type="date"
          label={t("holiday.until")}
          hint={t("holiday.limit")}
          value={until}
          min={first}
          max={last}
          required
          onChange={({ target }) => setUntil(target.value)}
        />
        <p className="text-muted">{t("holiday.early")}</p>
        <div className="flex gap-2.5">
          <Button look="line" className="flex-1" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button type="submit" className="flex-1" disabled={until < first || until > last}>
            {t("holiday.go")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
