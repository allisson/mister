import type { ClubListItem } from "@mister/simulation";
import {
  Button,
  buttonClass,
  Facts,
  Icon,
  List,
  Panel,
  TextField,
  useTranslation,
} from "@mister/ui";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { fileSize } from "../format";
import { useAnswer, useGame } from "../game/GameProvider";
import type { NewCareerOptions } from "../game/service";
import { ClubPicker, useClubDetail } from "./Clubs";
import { ClubCrest, Loading, RowLink, Screen, Section } from "./shared";

// Without letters and digits that look alike, because users copy seeds by hand.
const seedLetters = "abcdefghjkmnpqrstuvwxyz23456789";

function newSeed(): string {
  const letters = [...crypto.getRandomValues(new Uint8Array(8))].map(
    (value) => seedLetters[value % seedLetters.length],
  );
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
}

const path = "/carreiras/nova";

/** Three steps in one address each, so that the browser's back button works between them. */
export function NewCareer() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const options = useAnswer((game) => game.newCareerOptions());
  const [manager, setManager] = useState("");
  const [birthDate, setBirthDate] = useState("1985-01-01");
  const [clubId, setClubId] = useState("");
  const [seed, setSeed] = useState(newSeed);

  if (!options) return <Loading />;
  const club = options.clubs.find(({ id }) => id === clubId);
  const step = params.get("etapa");
  if (step === "clube") return <ChooseClub options={options} onChoose={setClubId} />;
  // After a reload the form is empty again, and there is nothing to review.
  if (step === "revisao" && club && manager.trim()) {
    return <Review options={options} club={club} choice={{ manager, birthDate, clubId, seed }} />;
  }
  return (
    <Form
      club={club}
      fields={
        <>
          <TextField
            label={t("newCareer.manager")}
            value={manager}
            onChange={({ target }) => setManager(target.value)}
            required
            pattern=".*\S.*"
            maxLength={100}
            autoComplete="off"
          />
          <TextField
            label={t("newCareer.birthDate")}
            type="date"
            value={birthDate}
            onChange={({ target }) => setBirthDate(target.value)}
            required
            min="1927-01-01"
            max="2009-01-01"
          />
        </>
      }
      advanced={
        <TextField
          label={t("newCareer.seed")}
          hint={t("newCareer.seedHint")}
          value={seed}
          onChange={({ target }) => setSeed(target.value)}
          required
          pattern=".*\S.*"
          maxLength={64}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
      }
    />
  );
}

function Form({
  club,
  fields,
  advanced,
}: {
  club: ClubListItem | undefined;
  fields: ReactNode;
  advanced: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isClubMissing, setClubMissing] = useState(false);
  return (
    <Screen title={t("newCareer.title")} back={{ to: "/", label: t("nav.home") }}>
      <form
        className="flex max-w-xl flex-col gap-4.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (club) navigate(`${path}?etapa=revisao`);
          else setClubMissing(true);
        }}
      >
        {fields}
        <div className="flex flex-col gap-1.5">
          <p className="font-semibold">{t("newCareer.club")}</p>
          <Panel>
            <RowLink
              to={`${path}?etapa=clube`}
              icon={club && <ClubCrest club={club} className="h-11" />}
              title={club?.name ?? t("newCareer.chooseClub")}
              detail={club?.city ?? ""}
            />
          </Panel>
          {isClubMissing && !club && (
            <p role="alert" className="font-semibold text-danger">
              {t("newCareer.clubMissing")}
            </p>
          )}
        </div>
        <details className="group border-t border-soft pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-semibold [&::-webkit-details-marker]:hidden">
            <Icon name="next" className="size-4.5 group-open:rotate-90" />
            {t("newCareer.advanced")}
          </summary>
          {advanced}
        </details>
        <Button type="submit">{t("newCareer.review")}</Button>
      </form>
    </Screen>
  );
}

function ChooseClub({
  options,
  onChoose,
}: {
  options: NewCareerOptions;
  onChoose: (id: string) => void;
}) {
  const { t } = useTranslation();
  const detail = useClubDetail();
  return (
    <Screen title={t("newCareer.chooseClub")} back={{ to: path, label: t("newCareer.title") }}>
      <ClubPicker
        divisions={options.divisions}
        clubs={options.clubs.filter(({ playable }) => playable)}
      >
        {(club) => (
          <RowLink
            to={path}
            onClick={() => onChoose(club.id)}
            icon={<ClubCrest club={club} />}
            title={club.name}
            detail={detail(club)}
          />
        )}
      </ClubPicker>
    </Screen>
  );
}

function Review({
  options,
  club,
  choice,
}: {
  options: NewCareerOptions;
  club: ClubListItem;
  choice: { manager: string; birthDate: string; clubId: string; seed: string };
}) {
  const { t, i18n } = useTranslation();
  const { game, attempt, openCareer } = useGame();
  const navigate = useNavigate();
  const [isCreating, setCreating] = useState(false);
  const databaseKey = `database.${options.database.id}`;

  async function create() {
    setCreating(true);
    const id = await attempt(() => game.createCareer(choice));
    // Chromium decides alone and Firefox asks the user. A refusal changes nothing in the game.
    if (id) navigator.storage?.persist?.().catch(() => {});
    if (id && (await openCareer(id))) navigate("/", { replace: true });
    else setCreating(false);
  }

  return (
    <Screen title={t("newCareer.reviewTitle")} back={{ to: path, label: t("newCareer.title") }}>
      <div className="flex max-w-xl flex-col gap-4">
        <Panel className="flex items-center gap-3 p-4">
          <ClubCrest club={club} className="h-14" />
          <div className="min-w-0">
            <p className="text-lg font-bold wrap-anywhere">{choice.manager}</p>
            <p className="text-sm text-muted">{club.name}</p>
          </div>
        </Panel>
        <Facts
          items={[
            [t("newCareer.start"), "1 jan 2027"],
            [
              t("newCareer.database"),
              i18n.exists(databaseKey) ? i18n.t(databaseKey as never) : options.database.id,
            ],
            [t("newCareer.seed"), choice.seed],
            [t("newCareer.size"), t("newCareer.sizeValue", { size: fileSize(options.size) })],
          ]}
        />
        <Section
          title={t("newCareer.packs")}
          action={
            <Link to="/pacotes" className={`-my-2 ${buttonClass("text", "sm")}`}>
              {t("newCareer.managePacks")}
            </Link>
          }
        >
          {options.packs.length > 0 ? (
            <List>
              {options.packs.map(({ id, name, version }) => (
                <li key={id} className="py-3">
                  <p className="font-bold wrap-anywhere">{name}</p>
                  <p className="text-sm text-muted">{t("packs.version", { version })}</p>
                </li>
              ))}
            </List>
          ) : (
            <p>{t("newCareer.noPacks")}</p>
          )}
          <p className="text-muted">{t("newCareer.snapshot")}</p>
        </Section>
        <div className="sticky bottom-0 -mx-4 border-t border-soft bg-surface px-4 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
          <Button onClick={create} disabled={isCreating} className="w-full">
            {t("newCareer.create")}
          </Button>
        </div>
      </div>
    </Screen>
  );
}
