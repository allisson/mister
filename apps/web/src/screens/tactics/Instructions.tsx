import type { Tactic, TeamInstruction, TeamInstructions } from "@mister/core";
import { Button, Icon, useTacticsText } from "@mister/ui";
import { useState } from "react";
import { Choice } from "./Choice";

export const firstInstructions = ["mentality", "tempo", "width", "line", "pressing"] as const;
const others = [
  "marking",
  "passing",
  "side",
  "transition",
  "offsideTrap",
  "time",
  "freedom",
  "buildup",
] as const;
const levels = [-1, 0, 1] as const;
const mentalities = [-2, ...levels, 2] as const;

export function InstructionChoices({
  names,
  instructions,
  onChange,
}: {
  names: readonly TeamInstruction[];
  instructions: TeamInstructions;
  onChange: (instructions: TeamInstructions) => void;
}) {
  const tt = useTacticsText();
  return names.map((name) => {
    const choice =
      name === "mentality"
        ? {
            value: instructions.mentality,
            options: mentalities.map((value) => ({
              value,
              name: tt(`team.mentality.${value}.name`),
            })),
            detail: tt(`team.mentality.${instructions.mentality}.detail`),
          }
        : {
            value: instructions[name],
            options: levels.map((value) => ({
              value,
              name: tt(`team.${name}.${value}.name`),
            })),
            detail: tt(`team.${name}.${instructions[name]}.detail`),
          };
    return (
      <div key={name} className={name === "mentality" ? "col-span-full" : ""}>
        <Choice
          label={tt(`team.${name}.label`)}
          {...choice}
          onChange={(value) => onChange({ ...instructions, [name]: value })}
        />
      </div>
    );
  });
}

export function Instructions({
  tactic,
  onChange,
}: {
  tactic: Tactic;
  onChange: (tactic: Tactic) => void;
}) {
  const tt = useTacticsText();
  const [hasMore, setMore] = useState(false);
  return (
    <div className="grid gap-x-4 gap-y-5.5 md:grid-cols-2">
      <InstructionChoices
        names={hasMore ? [...firstInstructions, ...others] : firstInstructions}
        instructions={tactic.instructions}
        onChange={(instructions) => onChange({ ...tactic, instructions })}
      />
      <Button
        look="line"
        className="col-span-full justify-self-start"
        aria-expanded={hasMore}
        onClick={() => setMore(!hasMore)}
      >
        <Icon name={hasMore ? "up" : "down"} />
        {tt(hasMore ? "less" : "more")}
      </Button>
    </div>
  );
}
