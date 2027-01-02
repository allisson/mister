const dark = "#0b1f3a";

/** Relative luminance of a #RRGGBB color, as WCAG defines it. */
function luminance(color: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** The text color that reads best on a club's color, whatever a pack chose. */
export function textOn(color: string): string {
  const background = luminance(color) + 0.05;
  return 1.05 / background >= background / (luminance(dark) + 0.05) ? "#ffffff" : dark;
}

/** Three letters for a club without room for its name. Hyphens and spaces do not count. */
export const clubCode = (name: string): string =>
  (name.match(/\p{L}/gu) ?? []).slice(0, 3).join("").toLocaleUpperCase("pt-BR");
