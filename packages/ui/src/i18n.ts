import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import ptBR from "./pt-BR.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: typeof ptBR };
  }
}

export function initI18n() {
  return i18next.use(initReactI18next).init({
    lng: "pt-BR",
    resources: { "pt-BR": { translation: ptBR } },
    interpolation: { escapeValue: false }, // React already escapes
  });
}
