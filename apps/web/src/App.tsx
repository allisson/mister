import { ThemePicker, useTranslation } from "@mister/ui";
import type { ReactNode } from "react";
import { Link, NavLink, Route, Routes } from "react-router";

const destinations = [
  { key: "home", path: "/", icon: "M4 11 12 4l8 7v9h-5v-6H9v6H4z" },
  {
    key: "squad",
    path: "/elenco",
    icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5c2.5.8 4 2.7 4 5.5",
  },
  {
    key: "tactics",
    path: "/tatica",
    icon: "M4 3h16v18H4zM4 12h16M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM9 3v3h6V3M9 21v-3h6v3",
  },
  { key: "calendar", path: "/calendario", icon: "M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5" },
  { key: "more", path: "/mais", icon: "M4 7h16M4 12h16M4 17h16" },
] as const;

function Screen({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <title>{`${title} · ${t("app.name")}`}</title>
      <h1 className="mb-4 text-2xl font-bold">{title}</h1>
      {children}
    </>
  );
}

function Navigation() {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t("nav.label")}
      className="order-last bg-navy pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white md:order-none md:w-56 md:shrink-0 md:p-3"
    >
      <ul className="flex md:flex-col md:gap-1">
        {destinations.map(({ key, path, icon }) => (
          <li key={key} className="min-w-0 flex-1 md:flex-none">
            <NavLink
              to={path}
              end
              className="flex min-h-14 flex-col items-center justify-center gap-1 border-t-4 border-transparent px-0.5 text-center text-[0.6875rem] wrap-anywhere aria-[current=page]:border-[#4cc383] aria-[current=page]:font-bold md:min-h-11 md:flex-row md:justify-start md:gap-3 md:border-t-0 md:border-l-4 md:px-3 md:text-base"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-5 shrink-0 fill-none stroke-current stroke-2"
              >
                <path d={icon} />
              </svg>
              {t(`nav.${key}`)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function App() {
  const { t } = useTranslation();
  const needsCareer = <p className="text-muted">{t("screen.needsCareer")}</p>;

  return (
    <div className="flex h-dvh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-surface focus:p-3"
      >
        {t("app.skipToContent")}
      </a>
      <header className="bg-navy px-[max(1rem,env(safe-area-inset-left))] pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-lg font-bold text-white">
        {t("app.name")}
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Navigation />
        <main
          id="content"
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-8"
        >
          <Routes>
            {destinations.map(({ key, path }) => (
              <Route
                key={key}
                path={path}
                element={
                  <Screen title={t(`nav.${key}`)}>
                    {key === "more" ? <ThemePicker /> : needsCareer}
                  </Screen>
                }
              />
            ))}
            <Route
              path="*"
              element={
                <Screen title={t("screen.notFoundTitle")}>
                  <p className="mb-4 text-muted">{t("screen.notFoundBody")}</p>
                  <Link to="/" className="inline-flex min-h-11 items-center text-accent underline">
                    {t("screen.backHome")}
                  </Link>
                </Screen>
              }
            />
          </Routes>
        </main>
      </div>
    </div>
  );
}
