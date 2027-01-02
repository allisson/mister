import {
  createTactic,
  type Plan,
  readTactic,
  type Tactic,
  tacticFileLimit,
  tacticLimit,
  writeTactic,
} from "@mister/core";
import { Button, Dialog, FileButton, TextField, useTacticsText, useTranslation } from "@mister/ui";
import { useState } from "react";
import { download } from "../../format";
import { addTactic, chooseTactic, type Players, removeTactic, tacticOf, withTactic } from "./moves";

type Step =
  | { name: "list" | "rename" | "remove" }
  | { name: "import"; tactic: Tactic }
  | { name: "refused"; file: string; problem: string };

/** The tactics of the career, and the files that take one to another career. */
export function ManageDialog({
  plan,
  players,
  onChange,
  onClose,
}: {
  plan: Plan;
  players: Players;
  onChange: (plan: Plan, message: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const [step, setStep] = useState<Step>({ name: "list" });
  const tactic = tacticOf(plan);
  const [name, setName] = useState(tactic.name);
  const isFull = plan.tactics.length >= tacticLimit;
  const list = () => setStep({ name: "list" });

  const finish = (next: Plan, message: string) => {
    onChange(next, message);
    onClose();
  };
  const create = (added: Tactic) =>
    finish(
      chooseTactic(addTactic(plan, added), plan.tactics.length, players),
      tt("said.created", { name: added.name }),
    );
  async function read(file: File) {
    const refuse = (problem: string) => setStep({ name: "refused", file: file.name, problem });
    if (file.size > tacticFileLimit) {
      refuse(tt("fileProblem.tooLarge"));
      return;
    }
    const reading = readTactic(await file.text());
    if ("problem" in reading) refuse(tt(`fileProblem.${reading.problem}`));
    else setStep({ name: "import", tactic: reading.tactic });
  }

  if (step.name === "rename") {
    return (
      <Dialog key="rename" title={tt("rename")} onClose={list}>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            finish(withTactic(plan, { ...tactic, name: name.trim() }), tt("said.renamed"));
          }}
        >
          <TextField
            label={tt("name")}
            value={name}
            maxLength={30}
            onChange={({ target }) => setName(target.value)}
          />
          <div className="flex gap-2.5 *:flex-1">
            <Button look="line" onClick={list}>
              {t("action.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {t("action.save")}
            </Button>
          </div>
        </form>
      </Dialog>
    );
  }
  if (step.name === "remove") {
    const next = plan.tactics[plan.current === 0 ? 1 : 0]?.name ?? "";
    return (
      <Dialog
        key="remove"
        title={tt("removeTitle", { name: tactic.name })}
        onClose={list}
        footer={
          <>
            <Button look="line" onClick={list}>
              {t("action.cancel")}
            </Button>
            <Button
              look="danger"
              onClick={() => finish(removeTactic(plan, players), tt("said.removed"))}
            >
              {tt("removeConfirm")}
            </Button>
          </>
        }
      >
        <p>{tt("removeBody", { next })}</p>
      </Dialog>
    );
  }
  if (step.name === "import") {
    const { tactic: found } = step;
    const facts = [
      [tt("name"), found.name],
      [tt("formation"), found.formation],
      [tt("mentalityLabel"), tt(`team.mentality.${found.instructions.mentality}.name`)],
      [tt("specialRoles"), String(found.slots.filter(({ role }) => role !== "standard").length)],
    ];
    return (
      <Dialog
        key="import"
        title={tt("importTitle")}
        onClose={list}
        footer={
          <>
            <Button look="line" onClick={list}>
              {t("action.cancel")}
            </Button>
            <Button
              onClick={() =>
                finish(addTactic(plan, found), tt("said.imported", { name: found.name }))
              }
            >
              {tt("importConfirm")}
            </Button>
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-2.5">
          {facts.map(([name, value]) => (
            <div key={name} className="rounded-xl bg-canvas px-3 py-2.5">
              <dt className="text-sm text-muted">{name}</dt>
              <dd className="font-bold wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted">{tt("importBody")}</p>
      </Dialog>
    );
  }
  if (step.name === "refused") {
    return (
      <Dialog
        key="refused"
        title={tt("refused")}
        onClose={list}
        footer={<FileButton onFile={read}>{tt("otherFile")}</FileButton>}
      >
        <div role="alert" className="rounded-xl bg-alert px-3.5 py-3">
          <p className="font-bold wrap-anywhere">{step.file}</p>
          <p>{step.problem}</p>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      key="list"
      title={tt("list")}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t("action.close")}</Button>}
    >
      <p className="text-muted">
        {tt("listCount", { count: plan.tactics.length, limit: tacticLimit })}
      </p>
      <ul className="divide-y divide-soft rounded-xl border border-soft px-4">
        {plan.tactics.map(({ name, formation }, index) => {
          const isCurrent = index === plan.current;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: two tactics can have the same name
            <li key={index} className="flex min-h-14 items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold wrap-anywhere">{name}</span>
                <span className="block text-sm text-muted">
                  {[formation, isCurrent && tt("inUseMark")].filter(Boolean).join(" · ")}
                </span>
              </span>
              {!isCurrent && (
                <Button
                  look="line"
                  size="sm"
                  aria-label={tt("useNamed", { name })}
                  onClick={() =>
                    finish(chooseTactic(plan, index, players), tt("said.used", { name }))
                  }
                >
                  {tt("use")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {isFull && <p>{tt("full", { limit: tacticLimit })}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button look="line" disabled={isFull} onClick={() => create(createTactic(tt("newName")))}>
          {tt("new")}
        </Button>
        <Button
          look="line"
          disabled={isFull}
          onClick={() =>
            create({
              ...tactic,
              name: [...tt("copyName", { name: tactic.name })].slice(0, 30).join(""),
            })
          }
        >
          {tt("duplicate")}
        </Button>
        <Button look="line" onClick={() => setStep({ name: "rename" })}>
          {tt("rename")}
        </Button>
        <Button
          look="line"
          disabled={plan.tactics.length < 2}
          onClick={() => setStep({ name: "remove" })}
        >
          {tt("remove")}
        </Button>
      </div>
      <h3 className="text-lg font-bold">{tt("file")}</h3>
      <p className="text-muted">{tt("fileDetail")}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          look="line"
          onClick={() =>
            download(
              // A plain type would make some phones add another extension.
              new Blob([writeTactic(tactic)], { type: "application/octet-stream" }),
              `${tactic.name}.mister-tactic`,
            )
          }
        >
          {tt("export")}
        </Button>
        {isFull ? (
          <Button look="line" disabled>
            {tt("import")}
          </Button>
        ) : (
          <FileButton look="line" onFile={read}>
            {tt("import")}
          </FileButton>
        )}
      </div>
    </Dialog>
  );
}
