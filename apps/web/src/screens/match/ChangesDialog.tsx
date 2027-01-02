import {
  type FormationName,
  formationNames,
  type LiveChange,
  type Position,
  positionOf,
  slotsOf,
  type Tactic,
} from "@mister/core";
import type { LiveTeam, PlanPlayer } from "@mister/simulation";
import { Button, Dialog, Icon, SelectField, useTacticsText, useTranslation } from "@mister/ui";
import { useState } from "react";
import { Loading } from "../shared";
import { firstInstructions, InstructionChoices } from "../tactics/Instructions";
import {
  comfort,
  countMisplaced,
  isAdjusted,
  moveSlot,
  type PersonId,
  type Picked,
  type Players,
  rearrange,
} from "../tactics/moves";
import { DragGhost, PitchEditor, useDrag } from "../tactics/Pitch";
import { SlotDialog } from "../tactics/SlotDialog";
import { Switch } from "./Options";

type Tab = "subs" | "tactic";

/** Changes the team in the middle of a match. Nothing happens until the manager applies it. */
export function ChangesDialog({
  team,
  clock,
  injured,
  sentOff,
  color,
  players,
  tactics,
  onApply,
  onClose,
}: {
  /** Undefined while the moment is being looked up. */
  team: LiveTeam | undefined;
  clock: string;
  /** Who has just got hurt and waits for a decision. */
  injured: PersonId | undefined;
  sentOff: readonly PersonId[];
  /** Of the shirts. */
  color: string;
  players: Players;
  /** The ones of the career, to choose from. */
  tactics: readonly Tactic[];
  /** Returns whether it was possible. */
  onApply: (change: LiveChange) => Promise<boolean>;
  onClose: () => void;
}) {
  const tt = useTacticsText();
  const title = tt("live.change");
  if (!team) {
    return (
      <Dialog title={title} onClose={onClose}>
        <Loading />
      </Dialog>
    );
  }
  return (
    <Changes
      {...{ team, clock, injured, sentOff, color, players, tactics, onApply, onClose, title }}
    />
  );
}

