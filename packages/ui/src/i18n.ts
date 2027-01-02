import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import ptBR from "./pt-BR.json";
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
    resources: { "pt-BR": { translation: ptBR, tactics: ptBRTactics } },
    interpolation: { escapeValue: false }, // React already escapes
  });
}

type Keys<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K extends `${infer Base}_${"one" | "other"}`
      ? Base
      : K
    : `${K}.${Keys<T[K]>}`;
}[keyof T & string];
export type TacticsText = (
  key: Keys<typeof ptBRTactics>,
  values?: Record<string, string | number>,
) => string;

/**
 * The texts about tactics. They have their own type, because the one of i18next is too deep for
 * TypeScript with this many keys.
 */
export function useTacticsText(): TacticsText {
  const { t } = useTranslation("tactics" as never);
  return t as unknown as TacticsText;
}
