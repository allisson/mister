import type { ClubList, ClubListItem } from "@mister/simulation";
import { Facts, List, SearchField, SelectField, usePyramidText, useTranslation } from "@mister/ui";
import { type ReactNode, useState } from "react";
import { useParams } from "react-router";
import { matches, number, roundNumber } from "../format";
import { useAnswer } from "../game/GameProvider";
import { SquadTable } from "./SquadTable";
import { Chips } from "./season/stages";
import { ClubBand, ClubCrest, Loading, NotFound, RowLink, Screen, Section } from "./shared";

const collator = new Intl.Collator("pt-BR");

/**
 * Clubs to search, by division and by state. The caller decides what each row does. A state shows
 * its clubs in every division, and then one of them can be chosen.
 */
export function ClubPicker({
  divisions,
  clubs,
  children,
}: ClubList & { children: (club: ClubListItem) => ReactNode }) {
  const { t } = useTranslation();
  const tp = usePyramidText();
  const [search, setSearch] = useState("");
  const [division, setDivision] = useState("");
  const [state, setState] = useState("");
  // Who types a name wants to find it anywhere.
  const chosen = search.trim() ? "" : division;
  const found = clubs
    .filter(
      ({ name, city, region, divisionId }) =>
        (!chosen || divisionId === chosen) &&
        (!state || region.id === state) &&
        matches(`${name} ${city}`, search),
    )
    .sort((a, b) => collator.compare(a.name, b.name));
  const states = [...new Map(clubs.map(({ region }) => [region.id, region.name]))].sort(
    ([, a], [, b]) => collator.compare(a, b),
  );
  const hasDivisions = divisions.length > 1;
  const sections = [...divisions, { id: null, name: tp("pick.none") }].flatMap(({ id, name }) => {
    const own = found.filter(({ divisionId }) => divisionId === id);
    return own.length > 0 ? [{ id, name, clubs: own }] : [];
  });
  const list = (clubs: ClubListItem[]) => (
    <List>
      {clubs.map((club) => (
        <li key={club.id}>{children(club)}</li>
      ))}
    </List>
  );
  return (
    <>
      <SearchField label={t("club.search")} value={search} onChange={setSearch} />
      {hasDivisions && (
        <>
          <Chips
            label={tp("pick.divisions")}
            className="max-sm:grid max-sm:grid-cols-3"
            options={[
              { value: "", text: tp("pick.all") },
              ...divisions.map(({ id, name }) => ({ value: id, text: name })),
            ]}
            value={chosen}
            onChange={(value) => {
              setDivision(value);
              setSearch("");
            }}
          />
          <div className="flex items-center justify-between gap-3">
            <p role="status" className="text-muted">
              {tp("pick.count", { count: found.length })}
            </p>
            <SelectField
              label={tp("pick.state")}
              value={state}
              onChange={({ target }) => {
                setState(target.value);
                if (target.value) setDivision("");
              }}
            >
              <option value="">{tp("pick.allStates")}</option>
              {states.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          </div>
        </>
      )}
      {found.length === 0 && (
        <p className="text-muted">{hasDivisions ? tp("pick.empty") : t("club.empty")}</p>
      )}
      {hasDivisions && !chosen
        ? sections.map(({ id, name, clubs }) => (
            <Section
              key={id}
              title={name}
              action={<span className="text-sm text-muted">{clubs.length}</span>}
            >
              {list(clubs)}
            </Section>
          ))
        : found.length > 0 && list(found)}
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
  const list = useAnswer((game) => game.clubs());
  const detail = useClubDetail();
  return (
    <Screen title={t("club.title")} back={{ to: "/mais", label: t("nav.more") }}>
      {list ? (
        <ClubPicker {...list}>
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
