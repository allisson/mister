import { Icon, List, usePyramidText, useTranslation } from "@mister/ui";
import { monthDay } from "../../format";
import { useAnswer } from "../../game/GameProvider";
import { Loading, RowLink, Screen, useToday } from "../shared";
import { competitionPath } from "./paths";

/** Every division, from the first to the last. */
export function Competitions() {
  const { t } = useTranslation();
  const tp = usePyramidText();
  const { today } = useToday();
  const season = Number(today.slice(0, 4));
  const competitions = useAnswer((game) => game.competitions(season), String(season));
  return (
    <Screen title={tp("competitions.title")} back={{ to: "/", label: t("nav.home") }}>
      {!competitions && <Loading />}
      {competitions && competitions.length > 1 && (
        <p className="text-muted">{tp("competitions.body")}</p>
      )}
      {competitions && (
        <div className="max-w-3xl">
          <List>
            {competitions.map(({ id, name, clubs, from, until, isOwn }) => (
              <li key={id} className={isOwn ? "-mx-4 bg-info px-4" : ""}>
                <RowLink
                  to={competitionPath(id)}
                  icon={
                    <Icon
                      name="cup"
                      className={`size-6 shrink-0 ${isOwn ? "text-accent" : "text-muted"}`}
                    />
                  }
                  title={name}
                  detail={tp(isOwn ? "competitions.ownDetail" : "competitions.detail", {
                    clubs,
                    from: monthDay(from),
                    until: monthDay(until),
                  })}
                />
              </li>
            ))}
          </List>
        </div>
      )}
    </Screen>
  );
}
