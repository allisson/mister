import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import ptBR from "./pt-BR.json";
import ptBRMarket from "./pt-BR.market.json";
import ptBRPyramid from "./pt-BR.pyramid.json";
import ptBRSeason from "./pt-BR.season.json";
import ptBRTactics from "./pt-BR.tactics.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: typeof ptBR };
  }
}

export function initI18n() {
  return i18next.use(initReactI18next).init({
    lng: "pt-BR",
    resources: {
      "pt-BR": {
        translation: ptBR,
        tactics: ptBRTactics,
        season: ptBRSeason,
        pyramid: ptBRPyramid,
        market: ptBRMarket,
      },
    },
    interpolation: { escapeValue: false }, // React already escapes
  });
}

type Keys<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K extends `${infer Base}_${"zero" | "one" | "other"}`
      ? Base
      : K
    : `${K}.${Keys<T[K]>}`;
}[keyof T & string];
type Text<T> = (key: Keys<T>, values?: Record<string, string | number>) => string;
export type TacticsText = Text<typeof ptBRTactics>;
export type SeasonText = Text<typeof ptBRSeason>;
export type PyramidText = Text<typeof ptBRPyramid>;
export type MarketText = Text<typeof ptBRMarket>;

/**
 * The texts about tactics. They have their own type, because the one of i18next is too deep for
 * TypeScript with this many keys.
 */
export function useTacticsText(): TacticsText {
  const { t } = useTranslation("tactics" as never);
  return t as unknown as TacticsText;
}

/** The texts about matches that count and about seasons. */
export function useSeasonText(): SeasonText {
  const { t } = useTranslation("season" as never);
  return t as unknown as SeasonText;
}

/** The texts about the divisions, their stages and their rules. */
export function usePyramidText(): PyramidText {
  const { t } = useTranslation("pyramid" as never);
  return t as unknown as PyramidText;
}

/** The texts about transfers and contracts. */
export function useMarketText(): MarketText {
  const { t } = useTranslation("market" as never);
  return t as unknown as MarketText;
}
