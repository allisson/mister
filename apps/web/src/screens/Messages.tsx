import type { MessageItem } from "@mister/simulation";
import {
  Button,
  buttonClass,
  Icon,
  List,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { calendarDate, localDate, monthName, shortDate, shortName } from "../format";
import { useAnswer, useCareer, useGame } from "../game/GameProvider";
import { ChampionBand } from "./Competition";
import { seasonPath } from "./season/paths";
import { groupName } from "./season/stages";
import { Loading, NotFound, PlayerFace, RowLink, Screen, Section, useToday } from "./shared";

type Subject =
  | "contractsEnding"
  | "contractsRenewed"
  | "newYear"
  | "leagueEnded"
  | "leagueNotHeld"
  | "suspended";

const hasSummary = (type: Subject): type is "contractsEnding" | "contractsRenewed" | "suspended" =>
  ["contractsEnding", "contractsRenewed", "suspended"].includes(type);

/** The texts of a message, which the game stores only as a type. */
export function useMessageText() {
  const { t } = useTranslation();
  const tp = usePyramidText();
  const { timeZone } = useCareer();
  return ({ type, at, result }: Pick<MessageItem, "type" | "at" | "result">, count: number) => {
    const year = localDate(at, timeZone).slice(0, 4);
    const subject = type as Subject;
    if (subject === "leagueEnded" && result) {
      const { name, season, champion, standing, run, clubs, nextFrom, hasMoves } = result;
      const next = season + 1;
      const from = monthName(Date.parse(`${next}-${nextFrom}T12:00Z`), "UTC").toLowerCase();
      const points = standing && t("league.points", { count: standing.points });
      const own = [
        standing &&
          points &&
          (run?.group
            ? tp("message.position", {
                position: standing.position,
                points,
                stage: groupName(tp, run.group),
              })
            : t("message.body.leagueEndedOwn", { position: standing.position, points })),
        (run?.status === "promoted" || run?.status === "relegated") &&
          tp(`message.${run.status}`, { to: run.to ?? "" }),
        hasMoves ? tp("message.next", { from }) : t("message.body.leagueEnded", { from, clubs }),
      ];
      return {
        year,
        date: shortDate(at, timeZone),
        subject: t("message.subject.leagueEnded", { name, season }),
        summary: champion
          ? t("message.summary.leagueEnded", { club: shortName(champion.name) })
          : "",
        body: own.filter(Boolean).join(" "),
      };
    }
    return {
      year,
      date: shortDate(at, timeZone),
      subject: t(`message.subject.${subject}`, { year, count }),
      summary: hasSummary(subject) ? t(`message.summary.${subject}`, { count }) : "",
      body: t(`message.body.${subject as Exclude<Subject, "leagueEnded">}`, { count, year }),
    };
  };
}

function MessageRows({ messages }: { messages: MessageItem[] }) {
  const { t } = useTranslation();
  const textOf = useMessageText();
  return (
    <List>
      {messages.map((message) => {
        const { subject, date, summary } = textOf(message, message.count);
        return (
          <li key={message.id}>
            <Link
              to={`/mensagens/${message.id}`}
              className="flex min-h-11 items-center gap-3 py-2.5"
            >
              <Icon
                name="message"
                className={`size-5.5 ${message.read ? "text-muted" : "text-accent"}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span
                    className={`min-w-0 flex-1 wrap-anywhere ${message.read ? "" : "font-bold"}`}
                  >
                    {subject}
                  </span>
                  {!message.read && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-sm font-bold text-on-accent">
                      {t("message.new")}
                    </span>
                  )}
                </span>
                <span className="block text-sm text-muted">{date}</span>
                {summary && <span className="block text-sm text-muted">{summary}</span>}
              </span>
              <Icon name="next" className="size-4.5 text-muted" />
            </Link>
          </li>
        );
      })}
    </List>
  );
}

/** On Home: only what the manager has not read. */
export function NewMessages() {
  const { t } = useTranslation();
  const unread = useAnswer((game) => game.messages())?.filter(({ read }) => !read);
  return (
    <Section
      title={t("message.title")}
      action={
        <Link to="/mensagens" className={`-my-2 ${buttonClass("text", "sm")}`}>
          {t("message.seeAll")}
        </Link>
      }
    >
      {unread && unread.length > 0 ? (
        <MessageRows messages={unread} />
      ) : (
        <p className="text-muted">{t("message.none")}</p>
      )}
    </Section>
  );
}

function useRead() {
  const { attempt, send, refresh } = useGame();
  return async (ids: number[]) => {
    await attempt(() => send("ReadMessages", { ids }));
    await refresh();
  };
}

export function Messages() {
  const { t } = useTranslation();
  const { readOnly } = useCareer();
  const messages = useAnswer((game) => game.messages());
  const read = useRead();
  if (!messages) return <Loading />;
  const unread = messages.filter(({ read }) => !read).map(({ id }) => id);
  return (
    <Screen
      title={t("message.title")}
      back={{ to: "/", label: t("nav.home") }}
      heading={
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
          <h1 className="text-2xl font-bold">{t("message.title")}</h1>
          {unread.length > 0 && !readOnly && (
            <Button look="text" size="sm" onClick={() => read(unread)}>
              {t("message.readAll")}
            </Button>
          )}
        </div>
      }
    >
      {messages.length > 0 ? (
        <MessageRows messages={messages} />
      ) : (
        <p className="text-muted">{t("message.empty")}</p>
      )}
    </Screen>
  );
}

export function Message() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { club, readOnly } = useCareer();
  const { age } = useToday();
  const id = Number(useParams().id);
  const message = useAnswer((game) => game.message(id), String(id));
  const textOf = useMessageText();
  const read = useRead();
  const isUnread = message?.read === false && !readOnly;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `read` is new on every render
  useEffect(() => {
    if (isUnread) read([id]);
  }, [isUnread, id]);

  if (message === undefined) return <Loading />;
  if (!message) return <NotFound />;
  const { subject, date, body, year } = textOf(message, message.players.length);
  const { result } = message;
  const isContract = message.type.startsWith("contracts");
  const isRenewed = message.type === "contractsRenewed";
  // A player whose contract changed since still shows the date that the message was about.
  const end = (current: string | undefined) =>
    !isRenewed && current?.startsWith(year) ? current : `${Number(year) + Number(isRenewed)}-12-31`;
  return (
    <Screen title={subject} back={{ to: "/mensagens", label: t("message.title") }}>
      <p className="-mt-3 text-sm text-muted">{date}</p>
      {result?.champion && (
        <ChampionBand
          club={result.champion}
          season={result.season}
          points={result.championPoints}
        />
      )}
      <p className="whitespace-pre-line">{body}</p>
      {result && (
        <Link
          to={seasonPath({ competitionId: result.id, season: result.season })}
          className={buttonClass("line")}
        >
          {ts("report.seeSeason")}
        </Link>
      )}
      {message.players.length > 0 && (
        <List>
          {message.players.map((player) => (
            <li key={player.id}>
              <RowLink
                to={`/jogadores/${player.id}`}
                icon={<PlayerFace player={player} club={club} />}
                title={player.name}
                detail={[
                  player.positions[0] && t(`positionShort.${player.positions[0].position}`),
                  t("unit.years", { count: age(player) }),
                  isContract &&
                    t("message.until", { date: calendarDate(end(player.contract?.end)) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            </li>
          ))}
        </List>
      )}
    </Screen>
  );
}
