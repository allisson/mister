import { type Lineup, type Position, positionOf, type Tactic } from "@mister/core";
import { textOn, useSeasonText, useTacticsText, useTranslation } from "@mister/ui";
import {
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { comfort, type PersonId, type Picked, type Players } from "./moves";

// Where a place of the formation is drawn, in percent. The team attacks upwards.
const topOf = (x: number) => 92 - x * 100;
const leftOf = (y: number) => 9 + y * 82;

/** The last name, with an initial only when somebody else has it too. */
export function shirtName(id: PersonId, players: Players): string {
  const name = players.get(id)?.name ?? id;
  const words = name.split(" ");
  const last = words.at(-1) ?? name;
  if (words.length === 1) return name;
  const isShared = [...players.values()].some(
    (other) => other.id !== id && other.name.endsWith(` ${last}`),
  );
  return isShared ? `${[...name][0]}. ${last}` : last;
}

interface Drag {
  what: Picked;
  x: number;
  y: number;
  /** A finger that barely moved is still a tap. */
  isMoving: boolean;
  startX: number;
  startY: number;
}

/** What dragging needs from the elements: `data-slot` on places, `data-player` on rows. */
export function useDrag({
  isDisabled,
  onDrop,
  onMove,
}: {
  isDisabled: boolean;
  onDrop: (what: Picked, on: Picked) => void;
  /** A place let go on a free part of the pitch. */
  onMove: (slot: number, x: number, y: number) => void;
}) {
  const pitch = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const isTap = useRef(true);
  const current = useRef(drag);
  current.current = drag;
  const actions = useRef({ onDrop, onMove });
  actions.current = { onDrop, onMove };
  const isActive = drag !== undefined;

  useEffect(() => {
    if (!isActive) return;
    const move = ({ clientX, clientY }: PointerEvent) =>
      setDrag((drag) => {
        if (!drag) return drag;
        const away = Math.hypot(clientX - drag.startX, clientY - drag.startY);
        const isMoving = drag.isMoving || away > 7;
        if (isMoving) isTap.current = false;
        return { ...drag, x: clientX, y: clientY, isMoving };
      });
    const drop = ({ clientX, clientY }: PointerEvent) => {
      const { what, isMoving } = current.current as Drag;
      setDrag(undefined);
      // The click that follows belongs to the drag.
      setTimeout(() => {
        isTap.current = true;
      });
      const area = pitch.current?.getBoundingClientRect();
      if (!isMoving || !area) return;
      const under = document.elementFromPoint(clientX, clientY);
      const on = under?.closest<HTMLElement>("[data-slot], [data-player]")?.dataset;
      if (on?.slot !== undefined) {
        const slot = Number(on.slot);
        if (!("slot" in what) || what.slot !== slot) {
          actions.current.onDrop(what, { slot });
          return;
        }
      } else if (on?.player) {
        actions.current.onDrop(what, { id: on.player as PersonId });
        return;
      }
      const left = ((clientX - area.left) / area.width) * 100;
      const top = ((clientY - area.top) / area.height) * 100;
      const isInside = left > 0 && left < 100 && top > 0 && top < 100;
      if ("slot" in what && isInside) {
        actions.current.onMove(what.slot, (92 - top) / 100, (left - 9) / 82);
      }
    };
    const cancel = () => setDrag(undefined);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [isActive]);

  return {
    pitch,
    drag: drag?.isMoving ? drag : undefined,
    /** Whether a click was not the end of a drag. */
    isTap: () => isTap.current,
    start: (what: Picked) => (event: ReactPointerEvent) => {
      if (isDisabled || event.button !== 0) return;
      const { clientX, clientY } = event;
      setDrag({
        what,
        x: clientX,
        y: clientY,
        startX: clientX,
        startY: clientY,
        isMoving: false,
      });
    },
  };
}
export type Dragging = ReturnType<typeof useDrag>;

function Shirt({
  color,
  position,
  name,
  isCaptain = false,
  isMisplaced = false,
  isPicked = false,
  isEmpty = false,
  isSuspended = false,
}: {
  color: string;
  position: Position;
  name: string;
  isCaptain?: boolean;
  isMisplaced?: boolean;
  isPicked?: boolean;
  isEmpty?: boolean;
  isSuspended?: boolean;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const isKeeper = position === "goalkeeper";
  const background = isEmpty ? undefined : isKeeper ? "#1b1b1b" : color;
  return (
    <>
      <span
        className={`relative flex size-11 items-center justify-center rounded-full text-[0.8125rem] font-extrabold ${isMisplaced ? "border-4 border-[#ffb4ab]" : "border-2 border-white"} ${isEmpty ? "border-dashed bg-navy/60" : ""} ${isPicked ? "outline-4 outline-[#f6d21c]" : ""}`}
        style={{ background, color: background ? textOn(background) : "#ffffff" }}
      >
        {t(`positionShort.${position}`)}
        {isCaptain && (
          <span className="absolute -top-1.5 -right-2 flex size-4.5 items-center justify-center rounded-full bg-[#f6d21c] text-xs text-navy">
            {tt("captainMark")}
          </span>
        )}
        {isSuspended && (
          <span className="absolute -right-2 -bottom-1 h-5 w-3.5 rounded-xs border-2 border-white bg-[#c1121f]" />
        )}
        {isMisplaced && (
          <span className="absolute -top-1.5 -left-2 flex size-4.5 items-center justify-center rounded-full bg-white text-xs text-[#8a1c13]">
            !
          </span>
        )}
      </span>
      <span className="max-w-full truncate rounded-md bg-navy/90 px-1 text-xs leading-4.5 font-semibold text-white min-[24rem]:px-1.5">
        {name}
      </span>
    </>
  );
}
const shirt = "flex w-15 flex-col items-center gap-0.5 min-[24rem]:w-19.5";

/** The formation, with who plays in each place. */
export function PitchEditor({
  color,
  tactic,
  starters,
  captainId,
  players,
  picked,
  dragging,
  onPick,
  onMove,
}: {
  /** Of the shirts. */
  color: string;
  tactic: Tactic;
  starters: Lineup["starters"];
  captainId: PersonId | null;
  players: Players;
  picked: Picked | undefined;
  dragging: Dragging;
  onPick: (slot: number) => void;
  onMove: (slot: number, x: number, y: number) => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const ts = useSeasonText();
  const { pitch, drag, isTap, start } = dragging;
  const arrows = (slot: number) => (event: KeyboardEvent) => {
    const step = {
      ArrowUp: [0.02, 0],
      ArrowDown: [-0.02, 0],
      ArrowLeft: [0, -0.03],
      ArrowRight: [0, 0.03],
    }[event.key];
    const place = tactic.slots[slot];
    if (!step || !place || slot === 0) return;
    event.preventDefault();
    onMove(slot, place.x + (step[0] ?? 0), place.y + (step[1] ?? 0));
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would look like a form
    <div
      ref={pitch}
      role="group"
      aria-label={tt("pitch")}
      className="relative aspect-4/5 max-h-140 w-full overflow-hidden rounded-xl bg-[repeating-linear-gradient(0deg,#2f7a35_0_10%,#36833c_10%_20%)]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 80 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full fill-none stroke-white/55"
        strokeWidth="0.5"
      >
        <path d="M2 2H78V98H2ZM2 46H78M20 98V84H60V98M31 98V92H49V98M32 84Q40 78 48 84M28 46a12 9 0 0 0 24 0a12 9 0 0 0-24 0M20 2V12H60V2" />
      </svg>
      {tactic.slots.map((place, slot) => {
        const id = starters[slot] ?? null;
        const position = positionOf(place, slot);
        const player = id ? players.get(id) : undefined;
        const level = player?.positions.find((found) => found.position === position)?.level;
        const isPicked = !!picked && "slot" in picked && picked.slot === slot;
        const isDragged = drag && "slot" in drag.what && drag.what.slot === slot;
        const isCaptain = id !== null && id === captainId;
        const label = [
          `${t(`position.${position}`)}: ${player?.name ?? tt("vacant")}`,
          player && (level ? t(`positionLevel.${level}`) : tt("never")),
          place.role !== "standard" && tt(`role.${place.role}.name`),
          isCaptain && tt("captainSuffix"),
          player?.isSuspended && ts("suspended"),
        ];
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: the index is what identifies a slot
            key={slot}
            type="button"
            data-slot={slot}
            aria-pressed={isPicked}
            aria-label={label.filter(Boolean).join(", ")}
            className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-lg focus-visible:outline-white ${shirt} ${isDragged ? "opacity-30" : ""}`}
            style={{ left: `${leftOf(place.y)}%`, top: `${topOf(place.x)}%` }}
            onPointerDown={start({ slot })}
            onKeyDown={arrows(slot)}
            onClick={() => isTap() && onPick(slot)}
          >
            <Shirt
              color={color}
              position={position}
              name={id ? shirtName(id, players) : tt("vacancy")}
              isCaptain={isCaptain}
              isMisplaced={!!player && comfort(player, position) < 2}
              isPicked={isPicked}
              isEmpty={!id}
              isSuspended={player?.isSuspended ?? false}
            />
          </button>
        );
      })}
    </div>
  );
}

/** What follows the finger. Inside a dialog it has to be drawn there, above everything. */
export function DragGhost({
  color,
  dragging: { drag, pitch },
  tactic,
  starters,
  players,
}: {
  color: string;
  dragging: Dragging;
  tactic: Tactic;
  starters: Lineup["starters"];
  players: Players;
}): ReactNode {
  if (!drag) return null;
  const { what, x, y } = drag;
  const id = "slot" in what ? starters[what.slot] : what.id;
  const place = "slot" in what ? tactic.slots[what.slot] : undefined;
  const position =
    place && "slot" in what
      ? positionOf(place, what.slot)
      : (id && players.get(id)?.positions[0]?.position) || "centralMidfield";
  return createPortal(
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 ${shirt}`}
      style={{ left: x, top: y }}
    >
      <Shirt color={color} position={position} name={id ? shirtName(id, players) : ""} isPicked />
    </div>,
    pitch.current?.closest("dialog") ?? document.body,
  );
}