function Changes({
  team,
  clock,
  injured,
  sentOff,
  color,
  players,
  tactics,
  title,
  onApply,
  onClose,
}: Omit<Parameters<typeof ChangesDialog>[0], "team"> & { team: LiveTeam; title: string }) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const first: LiveChange = {
    tactic: team.tactic,
    starters: team.starters,
    substitutions: team.substitutions,
    assistantSubstitutes: team.assistantSubstitutes,
  };
  const [change, setChange] = useState(first);
  const [tab, setTab] = useState<Tab>("subs");
  const [offId, setOffId] = useState<PersonId | undefined>(injured);
  const [isFormation, setFormation] = useState(false);
  const [isApplying, setApplying] = useState(false);
  const [isRefused, setRefused] = useState(false);
  const { tactic, starters, substitutions } = change;
  const nameOf = (id: PersonId) => players.get(id)?.name ?? id;
  const isChanged = JSON.stringify(change) !== JSON.stringify(first);
  const update = (part: Partial<LiveChange>) => {
    setRefused(false);
    setChange({ ...change, ...part });
  };

  async function apply() {
    if (!isChanged) {
      onClose();
      return;
    }
    setApplying(true);
    const isDone = await onApply(change);
    setApplying(false);
    if (!isDone) setRefused(true);
  }

  if (isFormation) {
    return (
      <Formation
        change={change}
        color={color}
        players={players}
        onChange={update}
        onClose={() => setFormation(false)}
      />
    );
  }

  const left = team.left - substitutions.length;
  const isStuck = !team.isBreak && team.windowsLeft < 1;
  const isBlocked = left < 1 || isStuck;
  const positionFor = (id: PersonId): Position | undefined => {
    const slot = starters.indexOf(id);
    const place = tactic.slots[slot];
    return place && positionOf(place, slot);
  };
  const going = offId && starters.includes(offId) ? offId : undefined;
  const position = going && positionFor(going);
  const levelIn = (player: PlanPlayer | undefined, where: Position) => {
    const level = player?.positions.find((found) => found.position === where)?.level;
    return tt("asPosition", {
      position: t(`position.${where}`),
      level: level ? t(`positionLevel.${level}`).toLowerCase() : tt("never"),
    });
  };
  const badge = (position: Position | undefined) => (
    <span
      aria-hidden="true"
      className="flex h-7 w-10.5 shrink-0 items-center justify-center rounded-md bg-soft text-[0.8125rem] font-extrabold"
    >
      {position && t(`positionShort.${position}`)}
    </span>
  );
  const rowClass = "flex min-h-14 items-center gap-2.5 py-1";
  const nameClass =
    "min-h-11 min-w-0 flex-1 cursor-pointer text-left leading-tight disabled:cursor-default";
  const listClass = "divide-y divide-soft rounded-xl border border-soft px-4";
  const isKeeper = (id: PersonId) => comfort(players.get(id), "goalkeeper") > 0;
  const isWaitingOn = injured && !substitutions.some((pair) => pair.offId === injured);

  const substitutes = (
    <>
      {isWaitingOn && (
        <div role="alert" className="rounded-xl bg-alert px-3.5 py-3">
          <p className="font-bold">{tt("live.injuryTitle", { name: nameOf(injured) })}</p>
          <p>{tt("live.injuryBody")}</p>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-2.5">
        {[
          [tt("live.left"), tt("live.remaining", { left, limit: team.limit })],
          [
            tt("live.windows"),
            tt("live.remaining", { left: team.windowsLeft, limit: team.windows }),
          ],
        ].map(([name, value]) => (
          <div key={name} className="rounded-xl bg-canvas px-3 py-2.5">
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {team.isBreak && <p className="text-sm text-muted">{tt("live.breakFree")}</p>}
      {substitutions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {substitutions.map((pair) => (
            <li
              key={pair.offId}
              className="flex items-center gap-2 rounded-xl bg-warning py-2 pr-2 pl-3.5"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {tt("live.pair", { on: nameOf(pair.onId), off: nameOf(pair.offId) })}
                </span>
                {!team.isBreak && <span className="block text-sm">{tt("live.waits")}</span>}
              </span>
              <Button
                look="line"
                size="sm"
                aria-label={tt("live.cancelPair", { name: nameOf(pair.onId) })}
                onClick={() =>
                  update({ substitutions: substitutions.filter((other) => other !== pair) })
                }
              >
                {tt("live.cancel")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {isBlocked && (
        <p role="status" className="rounded-xl bg-warning px-3.5 py-3 font-semibold">
          {tt(left < 1 ? "live.noneLeft" : "live.noWindowLeft")}
        </p>
      )}
      {going && position && !isBlocked && !substitutions.some((pair) => pair.offId === going) ? (
        <>
          <div className="flex items-center gap-3">
            <h3 className="flex-1 font-bold">{tt("live.on", { name: nameOf(going) })}</h3>
            <Button look="line" size="sm" onClick={() => setOffId(undefined)}>
              {tt("live.back")}
            </Button>
          </div>
          <ul className={listClass}>
            {[...team.bench]
              .sort(
                (a, b) =>
                  comfort(players.get(b), position) - comfort(players.get(a), position) ||
                  Number(isKeeper(a)) - Number(isKeeper(b)),
              )
              .map((id) => {
                const isEntering = substitutions.some((pair) => pair.onId === id);
                return (
                  <li key={id} className={rowClass}>
                    {badge(players.get(id)?.positions[0]?.position)}
                    <button
                      type="button"
                      className={nameClass}
                      disabled={isEntering}
                      onClick={() => {
                        update({ substitutions: [...substitutions, { offId: going, onId: id }] });
                        setOffId(undefined);
                      }}
                    >
                      <span className="block font-semibold">{nameOf(id)}</span>
                      <span className="block text-sm text-muted">
                        {isEntering ? tt("live.entering") : levelIn(players.get(id), position)}
                      </span>
                    </button>
                  </li>
                );
              })}
            {team.gone.map((id) => (
              <li key={id} className={`${rowClass} text-muted`}>
                {badge(players.get(id)?.positions[0]?.position)}
                <span className="leading-tight">
                  <span className="block font-semibold">{nameOf(id)}</span>
                  <span className="block text-sm">
                    {tt(sentOff.includes(id) ? "live.goneSentOff" : "live.goneSubstituted")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h3 className="font-bold">{tt("live.off")}</h3>
          <ul className={listClass}>
            {starters.map((id) => {
              const state = team.onPitch.find((player) => player.id === id);
              if (!id || !state) return null;
              const isLeaving = substitutions.some((pair) => pair.offId === id);
              const marks = [
                isLeaving && tt("live.leaving"),
                state.isInjured && tt("live.injured"),
                state.isBooked && tt("live.booked"),
              ].filter(Boolean);
              return (
                <li key={id} className={rowClass}>
                  {badge(positionFor(id))}
                  <button
                    type="button"
                    className={nameClass}
                    disabled={isLeaving || isBlocked}
                    onClick={() => setOffId(id)}
                  >
                    <span className="block font-semibold">{nameOf(id)}</span>
                    {marks.length > 0 && (
                      <span className="block text-sm text-muted">{marks.join(" · ")}</span>
                    )}
                  </button>
                  <span className="w-15.5 shrink-0 text-right text-[0.8125rem] tabular-nums">
                    <span className="sr-only">{tt("live.energy", { count: state.energy })}</span>
                    <span aria-hidden="true">{state.energy}%</span>
                    <span
                      aria-hidden="true"
                      className="block h-1.5 overflow-hidden rounded-full bg-soft"
                    >
                      <span
                        className={`block h-full ${state.energy < 65 ? "bg-danger" : "bg-accent"}`}
                        style={{ width: `${state.energy}%` }}
                      />
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Switch
        label={tt("delegate")}
        detail={tt("delegateDetail")}
        isOn={change.assistantSubstitutes}
        onChange={(assistantSubstitutes) => update({ assistantSubstitutes })}
      />
    </>
  );

  const current = tactics.findIndex((other) => JSON.stringify(other) === JSON.stringify(tactic));
  const style = (
    <>
      <p className="text-muted">{tt("live.onlyThisMatch")}</p>
      <SelectField
        label={tt("live.tactic")}
        className="min-h-12"
        value={current}
        onChange={({ target }) => {
          const next = tactics[Number(target.value)];
          if (!next) return;
          update({
            tactic: next,
            starters: rearrange(starters, tactic.slots, next.slots, players),
          });
        }}
      >
        {current < 0 && (
          <option value={-1} disabled>
            {tt("adjusted", { formation: tactic.formation })}
          </option>
        )}
        {tactics.map(({ name, formation }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two tactics can have the same name
          <option key={index} value={index}>
            {name} · {formation}
          </option>
        ))}
      </SelectField>
      <Button look="line" onClick={() => setFormation(true)}>
        <Icon name="tactics" />
        {tt("live.openFormation")}
      </Button>
      <InstructionChoices
        names={firstInstructions}
        instructions={tactic.instructions}
        onChange={(instructions) => update({ tactic: { ...tactic, instructions } })}
      />
    </>
  );

  return (
    <Dialog
      key="changes"
      title={title}
      onClose={isApplying ? () => {} : onClose}
      footer={
        <Button disabled={isApplying} onClick={apply}>
          {tt(
            isApplying
              ? "live.applying"
              : isChanged
                ? team.isBreak
                  ? "live.applyBreak"
                  : "live.apply"
                : team.isBreak
                  ? "live.resumeBreak"
                  : "live.resume",
          )}
        </Button>
      }
    >
      <p className="-mt-2 text-sm text-muted">
        {team.isBreak ? tt("live.pausedBreak") : tt("live.paused", { clock })}
      </p>
      {isRefused && (
        <p role="alert" className="rounded-xl bg-alert px-3.5 py-3">
          {tt("live.refused")}
        </p>
      )}
      <div role="tablist" aria-label={tt("live.what")} className="flex border-b border-soft">
        {(["subs", "tactic"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={name === tab}
            className="min-h-11.5 flex-1 cursor-pointer border-b-3 border-transparent font-semibold text-muted aria-selected:border-accent aria-selected:text-ink"
            onClick={() => setTab(name)}
          >
            {tt(`live.${name}`)}
          </button>
        ))}
      </div>
      {tab === "subs" ? substitutes : style}
    </Dialog>
  );
}

/** The places and roles of the players who are on the pitch. */
function Formation({
  change: { tactic, starters },
  color,
  players,
  onChange,
  onClose,
}: {
  change: LiveChange;
  color: string;
  players: Players;
  onChange: (change: Partial<LiveChange>) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const [slot, setSlot] = useState<number>();
  const [isOpen, setOpen] = useState(false);
  /** The goalkeeper stays in goal, and nobody else can come on here. */
  const join = (a: Picked, b: Picked) => {
    setSlot(undefined);
    if (!("slot" in a && "slot" in b) || a.slot === 0 || b.slot === 0) return;
    const next = [...starters];
    next[a.slot] = starters[b.slot] ?? null;
    next[b.slot] = starters[a.slot] ?? null;
    onChange({ starters: next });
  };
  const move = (slot: number, x: number, y: number) =>
    onChange({ tactic: moveSlot(tactic, slot, x, y) });
  const dragging = useDrag({ isDisabled: false, onDrop: join, onMove: move });
  const here = slot === undefined ? undefined : players.get(starters[slot] as PersonId);
  const count = countMisplaced(players, tactic, starters);
  if (isOpen && here && slot !== undefined) {
    return (
      <SlotDialog
        key="slot"
        slot={slot}
        tactic={tactic}
        player={here}
        isCaptain={false}
        onTactic={(tactic) => onChange({ tactic })}
        onCaptain={undefined}
        onClose={() => {
          setOpen(false);
          setSlot(undefined);
        }}
      />
    );
  }
  return (
    <Dialog
      key="formation"
      title={tt("live.formationTitle")}
      onClose={onClose}
      footer={<Button onClick={onClose}>{tt("done")}</Button>}
    >
      <SelectField
        label={tt("formation")}
        className="min-h-12"
        value={isAdjusted(tactic) ? "" : tactic.formation}
        onChange={({ target }) => {
          const formation = target.value as FormationName;
          const slots = slotsOf(formation);
          onChange({
            tactic: { ...tactic, formation, slots },
            starters: rearrange(starters, tactic.slots, slots, players),
          });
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
      <PitchEditor
        color={color}
        tactic={tactic}
        starters={starters}
        captainId={null}
        players={players}
        picked={slot === undefined ? undefined : { slot }}
        dragging={dragging}
        onPick={(next) => {
          if (slot === undefined) setSlot(next);
          else if (slot === next) setSlot(undefined);
          else join({ slot }, { slot: next });
        }}
        onMove={move}
      />
      <DragGhost
        color={color}
        dragging={dragging}
        tactic={tactic}
        starters={starters}
        players={players}
      />
      {here ? (
        <div className="flex gap-2 *:flex-1">
          <Button size="sm" onClick={() => setOpen(true)}>
            {tt("open")}
          </Button>
          <Button look="line" size="sm" onClick={() => setSlot(undefined)}>
            {t("action.cancel")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted">{tt("hintLive")}</p>
      )}
      {count > 0 && <p role="status">{tt("liveMisplaced", { count })}</p>}
    </Dialog>
  );
}
