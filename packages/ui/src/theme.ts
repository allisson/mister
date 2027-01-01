export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];

// The inline script in apps/web/index.html reads the same key before first paint.
export const themeStorageKey = "mister.theme";

export function readTheme(): Theme {
  try {
    const stored = localStorage.getItem(themeStorageKey);
    return themes.find((theme) => theme === stored) ?? "system";
  } catch {
    return "system"; // storage can be blocked by the browser
  }
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    // The choice still applies until the page closes.
  }
}
