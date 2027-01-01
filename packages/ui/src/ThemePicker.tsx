import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readTheme, setTheme, themes } from "./theme";

export function ThemePicker() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(readTheme);

  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{t("theme.label")}</legend>
      <div className="flex flex-wrap gap-2">
        {themes.map((theme) => (
          <label
            key={theme}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-4 has-checked:border-accent has-checked:font-semibold"
          >
            <input
              type="radio"
              name="theme"
              className="size-4 accent-accent"
              checked={selected === theme}
              onChange={() => {
                setTheme(theme);
                setSelected(theme);
              }}
            />
            {t(`theme.${theme}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
