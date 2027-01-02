import { Button, Facts, List, ThemePicker, useSeasonText, useTranslation } from "@mister/ui";
import { useState } from "react";
import { version } from "../../package.json";
import { fileSize } from "../format";
import { useAnswer, useGame } from "../game/GameProvider";
import { install, usePwa } from "../pwa";
import { competitionPath } from "./Competition";
import { historyPath } from "./season/paths";
import { RowLink, Screen, Section } from "./shared";

export function More() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { career } = useGame();
  const league = useAnswer(async (game) => (career ? game.league() : null));
  return (
    <Screen title={t("nav.more")}>
      {career && (
        <List>
          {career.club && (
            <li>
              <RowLink to="/exibicao" title={t("exhibition.title")} detail={t("more.exhibition")} />
            </li>
          )}
          {league && (
            <li>
              <RowLink
                to={competitionPath(league.id)}
                title={league.name}
                detail={t("more.league")}
              />
            </li>
          )}
          <li>
            <RowLink to={historyPath} title={ts("history.title")} detail={ts("history.detail")} />
          </li>
          <li>
            <RowLink to="/clubes" title={t("club.title")} detail={t("more.clubs")} />
          </li>
        </List>
      )}
      <Section title={t("more.career")}>
        <List>
          {career && (
            <li>
              <RowLink to="/salvamentos" title={t("saves.title")} detail={t("more.saves")} />
            </li>
          )}
          <li>
            <RowLink to="/carreiras" title={t("careers.title")} detail={t("more.careers")} />
          </li>
        </List>
      </Section>
      <Section title={t("more.game")}>
        <List>
          <li>
            <RowLink to="/pacotes" title={t("packs.title")} detail={t("more.packs")} />
          </li>
          <li>
            <RowLink to="/configuracoes" title={t("settings.title")} detail={t("more.settings")} />
          </li>
        </List>
      </Section>
    </Screen>
  );
}

export function Settings() {
  const { t } = useTranslation();
  const { offlineReady, installPrompt } = usePwa();
  const [changes, setChanges] = useState(0);
  const space = useAnswer(async (game) => {
    const isPersisted = await navigator.storage?.persisted?.();
    return { ...(await game.usage()), isPersisted: isPersisted ?? false };
  }, String(changes));
  const size = (bytes: number | undefined) =>
    bytes === undefined ? t("settings.unknown") : fileSize(bytes);
  const isInstalled = matchMedia("(display-mode: standalone)").matches;
  const isIos = /iPhone|iPad/.test(navigator.userAgent);

  return (
    <Screen title={t("settings.title")} back={{ to: "/mais", label: t("nav.more") }}>
      <div className="flex max-w-xl flex-col gap-5.5">
        <ThemePicker />
        {!isInstalled && (
          <Section title={t("settings.install")}>
            <p className="text-muted">{t("settings.installBody")}</p>
            {installPrompt ? (
              <Button onClick={install}>{t("settings.installAction")}</Button>
            ) : (
              <p>{t(isIos ? "settings.installIos" : "settings.installOther")}</p>
            )}
          </Section>
        )}
        <Section title={t("settings.space")}>
          {space && (
            <Facts
              items={[
                [t("settings.used"), size(space.used)],
                [
                  t("settings.available"),
                  size(space.available && space.available - (space.used ?? 0)),
                ],
                [
                  t("settings.protection"),
                  t(space.isPersisted ? "settings.protected" : "settings.unprotected"),
                ],
              ]}
            />
          )}
          {space && !space.isPersisted && (
            <Button
              look="line"
              onClick={async () => {
                await navigator.storage?.persist?.();
                setChanges((count) => count + 1);
              }}
            >
              {t("settings.protect")}
            </Button>
          )}
          <p className="text-muted">{t("settings.clearing")}</p>
        </Section>
        <Section title={t("settings.version")}>
          <Facts
            items={[
              [
                t("settings.offline"),
                t(offlineReady ? "settings.offlineReady" : "settings.offlineNotReady"),
              ],
              [t("settings.game"), version],
            ]}
          />
        </Section>
      </div>
    </Screen>
  );
}
