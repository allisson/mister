import type { MatchView, StageSummary } from "@mister/simulation";
import { IconButton, type PyramidText, SelectField, usePyramidText } from "@mister/ui";

/** The name of a stage. A regulation from another version of the game can have an unknown one. */
export const stageName = (tp: PyramidText, id: string) =>
  tp(`stage.${id}` as Parameters<PyramidText>[0]);

/** A letter, or the name that the regulation gives. */
export const groupName = (
  tp: PyramidText,
  { index, name }: StageSummary["groups"][number],
): string =>
  name
    ? tp(`group.${name}` as Parameters<PyramidText>[0])
    : tp("group.letter", { letter: String.fromCharCode(65 + index) });

/** Where a match is in its competition: its matchday, or the stage and the leg. */
export function useMatchdayName() {
  const tp = usePyramidText();
  return ({ stage }: Pick<MatchView, "stage">) => {
    const values = { stage: stageName(tp, stage.id), matchday: stage.matchday };
    if (stage.type === "knockout") {
      return tp(stage.matchday === 1 ? "matchday.first" : "matchday.second", values);
    }
    return tp(stage.isFirst ? "matchday.plain" : "matchday.stage", values);
  };
}

/** A list of options with arrows to the ones beside. */
export function Stepper<T extends string | number>({
  label,
  previous,
  next,
  options,
  value,
  onChange,
}: {
  label: string;
  previous: string;
  next: string;
  options: readonly { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const index = options.findIndex((option) => option.value === value);
  const move = (step: -1 | 1) => {
    const option = options[index + step];
    if (option) onChange(option.value);
  };
  return (
    <div className="flex gap-2">
      <IconButton icon="back" label={previous} disabled={index <= 0} onClick={() => move(-1)} />
      <SelectField
        label={label}
        className="min-w-0 flex-1 text-center"
        value={value}
        onChange={({ target }) => {
          const option = options[target.selectedIndex];
          if (option) onChange(option.value);
        }}
      >
        {options.map(({ value, text }) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </SelectField>
      <IconButton
        icon="next"
        label={next}
        disabled={index >= options.length - 1}
        onClick={() => move(1)}
      />
    </div>
  );
}

/** Buttons of which one is on. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: readonly { value: T; text: string }[];
  /** None is on when it is not among the options. */
  value: T | undefined;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own border and legend
    <div role="group" aria-label={label} className={`flex flex-wrap gap-1.5 ${className}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className="min-h-11 cursor-pointer rounded-lg border border-line bg-surface px-3 text-[0.9375rem] font-semibold aria-pressed:border-accent aria-pressed:bg-info"
        >
          {option.text}
        </button>
      ))}
    </div>
  );
}
