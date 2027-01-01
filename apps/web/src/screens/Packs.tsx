import type { PackProblem } from "@mister/data-packs";
import {
  Button,
  Dialog,
  FileButton,
  Icon,
  IconButton,
  List,
  Panel,
  useTranslation,
} from "@mister/ui";
import { type DragEvent, type ReactNode, useState } from "react";
import { number } from "../format";
import { useAnswer, useGame } from "../game/GameProvider";
import type {
  PackPreview,
  PackResult,
  PackSubject,
  PackSummary,
  PreviewValue,
} from "../game/service";
import { ClubCrest, Loading, Screen, Section } from "./shared";

type Step =
  | { name: "list" }
  | { name: "reading" }
  | { name: "preview"; preview: PackPreview }
  | { name: "refused"; problems: PackProblem[]; file?: string };

export function Packs() {
  const { t } = useTranslation();
  const { game, attempt, say } = useGame();
  const [step, setStep] = useState<Step>({ name: "list" });
  const [changes, setChanges] = useState(0);
  const packs = useAnswer((game) => game.packs(), String(changes));
  const toList = () => setStep({ name: "list" });

  async function choose(file: File) {
    setStep({ name: "reading" });
    const result = await attempt(() => game.previewPack(file));
    if (!result) toList();
    else if (result.ok) setStep({ name: "preview", preview: result.value });
    else setStep({ name: "refused", problems: result.problems, file: file.name });
  }

  async function change(work: () => Promise<PackResult<null>>, message?: string) {
    const result = await attempt(work);
    setChanges((count) => count + 1);
    if (result && !result.ok) return setStep({ name: "refused", problems: result.problems });
    toList();
    if (result && message) say(message);
  }

  if (step.name === "reading") return <p role="status">{t("packs.reading")}</p>;
  if (step.name === "refused") {
    return <Refused {...step} onBack={toList} onFile={choose} />;
  }
  if (step.name === "preview") {
    return (
      <Preview
        preview={step.preview}
        onCancel={toList}
        onInstall={() => change(() => game.installPack(), t("packs.installed"))}
      />
    );
  }
  return (
    <Screen title={t("packs.title")} back={{ to: "/mais", label: t("nav.more") }}>
      <div className="grid items-start gap-4 md:grid-cols-2 md:gap-8">
        <div className="flex min-w-0 flex-col gap-4">
          <Note title={t("packs.onlyNewTitle")}>{t("packs.onlyNewBody")}</Note>
          {packs ? (
            <PackList
              packs={packs}
              onMove={(id, step) => change(() => game.movePack(id, step))}
              onRemove={(id) => change(() => game.removePack(id))}
            />
          ) : (
            <Loading />
          )}
        </div>
        <DropArea onFile={choose} />
      </div>
    </Screen>
  );
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl bg-info px-4 py-3.5">
      <Icon name="check" className="mt-0.5 size-5.5" />
      <div>
        <p className="font-bold">{title}</p>
        <p>{children}</p>
      </div>
    </div>
  );
}

function DropArea({ onFile }: { onFile: (file: File) => void }) {
  const { t } = useTranslation();
  const [isOver, setOver] = useState(false);
  const allow = (event: DragEvent) => {
    event.preventDefault();
    setOver(true);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dragging is an extra, and the button inside does the same
    <div
      data-testid="drop-area"
      onDragEnter={allow}
      onDragOver={allow}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      className={`flex flex-col gap-3 rounded-xl md:min-h-80 md:items-center md:justify-center md:border-2 md:border-dashed md:border-accent md:p-6 md:text-center ${isOver ? "bg-info" : ""}`}
    >
      <Icon name="file" className="hidden size-10 text-accent md:block" />
      <p className="hidden text-xl font-bold md:block">{t("packs.drop")}</p>
      <FileButton onFile={onFile}>{t("packs.choose")}</FileButton>
      <p className="text-muted">{t("packs.limits")}</p>
    </div>
  );
}

