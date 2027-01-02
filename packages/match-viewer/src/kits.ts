export interface Kit {
  shirt: string;
  shorts: string;
}

export interface Kits {
  home: Kit;
  away: Kit;
  keepers: { home: string; away: string };
}

type Colors = readonly [primary: string, secondary: string];

/** How different two #RRGGBB colors look, from 0 to about 765. */
function contrast(a: string, b: string): number {
  const channel = (color: string, start: number) =>
    Number.parseInt(color.slice(start, start + 2), 16);
  const square = (start: number) => (channel(a, start) - channel(b, start)) ** 2;
  return Math.sqrt(2 * square(1) + 4 * square(3) + 3 * square(5));
}

const clear = 230;
const keeperShirts = ["#f6d21c", "#ff7a1a", "#19c3d6", "#e254b8", "#111111"];

/** The home team wears its colors, and the away team changes when they would be confused. */
export function chooseKits(home: Colors, away: Colors): Kits {
  const shirts: Colors[] = [away, [away[1], away[0]], ["#f4f4f4", away[0]], ["#1a1a1a", away[0]]];
  const [shirt, shorts] = shirts.find(([shirt]) => contrast(shirt, home[0]) > clear) ?? away;
  const difference = (color: string) => Math.min(contrast(color, home[0]), contrast(color, shirt));
  const [first = "#f6d21c", second = first] = [...keeperShirts].sort(
    (a, b) => difference(b) - difference(a),
  );
  return {
    home: { shirt: home[0], shorts: home[1] },
    away: { shirt, shorts },
    keepers: { home: first, away: second },
  };
}
