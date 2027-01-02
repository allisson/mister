import {
  canPlayRole,
  conflictsOf,
  type Level,
  playerInstructions,
  positionOf,
  type Role,
  roleSchema,
  roles,
  type Tactic,
  traitsOf,
} from "@mister/core";
import type { PlanPlayer } from "@mister/simulation";
import { Button, Dialog, Icon, SelectField, useTacticsText, useTranslation } from "@mister/ui";
import { Switch } from "../match/Options";
import { Choice } from "./Choice";
import { changeSlot } from "./moves";

const levels = [-1, 0, 1] as const;

/** What is asked of whoever plays in a slot. */
export function SlotDialog({
  slot,
  tactic,
  player,
  isCaptain,
  onTactic,
  onCaptain,
  onClose,
}: {
  slot: number;
  tactic: Tactic;
  player: PlanPlayer;
  isCaptain: boolean;
  onTactic: (tactic: Tactic) => void;
  /** Undefined during a match, when the captain stays the same. */
  onCaptain: (() => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const place = tactic.slots[slot];
  if (!place) return null;
  const position = positionOf(place, slot);
  const familiarity = player.positions.find((found) => found.position === position)?.level;
  const mastery = player.proficiency[place.role];
  const asked = traitsOf(place);
  const conflicts = conflictsOf(place, tactic.instructions);
  const nameOf = (role: Role) => {
    const level = player.proficiency[role];
    const name = tt(`role.${role}.name`);
    return level
      ? tt("roleOption", {
          role: name,
          level: tt(`proficiency.${level}`).toLocaleLowerCase("pt-BR"),
        })
      : name;
  };
  const facts = [
    [t(`position.${position}`), familiarity ? t(`positionLevel.${familiarity}`) : tt("never")],
    [tt("proficiencyLabel"), tt(`proficiency.${mastery ?? "none"}`)],
    [t("player.fitness"), t("viewer.stats.percent", { value: player.fitness })],
  ];
  return (
    <Dialog
      title={player.name}
      onClose={onClose}
      footer={
        <>
          <Button look="line" onClick={() => onTactic(changeSlot(tactic, slot, { traits: {} }))}>
            {tt("reset")}
          </Button>
          <Button onClick={onClose}>{tt("done")}</Button>
        </>
      }
    >
      <dl className="grid grid-cols-2 gap-2.5">
        {facts.map(([name, value]) => (
          <div key={name} className="rounded-xl bg-canvas px-3 py-2.5">
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="font-bold first-letter:uppercase">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-1.5 font-bold" aria-hidden="true">
          {tt("roleLabel")}
        </p>
        <SelectField
          label={tt("roleLabel")}
          className="min-h-12 w-full"
          value={place.role}
          onChange={({ target }) =>
            onTactic(changeSlot(tactic, slot, { role: target.value as Role, traits: {} }))
          }
        >
          {roleSchema.options
            .filter((role) => canPlayRole(role, position))
            .map((role) => (
              <option key={role} value={role}>
                {nameOf(role)}
              </option>
            ))}
        </SelectField>
        <p className="mt-1.5 text-sm text-muted">{tt(`role.${place.role}.detail`)}</p>
      </div>
      {conflicts.length > 0 && (
        <div role="status" className="flex gap-2.5 rounded-xl bg-warning px-3.5 py-3">
          <Icon name="warning" className="mt-0.5 size-5" />
          <div>
            <p className="font-bold">{tt("conflict")}</p>
            {conflicts.map(({ trait }) => (
              <p key={trait}>{tt(`conflictText.${trait}`)}</p>
            ))}
          </div>
        </div>
      )}
      {onCaptain && (
        <Switch
          label={tt("captain")}
          detail={tt("captainDetail")}
          isOn={isCaptain}
          // Another one has to take the armband, so it cannot just be taken off.
          onChange={onCaptain}
        />
      )}
      <h3 className="text-lg font-bold">{tt("individual")}</h3>
      {playerInstructions
        .filter((trait) => slot > 0 || trait === "risk")
        .map((trait) => {
          const usual: Level = roles[place.role].traits[trait] ?? 0;
          const isChanged = place.traits[trait] !== undefined;
          return (
            <Choice
              key={trait}
              label={tt(`trait.${trait}`)}
              options={levels.map((value) => ({ value, name: tt(`level.${value}`) }))}
              value={asked[trait] ?? 0}
              detail={
                isChanged
                  ? tt("changed", {
                      level: tt(`level.${usual}`).toLocaleLowerCase("pt-BR"),
                    })
                  : tt("fromRole")
              }
              onChange={(value) => {
                const { [trait]: _, ...traits } = place.traits;
                onTactic(
                  changeSlot(tactic, slot, {
                    traits: value === usual ? traits : { ...traits, [trait]: value },
                  }),
                );
              }}
            />
          );
        })}
    </Dialog>
  );
}