function PackList({
  packs,
  onMove,
  onRemove,
}: {
  packs: PackSummary[];
  onMove: (id: string, step: -1 | 1) => void;
  onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [removing, setRemoving] = useState<PackSummary>();
  if (packs.length === 0) return <p className="text-muted">{t("packs.empty")}</p>;
  return (
    <>
      <List>
        {packs.map((pack, index) => (
          <li key={pack.id} className="flex items-center gap-2 py-3.5">
            <div className="min-w-0 flex-1">
              <p className="font-bold wrap-anywhere">{pack.name}</p>
              <p className="text-sm text-muted">{t("packs.version", { version: pack.version })}</p>
            </div>
            <IconButton
              icon="up"
              label={t("packs.moveUp", { name: pack.name })}
              disabled={index === 0}
              onClick={() => onMove(pack.id, -1)}
            />
            <IconButton
              icon="down"
              label={t("packs.moveDown", { name: pack.name })}
              disabled={index === packs.length - 1}
              onClick={() => onMove(pack.id, 1)}
            />
            <IconButton
              icon="trash"
              label={t("packs.remove", { name: pack.name })}
              onClick={() => setRemoving(pack)}
            />
          </li>
        ))}
      </List>
      <p className="text-muted">{t("packs.order")}</p>
      {removing && (
        <Dialog title={t("packs.removeTitle")} onClose={() => setRemoving(undefined)}>
          <p>{t("packs.removeBody", { name: removing.name })}</p>
          <div className="flex gap-2.5">
            <Button look="line" className="flex-1" onClick={() => setRemoving(undefined)}>
              {t("action.cancel")}
            </Button>
            <Button
              look="danger"
              className="flex-1"
              onClick={() => {
                setRemoving(undefined);
                onRemove(removing.id);
              }}
            >
              {t("packs.removeAction")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function BackToList({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button look="text" className="-mb-2 -ml-4 self-start font-semibold!" onClick={onClick}>
      <Icon name="back" />
      {t("packs.title")}
    </Button>
  );
}

/** Names of fields and collections come from the pack, so some have no translation. */
function useLabels() {
  const { i18n } = useTranslation();
  const label = (group: string, key: string) =>
    i18n.exists(`${group}.${key}`) ? String(i18n.t(`${group}.${key}` as never)) : key;
  return {
    problem: (reason: string) => label("packProblem", reason),
    collection: (name: string) => label("packCollection", name),
    /** "facilities.training" becomes "Estrutura". */
    field: (path: string) => label("packField", path.split(".")[0] ?? path),
  };
}

function Preview({
  preview: { pack, replaces, conflicts, changes, totals },
  onCancel,
  onInstall,
}: {
  preview: PackPreview;
  onCancel: () => void;
  onInstall: () => void;
}) {
  const { t } = useTranslation();
  const labels = useLabels();
  const [isInstalling, setInstalling] = useState(false);
  const truncated = (shown: unknown[], total: number) =>
    shown.length < total && (
      <p className="text-muted">{t("packs.truncated", { count: shown.length })}</p>
    );
  return (
    <>
      <div className="flex flex-col gap-2">
        <BackToList onClick={onCancel} />
      </div>
      <Screen title={pack.name}>
        <p className="-mt-3 text-sm text-muted">{t("packs.version", { version: pack.version })}</p>
        <p>
          {t("packs.notInstalled")} {replaces && t("packs.replaces", { version: replaces })}
        </p>
        {conflicts.length > 0 && (
          <Section title={t("packs.conflicts", { count: totals.conflicts })}>
            <List>
              {conflicts.map(({ lost, won, field, ...subject }) => (
                <li key={`${subject.id}/${field}`} className="flex flex-col gap-1.5 py-3.5">
                  <Subject subject={subject} detail={labels.field(field)} />
                  <p className="text-sm text-muted">
                    {t("packs.wants", { pack: lost.pack })} <Value value={lost.value} />
                  </p>
                  <p className="text-sm font-bold">
                    {t("packs.wants", { pack: won.pack })} <Value value={won.value} />{" "}
                    {t("packs.wins")}
                  </p>
                </li>
              ))}
            </List>
            {truncated(conflicts, totals.conflicts)}
            <p className="text-muted">{t("packs.conflictHint")}</p>
          </Section>
        )}
        {changes.length > 0 ? (
          <Section title={t("packs.changes", { count: totals.changes })}>
            <List>
              {changes.map(({ kind, fields, ...subject }) => (
                <li
                  key={`${subject.collection}/${subject.id}`}
                  className="flex flex-col gap-2 py-3.5"
                >
                  <Subject
                    subject={subject}
                    detail={[
                      labels.collection(subject.collection),
                      ...(kind === "updated" ? [] : [t(`packs.${kind}`)]),
                    ].join(" · ")}
                  />
                  {fields.map(({ field, before, after }) => (
                    <div key={field} className="text-sm">
                      <p className="text-muted">{labels.field(field)}</p>
                      <p className="wrap-anywhere">
                        {before === undefined && after === undefined ? (
                          t("packs.changed")
                        ) : (
                          <>
                            <Value value={before} /> →{" "}
                            <strong>
                              <Value value={after} />
                            </strong>
                          </>
                        )}
                      </p>
                    </div>
                  ))}
                </li>
              ))}
            </List>
            {truncated(changes, totals.changes)}
          </Section>
        ) : (
          <p>{t("packs.noChanges")}</p>
        )}
        <div className="sticky -bottom-4 -mx-4 -mb-4 flex gap-2.5 border-t border-soft bg-surface px-4 py-3 md:-bottom-8 md:-mx-8 md:-mb-8 md:px-8">
          <Button look="line" className="flex-1 md:flex-none" onClick={onCancel}>
            {t("action.cancel")}
          </Button>
          <Button
            className="flex-1 md:flex-none"
            disabled={isInstalling}
            onClick={() => {
              setInstalling(true);
              onInstall();
            }}
          >
            {t("packs.install")}
          </Button>
        </div>
      </Screen>
    </>
  );
}

function Subject({ subject, detail }: { subject: PackSubject; detail: string }) {
  return (
    <div className="flex items-center gap-3">
      {subject.club && <ClubCrest club={subject.club} className="h-9" />}
      <div className="min-w-0">
        <p className="font-bold wrap-anywhere">{subject.name}</p>
        <p className="text-sm text-muted">{detail}</p>
      </div>
    </div>
  );
}

function Value({ value }: { value: PreviewValue }) {
  const { t } = useTranslation();
  if (value === undefined) return t("packs.none");
  if (typeof value === "boolean") return t(value ? "packs.image" : "packs.drawn");
  if (typeof value === "number") return number(value);
  if (!/^#[0-9a-f]{6}$/i.test(value)) return value;
  return (
    <>
      <span
        aria-hidden="true"
        className="inline-block size-4 rounded border border-line align-[-3px]"
        style={{ background: value }}
      />{" "}
      {value}
    </>
  );
}

const problemLimit = 50;

function Refused({
  problems,
  file,
  onBack,
  onFile,
}: {
  problems: PackProblem[];
  file?: string;
  onBack: () => void;
  onFile: (file: File) => void;
}) {
  const { t } = useTranslation();
  const labels = useLabels();
  const shown = problems.slice(0, problemLimit);
  return (
    <>
      <BackToList onClick={onBack} />
      <Screen title={t(file ? "packs.refusedTitle" : "packs.changeRefusedTitle")}>
        <Note title={t("packs.unchangedTitle")}>{t("packs.unchangedBody")}</Note>
        <Section title={t("packs.problems", { count: problems.length })}>
          {file && <p className="-mt-2 text-sm text-muted wrap-anywhere">{file}</p>}
          <Panel>
            <ul className="divide-y divide-soft">
              {shown.map((problem, index) => {
                const { reason, packId, file, collection, id, field, value } = problem;
                const place = [packId, file, collection, id, field].filter(Boolean).join(" · ");
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes, and two problems can be equal
                  <li key={index} className="flex flex-col gap-1 py-3.5">
                    <p className="font-bold">{labels.problem(reason)}</p>
                    {value && <p className="wrap-anywhere">{value}</p>}
                    {place && <p className="text-sm text-muted wrap-anywhere">{place}</p>}
                  </li>
                );
              })}
            </ul>
          </Panel>
          {shown.length < problems.length && (
            <p className="text-muted">{t("packs.truncated", { count: shown.length })}</p>
          )}
        </Section>
        <FileButton look="line" onFile={onFile}>
          {t("packs.chooseOther")}
        </FileButton>
      </Screen>
    </>
  );
}
