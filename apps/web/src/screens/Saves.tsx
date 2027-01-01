import { Button, Dialog, List, TextField, useTranslation } from "@mister/ui";
import { useState } from "react";
import { savedTime, shortDate } from "../format";
import { useAnswer, useCareer, useGame } from "../game/GameProvider";
import type { SaveSummary } from "../game/service";
import { useExport } from "./Careers";
import { Loading, Screen, Section } from "./shared";

export function Saves() {
  const { t } = useTranslation();
  const { game, attempt, refresh, say, stopAdvance } = useGame();
  const career = useCareer();
  const exportCareer = useExport();
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<SaveSummary>();
  const saves = useAnswer((game) => game.saves());

  /** `refresh` also reads the list again. */
  async function change(work: () => Promise<void>, message?: string) {
    const isDone = await attempt(async () => {
      await work();
      return true;
    });
    if (!isDone) return;
    await refresh();
    if (message) say(message);
  }

  if (!saves) return <Loading />;
  const title = (save: SaveSummary) => save.name ?? t(`saves.kind.${save.kind as "auto"}`);
  const of = (...kinds: string[]) => saves.filter(({ kind }) => kinds.includes(kind));
  const recovered = of("damaged", "outdated");

  const list = (items: SaveSummary[]) => (
    <List>
      {items.map((save) => {
        const isReadable = save.kind !== "damaged" && save.kind !== "outdated";
        return (
          <li key={save.id} className="flex flex-col gap-2.5 py-3.5 md:flex-row md:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-bold wrap-anywhere">{title(save)}</p>
              <p className="text-sm text-muted">
                {shortDate(save.clock, career.timeZone)} · {savedTime(t, save.savedAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isReadable && (
                <>
                  <Button
                    look="line"
                    size="sm"
                    disabled={career.readOnly}
                    onClick={() => {
                      stopAdvance();
                      change(() => game.loadSave(save.id), t("saves.loaded"));
                    }}
                  >
                    {t("saves.load")}
                  </Button>
                  <Button
                    look="line"
                    size="sm"
                    onClick={() => exportCareer(career, career.id, save.id)}
                  >
                    {t("action.export")}
                  </Button>
                </>
              )}
              {save.kind !== "initial" && (
                <Button
                  look="line"
                  size="sm"
                  disabled={career.readOnly}
                  onClick={() => setDeleting(save)}
                >
                  {t("action.delete")}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </List>
  );

  return (
    <Screen title={t("saves.title")} back={{ to: "/mais", label: t("nav.more") }}>
      <p className="text-muted">{t("saves.body")}</p>
      <form
        className="flex max-w-xl flex-col gap-2.5"
        onSubmit={async (event) => {
          event.preventDefault();
          await change(() => game.saveAs(name.trim()), t("saves.saved"));
          setName("");
        }}
      >
        <TextField
          label={t("saves.name")}
          value={name}
          onChange={({ target }) => setName(target.value)}
          maxLength={60}
          autoComplete="off"
        />
        <Button type="submit" disabled={career.readOnly}>
          {t("saves.save")}
        </Button>
        <Button look="line" onClick={() => exportCareer(career, career.id)}>
          {t("saves.exportNow")}
        </Button>
      </form>
      <Section title={t("saves.manual")}>
        {of("manual").length > 0 ? (
          list(of("manual"))
        ) : (
          <p className="text-muted">{t("saves.none")}</p>
        )}
      </Section>
      <Section title={t("saves.automatic")}>
        {list(of("auto", "initial"))}
        <p className="text-muted">{t("saves.automaticHint")}</p>
      </Section>
      {recovered.length > 0 && (
        <Section title={t("saves.recovered")}>
          {list(recovered)}
          <p className="text-muted">{t("saves.recoveredHint")}</p>
        </Section>
      )}
      {deleting && (
        <Dialog title={t("saves.deleteTitle")} onClose={() => setDeleting(undefined)}>
          <p>{t("saves.deleteBody", { name: title(deleting) })}</p>
          <div className="flex gap-2.5">
            <Button look="line" className="flex-1" onClick={() => setDeleting(undefined)}>
              {t("action.cancel")}
            </Button>
            <Button
              look="danger"
              className="flex-1"
              onClick={() => {
                setDeleting(undefined);
                change(() => game.deleteSave(deleting.id));
              }}
            >
              {t("action.delete")}
            </Button>
          </div>
        </Dialog>
      )}
    </Screen>
  );
}
