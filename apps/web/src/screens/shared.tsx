import type { ClubCard } from "@mister/core";
import type { PlayerRow } from "@mister/simulation";
import { Avatar, Crest, Icon, textOn, useSeasonText, useTranslation } from "@mister/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ageOn, localDate } from "../format";
import { useCareer, useImage } from "../game/GameProvider";

/** One screen: the title of the page, a way back and the content. */
export function Screen({
  title,
  back,
  heading,
  children,
}: {
  title: string;
  back?: { to: string; label: string };
  /** In the place of the plain title. It must contain the h1. */
  heading?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <title>{`${title} · ${t("app.name")}`}</title>
      {back && (
        <Link
          to={back.to}
          className="-mb-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold text-accent"
        >
          <Icon name="back" />
          {back.label}
        </Link>
      )}
      {heading ?? <h1 className="text-2xl font-bold">{title}</h1>}
      {children}
    </div>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ClubCrest({ club, className }: { club: ClubCard; className?: string }) {
  const image = useImage(club.badge);
  return <Crest club={club} image={image} {...(className && { className })} />;
}

export function PlayerFace({
  player,
  club,
  className,
}: {
  player: Pick<PlayerRow, "name"> & { photo?: Parameters<typeof useImage>[0] };
  club: ClubCard | null;
  className?: string;
}) {
  const image = useImage(player.photo);
  return (
    <Avatar
      name={player.name}
      color={club?.primaryColor}
      image={image}
      {...(className && { className })}
    />
  );
}

/** How whole a player is, with a bar that turns red when he is tired. */
export function Fitness({ value }: { value: number }) {
  const { t } = useTranslation();
  const isLow = value < 65;
  return (
    <span
      className={`w-11 shrink-0 text-right text-sm font-bold tabular-nums ${isLow ? "text-danger" : ""}`}
    >
      <span className="sr-only">{t("player.fitness")}: </span>
      {value}%
      <span aria-hidden="true" className="mt-0.5 block h-1 overflow-hidden rounded-full bg-soft">
        <span
          className={`block h-full ${isLow ? "bg-danger" : "bg-accent"}`}
          style={{ width: `${value}%` }}
        />
      </span>
    </span>
  );
}

const cardColors = { yellow: "bg-[#f2c230]", secondYellow: "bg-[#c1121f]", red: "bg-[#c1121f]" };
/** Always beside a text that says the same. */
export const Card = ({ card }: { card: keyof typeof cardColors }) => (
  <span
    aria-hidden="true"
    className={`inline-block h-3.5 w-2.5 shrink-0 rounded-xs border border-black/50 ${cardColors[card]}`}
  />
);

export function SuspendedMark() {
  const ts = useSeasonText();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-alert px-2 py-0.5 text-sm font-bold">
      <Card card="red" />
      {ts("suspended")}
    </span>
  );
}

const tagColors = {
  plain: "bg-soft",
  info: "bg-info",
  warning: "bg-warning",
  danger: "bg-alert",
};
/** A word or two about the state of something. */
export const Tag = ({
  look = "plain",
  children,
}: {
  look?: keyof typeof tagColors;
  children: ReactNode;
}) => (
  <span
    className={`inline-flex shrink-0 rounded-md px-2 py-0.5 text-sm font-bold ${tagColors[look]}`}
  >
    {children}
  </span>
);

/** A few lines of text that open another screen. */
export function RowLink({
  to,
  icon,
  above,
  title,
  detail,
  end,
  onClick,
}: {
  to: string;
  icon?: ReactNode;
  above?: string;
  title: string;
  detail: string;
  /** Before the arrow. */
  end?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Link to={to} onClick={onClick} className="flex min-h-11 items-center gap-3 py-2.5">
      {icon}
      <span className="min-w-0 flex-1">
        {above && <span className="block text-sm text-muted">{above}</span>}
        <span className="block font-bold wrap-anywhere">{title}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      {end && <span className="shrink-0 text-xl">{end}</span>}
      <Icon name="next" className="size-4.5 text-muted" />
    </Link>
  );
}

/** The club's identity across the top of the screen, with the h1. */
export function ClubBand({
  club,
  back,
  children,
}: {
  club: ClubCard;
  back?: { to: string; label: string };
  children: ReactNode;
}) {
  const style = { background: club.primaryColor, color: textOn(club.primaryColor) };
  return (
    <div
      className={`-mx-4 -mt-4 px-4 pb-5 md:-mx-8 md:-mt-8 md:px-8 md:pb-7 ${back ? "pt-1" : "pt-5 md:pt-7"}`}
      style={style}
    >
      {back && (
        <Link
          to={back.to}
          className="inline-flex min-h-11 items-center gap-1 font-semibold focus-visible:outline-current"
        >
          <Icon name="back" />
          {back.label}
        </Link>
      )}
      <div className="flex items-center gap-4">
        <ClubCrest club={club} className="h-21 md:h-30" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl leading-tight font-bold wrap-anywhere">{club.name}</h1>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The date in the open career, and how old people are on it. */
export function useToday() {
  const { clock, timeZone } = useCareer();
  const today = localDate(clock, timeZone);
  return { today, age: (player: Pick<PlayerRow, "birthDate">) => ageOn(today, player.birthDate) };
}

export function Loading() {
  const { t } = useTranslation();
  return <p className="text-muted">{t("screen.loading")}</p>;
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <Screen title={t("screen.notFoundTitle")}>
      <p className="text-muted">{t("screen.notFoundBody")}</p>
      <Link to="/" className="inline-flex min-h-11 items-center text-accent underline">
        {t("screen.backHome")}
      </Link>
    </Screen>
  );
}
