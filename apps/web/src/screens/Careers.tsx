import type { CareerTitle } from "@mister/core";
import { Button, buttonClass, Dialog, FileButton, List, useTranslation } from "@mister/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { download, savedTime, shortDate } from "../format";
import { useAnswer, useGame } from "../game/GameProvider";
import type { CareerSummary } from "../game/service";
import { ClubCrest, Loading, Screen } from "./shared";

export function ImportCareer() {
  const { t } = useTranslation();
  const { game, attempt, openCareer, say } = useGame();
  const navigate = useNavigate();
  return (
    <FileButton
      look="line"
      onFile={async (file) => {
        const id = await attempt(() => game.importCareer(file));
        if (id && (await openCareer(id))) {
          say(t("careers.imported"), "/");
          navigate("/");
        }
      }}
    >
      {t("careers.import")}
    </FileButton>
  );
}

/** Saves a .mister file on the device. */
export function useExport() {
  const { game, attempt } = useGame();
  return async ({ club, manager }: CareerTitle, careerId: string, saveId?: string) => {
    const file = await attempt(() => game.exportCareer(careerId, saveId));
    const name = `${manager} ${club?.name ?? ""}`
      .normalize("NFD")
      .replace(/[^A-Za-z0-9 ]/g, "")
      .trim()
      .replace(/ +/g, "-")
      .toLowerCase();
    if (file) download(file, `${name || "carreira"}.mister`);
  };
}

export function Careers() {
  const { t } = useTranslation();
  const { game, career, attempt, openCareer, leaveCareer, stopAdvance } = useGame();
  const navigate = useNavigate();
  const exportCareer = useExport();
  const [changes, setChanges] = useState(0);
  const [deleting, setDeleting] = useState<CareerSummary>();
  const careers = useAnswer((game) => game.careers(), String(changes));

  async function confirmDelete({ id }: CareerSummary) {
    setDeleting(undefined);
    if (id === career?.id) stopAdvance();
    const deleted = await attempt(async () => {
      await game.deleteCareer(id);
      return true;
    });
    if (deleted && id === career?.id) leaveCareer();
    setChanges((count) => count + 1);
  }

  return (
    <Screen title={t("careers.title")} back={{ to: "/mais", label: t("nav.more") }}>
      {!careers && <Loading />}
      {careers?.length === 0 && <p className="text-muted">{t("careers.empty")}</p>}
      {careers && careers.length > 0 && (
        <List>
          {careers.map((item) => (
            <li key={item.id} className="flex flex-col gap-2.5 py-3.5 md:flex-row md:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {item.club && <ClubCrest club={item.club} className="h-12" />}
                <div className="min-w-0">
                  <p className="font-bold wrap-anywhere">{item.manager}</p>
                  <p className="text-sm text-muted">{item.club?.name ?? t("careers.noClub")}</p>
                  <p className="text-sm text-muted">
                    {t("careers.when", {
                      date: shortDate(item.clock, item.timeZone),
                      savedAt: savedTime(t, item.savedAt),
                    })}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                {item.id === career?.id ? (
                  <p className="text-sm font-semibold text-accent">{t("careers.openNow")}</p>
                ) : (
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (await openCareer(item.id)) navigate("/");
                    }}
                  >
                    {t("action.open")}
                  </Button>
                )}
                <Button look="line" size="sm" onClick={() => setDeleting(item)}>
                  {t("action.delete")}
                </Button>
              </div>
            </li>
          ))}
        </List>
      )}
      <div className="flex flex-col gap-2.5 md:flex-row">
        <Link to="/carreiras/nova" className={buttonClass()}>
          {t("careers.new")}
        </Link>
        <ImportCareer />
      </div>
      <p className="text-muted">{t("careers.importHint")}</p>
      {deleting && (
        <Dialog title={t("careers.deleteTitle")} onClose={() => setDeleting(undefined)}>
          <p>
            {t("careers.deleteBody", {
              manager: deleting.manager,
              club: deleting.club?.name ?? t("careers.noClub"),
            })}
          </p>
          <Button look="line" onClick={() => exportCareer(deleting, deleting.id)}>
            {t("careers.exportFirst")}
          </Button>
          <div className="flex gap-2.5">
            <Button look="line" className="flex-1" onClick={() => setDeleting(undefined)}>
              {t("action.cancel")}
            </Button>
            <Button look="danger" className="flex-1" onClick={() => confirmDelete(deleting)}>
              {t("action.delete")}
            </Button>
          </div>
        </Dialog>
      )}
    </Screen>
  );
}
