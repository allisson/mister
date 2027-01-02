import {
  benchLimit,
  type FormationName,
  formationNames,
  type Plan,
  positionOf,
} from "@mister/core";
import { lineupProblems, type PlanPlayer } from "@mister/simulation";
import {
  Button,
  Icon,
  IconButton,
  SelectField,
  useMarketText,
  useTacticsText,
  useTranslation,
} from "@mister/ui";
import { useState } from "react";
import { useGame } from "../../game/GameProvider";
import { Fitness, SuspendedMark, Tag } from "../shared";
import {
  changeFormation,
  comfort,
  countMisplaced,
  isAdjusted,
  moveSlot,
  type PersonId,
  type Picked,
  type Players,
  putInSlot,
  swapOutside,
  tacticOf,
  toggleBench,
  withTactic,
} from "./moves";
import { DragGhost, PitchEditor, useDrag } from "./Pitch";
import { problemKey, useProblemText } from "./problems";
import { SlotDialog } from "./SlotDialog";

/** Who plays, where, and who waits on the bench. */
export function LineupTab({
  color,
  plan,
  players,
  isReadOnly,
  onChange,
}: {
  /** Of the shirts. */
  color: string;
  plan: Plan;
  players: Players;
  isReadOnly: boolean;
  /** `message` says what the change did, and offers to undo it. */
  onChange: (plan: Plan, message?: string) => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const tm = useMarketText();
  const { game, attempt } = useGame();
  const [picked, setPicked] = useState<Picked>();
  const [opened, setOpened] = useState<number>();
  /** How many were out of position when the assistant picked the team, until something changes. */
  const [advice, setAdvice] = useState<number>();
  const tactic = tacticOf(plan);
  const { lineup } = plan;
  const { starters, bench } = lineup;
  const nameOf = (id: PersonId) => players.get(id)?.name ?? id;

  const change = (next: Plan, message?: string) => {
    setAdvice(undefined);
    onChange(next, message);
  };
  const put = (slot: number, id: PersonId) => {
    const place = tactic.slots[slot];
    if (!place || starters[slot] === id) return;
    const position = positionOf(place, slot);
    const isHome = comfort(players.get(id), position) > 1;
    change(
      { ...plan, lineup: putInSlot(lineup, slot, id, players) },
      tt(isHome ? "said.put" : "said.misplaced", {
        name: nameOf(id),
        position: t(`positionShort.${position}`),
      }),
    );
  };
  /** Joins the two that were picked, whatever they are. */
  const join = (a: Picked, b: Picked) => {
    setPicked(undefined);
    if ("slot" in a && "slot" in b) {
      const [first, second] = [starters[a.slot], starters[b.slot]];
      if (first) put(b.slot, first);
      else if (second) put(a.slot, second);
      else setPicked(b);
    } else if ("slot" in a && "id" in b) put(a.slot, b.id);
    else if ("slot" in b && "id" in a) put(b.slot, a.id);
    else if ("id" in a && "id" in b) {
      const next = swapOutside(lineup, a.id, b.id);
      if (next) change({ ...plan, lineup: next }, tt("said.bench"));
      else setPicked(b);
    }
  };
  const pick = (what: Picked) => {
    const isSame = picked && JSON.stringify(picked) === JSON.stringify(what);
    if (isSame) setPicked(undefined);
    else if (picked) join(picked, what);
    else setPicked(what);
  };
  const move = (slot: number, x: number, y: number) => {
    const next = moveSlot(tactic, slot, x, y);
    const place = next.slots[slot];
    if (!place) return;
    const position = t(`position.${positionOf(place, slot)}`);
    change(withTactic(plan, next), tt("said.moved", { position: position.toLowerCase() }));
  };
  const dragging = useDrag({
    isDisabled: isReadOnly,
    onDrop: (what, on) => {
      // A place without a player has nobody to drag.
      if (!("slot" in what) || starters[what.slot]) join(what, on);
    },
    onMove: move,
  });

  async function askAssistant() {
    const lineup = await attempt(() => game.suggestLineup(tactic));
    if (!lineup) return;
    setPicked(undefined);
    onChange({ ...plan, lineup }, tt("said.assistant"));
    setAdvice(countMisplaced(players, tactic, lineup.starters));
  }

  const suspended = new Set(
    [...players.values()].flatMap(({ id, isSuspended }) => (isSuspended ? [id] : [])),
  );
  const unregistered = new Set(
    [...players.values()].flatMap(({ id, isUnregistered }) => (isUnregistered ? [id] : [])),
  );
  const problems = lineupProblems(lineup, new Set(players.keys()), suspended, unregistered);
  const problemText = useProblemText(nameOf);
  const outside = [...players.keys()].filter((id) => !starters.includes(id) && !bench.includes(id));
  const slot = picked && "slot" in picked ? picked.slot : undefined;
  const place = slot === undefined ? undefined : tactic.slots[slot];
  const position = place && slot !== undefined ? positionOf(place, slot) : undefined;
  const here = slot === undefined ? undefined : players.get(starters[slot] as PersonId);
  const waiting = picked && "id" in picked ? players.get(picked.id) : undefined;
  const levelIn = (player: PlanPlayer, where: NonNullable<typeof position>) => {
    const level = player.positions.find((found) => found.position === where)?.level;
    return tt("asPosition", {
      position: t(`position.${where}`),
      level: level ? t(`positionLevel.${level}`).toLowerCase() : tt("never"),
    });
  };

  const row = (id: PersonId, isOnBench: boolean) => {
    const player = players.get(id);
    if (!player) return null;
    const isPicked = picked && "id" in picked && picked.id === id;
    const known = player.positions.map(({ position }) => t(`position.${position}`)).join(", ");
    const main = player.positions[0]?.position;
    return (
      <li
        key={id}
        data-player={id}
        className={`flex min-h-14 items-center gap-2.5 py-1 ${isPicked ? "-mx-4 bg-info px-4" : ""}`}
      >
        <span
          aria-hidden="true"
          className="flex h-7 w-10.5 shrink-0 items-center justify-center rounded-md bg-soft text-[0.8125rem] font-extrabold"
        >
          {main && t(`positionShort.${main}`)}
        </span>
        <button
          type="button"
          aria-pressed={isPicked}
          className="min-h-11 min-w-0 flex-1 cursor-pointer text-left leading-tight disabled:cursor-default"
          onClick={() => pick({ id })}
        >
          <span className="block font-semibold wrap-anywhere">{player.name}</span>
          <span className="block text-sm text-muted">
            {position ? levelIn(player, position) : known}
          </span>
          {player.isSuspended && <SuspendedMark />}
          {player.isUnregistered && <Tag look="warning">{tm("unregistered")}</Tag>}
        </button>
        <Fitness value={player.fitness} />
        <IconButton
          icon={isOnBench ? "down" : "up"}
          look="plain"
          label={tt(isOnBench ? "offBench" : "toBench", { name: player.name })}
          onClick={() => change({ ...plan, lineup: toggleBench(lineup, id) }, tt("said.bench"))}
        />
        {!isReadOnly && (
          <span
            aria-hidden="true"
            className="-mr-2.5 flex size-11 shrink-0 cursor-grab touch-none items-center justify-center text-muted"
            onPointerDown={dragging.start({ id })}
          >
            <Icon name="grip" />
          </span>
        )}
      </li>
    );
  };
  const list = (ids: readonly PersonId[], isOnBench: boolean) => (
    <ul className="divide-y divide-soft rounded-xl border border-soft bg-surface px-4">
      {ids.map((id) => row(id, isOnBench))}
    </ul>
  );

  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex gap-2">
          <SelectField
            label={tt("formation")}
            className="min-h-12 flex-1"
            value={isAdjusted(tactic) ? "" : tactic.formation}
            onChange={({ target }) => {
              const formation = target.value as FormationName;
              const next = changeFormation(plan, formation, players);
              const count = countMisplaced(players, tacticOf(next), next.lineup.starters);
              setPicked(undefined);
              change(
                next,
                count
                  ? tt("said.formationMisplaced", { formation, count })
                  : tt("said.formation", { formation }),
              );
            }}
          >
            {isAdjusted(tactic) && (
              <option value="" disabled>
                {tt("adjusted", { formation: tactic.formation })}
              </option>
            )}
            {formationNames.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </SelectField>
          <Button look="line" className="shrink-0" onClick={askAssistant}>
            <Icon name="squad" />
            {tt("assistant")}
          </Button>
        </div>
        {problems.length > 0 && (
          <div role="alert" className="flex gap-2.5 rounded-xl bg-alert px-3.5 py-3">
            <Icon name="warning" className="mt-0.5 size-5" />
            <div>
              <p className="font-bold">{tt("cannotPlay")}</p>
              {problems.map((problem) => (
                <p key={problemKey(problem)}>{problemText(problem)}</p>
              ))}
            </div>
          </div>
        )}
        {advice !== undefined && (
          <div role="status" className="rounded-xl bg-info px-3.5 py-3">
            <p className="font-bold">{tt("assistantTitle")}</p>
            <p>{tt("assistantBody")}</p>
            {advice > 0 && <p>{tt("assistantMisplaced", { count: advice })}</p>}
          </div>
        )}
        <PitchEditor
          color={color}
          tactic={tactic}
          starters={starters}
          captainId={lineup.captainId}
          players={players}
          picked={picked}
          dragging={dragging}
          onPick={(slot) => pick({ slot })}
          onMove={move}
        />
        <DragGhost
          color={color}
          dragging={dragging}
          tactic={tactic}
          starters={starters}
          players={players}
        />
        {picked ? (
          <>
            <div role="status" className="rounded-xl bg-info px-3.5 py-3">
              <p className="font-bold">{waiting?.name ?? here?.name ?? tt("vacant")}</p>
              {here && position && <p>{levelIn(here, position)}</p>}
              {!here && position && <p>{t(`position.${position}`)}</p>}
              <p>{tt(waiting ? "pickOut" : here ? "pickSwap" : "pickFill")}</p>
            </div>
            <div className="flex gap-2 *:flex-1">
              {here && (
                <Button size="sm" onClick={() => setOpened(slot)}>
                  {tt("open")}
                </Button>
              )}
              <Button look="line" size="sm" onClick={() => setPicked(undefined)}>
                {t("action.cancel")}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">{tt("hint")}</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-lg font-bold">
          {tt("bench", { count: bench.length, limit: benchLimit })}
        </h2>
        {bench.length > 0 ? list(bench, true) : <p className="text-muted">{tt("benchEmpty")}</p>}
        {outside.length > 0 && (
          <>
            <h2 className="mt-2 text-lg font-bold">{tt("out", { count: outside.length })}</h2>
            {list(outside, false)}
          </>
        )}
      </div>
      {opened !== undefined && here && (
        <SlotDialog
          slot={opened}
          tactic={tactic}
          player={here}
          isCaptain={lineup.captainId === here.id}
          onTactic={(tactic) => change(withTactic(plan, tactic))}
          onCaptain={() => change({ ...plan, lineup: { ...lineup, captainId: here.id } })}
          onClose={() => {
            setOpened(undefined);
            setPicked(undefined);
          }}
        />
      )}
    </div>
  );
}
