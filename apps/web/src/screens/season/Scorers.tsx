import { SelectField, useSeasonText } from "@mister/ui";
import { useState } from "react";
import { Link } from "react-router";
import { shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { ClubCrest, Loading } from "../shared";

/** Who scored the most in a season, or made the most goals. */
export function Scorers({ competitionId, season }: { competitionId: string; season: number }) {
  const ts = useSeasonText();
  const { club: own } = useCareer();
  const [by, setBy] = useState<"goals" | "assists">("goals");
  const scorers = useAnswer(
    (game) => game.scorers(competitionId, season, by),
    `${competitionId} ${season} ${by}`,
  );
  if (!scorers) return <Loading />;
  const other = by === "goals" ? "assists" : "goals";
  const values = scorers.map((scorer) => scorer[by]);
  return (
    <div className="flex flex-col gap-3">
      <SelectField
        label={ts("scorers.order")}
        value={by}
        onChange={({ target }) => setBy(target.value as typeof by)}
      >
        {(["goals", "assists"] as const).map((name) => (
          <option key={name} value={name}>
            {ts(`scorers.${name}`)}
          </option>
        ))}
      </SelectField>
      {scorers.length === 0 ? (
        <p className="text-muted">{ts("scorers.empty")}</p>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-soft bg-surface">
            <table className="w-full table-fixed border-collapse tabular-nums">
              <caption className="sr-only">{ts("scorers.tab")}</caption>
              <thead className="text-sm text-muted">
                <tr className="h-10">
                  <th scope="col" className="pl-9 text-left font-semibold">
                    {ts("scorers.player")}
                  </th>
                  {([by, other, "played"] as const).map((key) => (
                    <th key={key} scope="col" className="w-10 pr-2.5 text-right font-semibold">
                      <abbr title={ts(`scorers.${key}`)} className="no-underline">
                        {ts(`scorers.${key}Short`)}
                      </abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {scorers.map((scorer) => (
                  <tr
                    key={scorer.id}
                    className={`border-t border-soft ${scorer.club.id === own?.id ? "bg-info" : ""}`}
                  >
                    <th scope="row" className="pl-2 text-left font-normal">
                      <span className="flex items-center gap-2">
                        <span className="w-5 shrink-0 text-right text-sm font-semibold text-muted">
                          {values.indexOf(scorer[by]) + 1}
                        </span>
                        <ClubCrest club={scorer.club} className="h-6" />
                        <Link
                          to={`/jogadores/${scorer.id}`}
                          className="flex min-h-12 min-w-0 flex-col justify-center leading-tight"
                        >
                          <b className="wrap-anywhere">{scorer.name}</b>
                          <span className="text-sm text-muted">{shortName(scorer.club.name)}</span>
                        </Link>
                      </span>
                    </th>
                    <td className="pr-2.5 text-right font-bold">{scorer[by]}</td>
                    <td className="pr-2.5 text-right">{scorer[other]}</td>
                    <td className="pr-2.5 text-right">{scorer.played}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-muted">
            {ts(by === "goals" ? "scorers.tieGoals" : "scorers.tieAssists")}
          </p>
        </>
      )}
    </div>
  );
}
