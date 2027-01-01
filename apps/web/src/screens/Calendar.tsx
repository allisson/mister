import type { CalendarItem } from "@mister/simulation";
import { Button, Dialog, Icon, List, TextField, useTranslation } from "@mister/ui";
import { useState } from "react";
import { dayOfMonth, daysAfter, localDate, monthName, weekday } from "../format";
import { useAnswer, useCareer, useGame } from "../game/GameProvider";
import { Loading, Screen, Section, useToday } from "./shared";

type Event = "careerStart" | "contractsEnding" | "contractsRenewed" | "newYear";

export function Calendar() {
  const { t } = useTranslation();
  const { timeZone, readOnly } = useCareer();
  const { progress } = useGame();
  const { today } = useToday();
  const items = useAnswer((game) => game.calendar());
  const [isLeaving, setLeaving] = useState(false);
  if (!items) return <Loading />;

  const months = Map.groupBy(items, ({ at }) => localDate(at, timeZone).slice(0, 7));
  const detail = ({ type, count }: CalendarItem) =>
    type === "contractsEnding"
      ? t("message.summary.contractsEnding", { count })
      : type === "contractsRenewed" && t("calendar.renewal");
  return (
    <Screen
      title={t("nav.calendar")}
      heading={
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{t("nav.calendar")}</h1>
          {!readOnly && !progress && (
            <Button look="line" size="sm" onClick={() => setLeaving(true)}>
              <Icon name="holiday" className="size-4.5" />
              {t("holiday.title")}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex max-w-3xl flex-col gap-4">
        {[...months.values()].map((month) => (
          <Section key={month[0]?.at} title={monthName(month[0]?.at ?? 0, timeZone)}>
            <List>
              {month.map((item) => (
                <li key={`${item.at} ${item.type}`} className="flex items-center gap-3 py-3">
                  <p className="w-11 shrink-0 text-center">
                    <span className="block text-xl leading-tight font-bold">
                      {dayOfMonth(item.at, timeZone)}
                    </span>
                    <span className="block text-sm text-muted">{weekday(item.at, timeZone)}</span>
                  </p>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{t(`calendar.event.${item.type as Event}`)}</p>
                    {detail(item) && <p className="text-sm text-muted">{detail(item)}</p>}
                  </div>
                  {localDate(item.at, timeZone) === today && (
                    <p className="text-sm font-bold text-accent">{t("calendar.today")}</p>
                  )}
                </li>
              ))}
            </List>
          </Section>
        ))}
      </div>
      {isLeaving && <HolidayDialog today={today} onClose={() => setLeaving(false)} />}
    </Screen>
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
