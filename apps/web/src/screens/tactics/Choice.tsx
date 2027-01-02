import { SelectField } from "@mister/ui";
import { useId } from "react";

/** One choice of a few, side by side. With many options it is a list on a narrow screen. */
export function Choice<T extends number>({
  label,
  options,
  value,
  detail,
  onChange,
}: {
  label: string;
  options: readonly { value: T; name: string }[];
  value: T;
  detail: string;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const isLong = options.length > 3;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 font-bold">{label}</legend>
      {isLong && (
        <SelectField
          label={label}
          className="min-h-12 w-full md:hidden"
          value={value}
          onChange={({ target }) => onChange(Number(target.value) as T)}
        >
          {options.map(({ value, name }) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </SelectField>
      )}
      <div
        className={`divide-x divide-soft overflow-hidden rounded-lg border border-line bg-surface ${isLong ? "hidden md:flex" : "flex"}`}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className="relative flex min-h-11.5 flex-1 cursor-pointer items-center justify-center px-1 text-center text-sm leading-tight font-semibold has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-3 has-focus-visible:-outline-offset-5 has-focus-visible:outline-accent has-checked:has-focus-visible:outline-on-accent"
          >
            <input
              type="radio"
              name={id}
              className="absolute inset-0 cursor-pointer appearance-none outline-none"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.name}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-sm text-muted">{detail}</p>
    </fieldset>
  );
}
