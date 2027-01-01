import type { ClubListItem } from "@mister/simulation";
import { Facts, List, SearchField, useTranslation } from "@mister/ui";
import { type ReactNode, useState } from "react";
import { useParams } from "react-router";
import { matches, number, roundNumber } from "../format";
import { useAnswer } from "../game/GameProvider";
import { SquadTable } from "./SquadTable";
import { ClubBand, ClubCrest, Loading, NotFound, RowLink, Screen, Section } from "./shared";

const collator = new Intl.Collator("pt-BR");

/** A list of clubs that can be searched. The caller decides what each row does. */
export function ClubPicker({
  clubs,
  children,
}: {
  clubs: readonly ClubListItem[];
  children: (club: ClubListItem) => ReactNode;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const found = clubs
    .filter(({ name, city }) => matches(`${name} ${city}`, search))
    .sort((a, b) => collator.compare(a.name, b.name));
  return (
    <>
      <SearchField label={t("club.search")} value={search} onChange={setSearch} />
      {found.length > 0 ? (
        <List>
          {found.map((club) => (
            <li key={club.id}>{children(club)}</li>
          ))}
        </List>
      ) : (
        <p className="text-muted">{t("club.empty")}</p>
      )}
    </>
  );
}

export function useClubDetail() {
  const { t } = useTranslation();
  return ({ city, capacity }: ClubListItem) =>
    `${city} · ${t("unit.seats", { amount: number(capacity) })}`;
}

export function Clubs() {
  const { t } = useTranslation();
  const clubs = useAnswer((game) => game.clubs());
  const detail = useClubDetail();
  return (
    <Screen title={t("club.title")} back={{ to: "/mais", label: t("nav.more") }}>
      {clubs ? (
        <ClubPicker clubs={clubs}>
          {(club) => (
            <RowLink
              to={`/clubes/${club.id}`}
              icon={<ClubCrest club={club} />}
              title={club.name}
              detail={detail(club)}
            />
          )}
        </ClubPicker>
      ) : (
        <Loading />
      )}
    </Screen>
  );
}

export function Club() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const view = useAnswer((game) => game.club(id), id);
  if (view === undefined) return <Loading />;
  if (view === null) return <NotFound />;

  const { club, stadium, facilities, rivals, squad } = view;
  return (
    <Screen
      title={club.name}
      heading={
        <ClubBand club={club} back={{ to: "/clubes", label: t("club.title") }}>
          <p>{club.city}</p>
        </ClubBand>
      }
    >
      <div className="grid items-start gap-4.5 md:grid-cols-2 xl:grid-cols-3">
        <Section title={t("club.stadium")}>
          <Facts
            items={[
              [t("club.stadium"), stadium.name],
              [t("club.capacity"), t("unit.seats", { amount: number(stadium.capacity) })],
              [t("club.supporters"), roundNumber(view.supporters)],
              [t("club.reputation"), t("unit.outOf20", { value: view.reputation })],
            ]}
          />
        </Section>
        <Section title={t("club.facilities")}>
          <Facts
            items={(["training", "academy", "medical", "scouting"] as const).map((key) => [
              t(`club.${key}`),
              facilities[key],
            ])}
          />
        </Section>
        {rivals.length > 0 && (
          <Section title={t("club.rivals")}>
            <List>
              {rivals.map((rival) => (
                <li key={rival.id}>
                  <RowLink
                    to={`/clubes/${rival.id}`}
                    icon={<ClubCrest club={rival} />}
                    title={rival.name}
                    detail={rival.city}
                  />
                </li>
              ))}
            </List>
          </Section>
        )}
      </div>
      <Section title={t("squad.title")}>
        <SquadTable squad={squad} />
      </Section>
    </Screen>
  );
}
