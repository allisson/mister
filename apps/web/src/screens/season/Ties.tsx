import type { MatchView, StageView, TieView } from "@mister/simulation";
import { usePyramidText } from "@mister/ui";
import { matchDate, shortName } from "../../format";
import { useCareer } from "../../game/GameProvider";
import { ClubCrest, Section } from "../shared";

/** Both legs of a tie, the goals added up and who went on. */
function Tie({ tie, prize }: { tie: TieView; prize: StageView["prize"] }) {
  const tp = usePyramidText();
  const { club: own, timeZone } = useCareer();
  const { clubs, legs, total, shootout, winner } = tie;
  const isOwn = clubs.some(({ id }) => id === own?.id);
  const goalsOf = (clubId: string, leg: MatchView | undefined) => {
    if (!leg?.score) return "–";
    return leg.home.id === clubId ? leg.score.home : leg.score.away;
  };
  const date = (leg: MatchView | undefined) => (leg ? matchDate(leg.kickoff, timeZone) : "");
  const winnerName = winner && shortName(clubs[winner.index].name);
  const outcome = {
    goals: "tie.byGoals",
    shootout: "tie.byShootout",
    host: "tie.byHost",
  } as const;
  return (
    <div
      className={`overflow-hidden rounded-xl border border-soft bg-surface ${isOwn ? "bg-info" : ""}`}
    >
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">
          {clubs.map(({ name }) => shortName(name)).join(" × ")}
        </caption>
        <thead className="text-sm text-muted">
          <tr className="h-9">
            <th scope="col" className="pl-3 text-left font-semibold">
              {tp("tie.club")}
            </th>
            <th scope="col" className="w-12 text-center font-semibold">
              {tp("tie.first")}
            </th>
            <th scope="col" className="w-12 text-center font-semibold">
              {tp("tie.second")}
            </th>
            <th scope="col" className="w-16 text-center font-semibold">
              {tp("tie.total")}
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {/* Who plays the first leg at home comes first. */}
          {([1, 0] as const).map((index) => {
            const club = clubs[index];
            return (
              <tr
                key={club.id}
                className={`h-11 border-t border-soft ${winner?.index === index ? "font-bold" : ""}`}
              >
                <th scope="row" className="pl-3 text-left font-[inherit]">
                  <span className="flex items-center gap-2 leading-tight">
                    <ClubCrest club={club} className="h-6" />
                    <span className="min-w-0 wrap-anywhere">{shortName(club.name)}</span>
                  </span>
                </th>
                <td className="text-center font-normal">{goalsOf(club.id, legs[0])}</td>
                <td className="text-center font-normal">{goalsOf(club.id, legs[1])}</td>
                <td className="text-center text-lg font-bold">
                  {total ? total[index] : "–"}
                  {shootout && (
                    <span className="ml-1 text-sm">
                      <span aria-hidden="true">({shootout[index]})</span>
                      <span className="sr-only">
                        {tp("tie.shootout", { goals: shootout[index] })}
                      </span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-soft px-3 py-2 text-sm">
        {winner && winnerName
          ? [
              tp(outcome[winner.by], { club: winnerName }),
              prize &&
                tp(
                  prize.award === "promotion" ? "tie.promotion" : "tie.champion",
                  prize.award === "promotion" ? { to: prize.to } : {},
                ),
            ]
              .filter(Boolean)
              .join(" ")
          : tp(total ? "tie.waits" : "tie.date", { first: date(legs[0]), second: date(legs[1]) })}
      </p>
    </div>
  );
}

/** Every tie of a stage, with the one of the manager first. */
export function Ties({ view: { ties, prize } }: { view: StageView }) {
  const tp = usePyramidText();
  const { club } = useCareer();
  const isOwn = ({ clubs }: TieView) => clubs.some(({ id }) => id === club?.id);
  const own = ties.filter(isOwn);
  const others = ties.filter((tie) => !isOwn(tie));
  const isOpen = ties.some(({ winner }) => !winner);
  const list = (ties: TieView[]) => (
    <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
      {ties.map((tie) => (
        <Tie key={tie.clubs[0].id} tie={tie} prize={prize} />
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      {prize && isOpen && (
        <p className="text-muted">
          {prize.award === "promotion"
            ? tp("tie.prizePromotion", { to: prize.to })
            : tp("tie.prizeChampion")}
        </p>
      )}
      {own.length > 0 && <Section title={tp("tie.own")}>{list(own)}</Section>}
      {others.length > 0 && (
        <Section title={tp(own.length > 0 ? "tie.others" : "tie.all")}>{list(others)}</Section>
      )}
    </div>
  );
}
