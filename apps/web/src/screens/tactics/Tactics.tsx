import type { Plan } from "@mister/core";
import { Button, Icon, IconButton, SelectField, useTacticsText } from "@mister/ui";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useCareer } from "../../game/GameProvider";
import { Switch } from "../match/Options";
import { Loading, Screen } from "../shared";
import { Instructions } from "./Instructions";
import { LineupTab } from "./LineupTab";
import { ManageDialog } from "./ManageDialog";
import { chooseTactic, tacticOf, withTactic } from "./moves";
import { SetPieces } from "./SetPieces";
import { usePlan } from "./usePlan";

const tabs = {
  escalacao: "lineup",
  instrucoes: "instructions",
  "bolas-paradas": "setPieces",
} as const;
type Tab = keyof typeof tabs;
const tabNames = Object.keys(tabs) as Tab[];

/** How the team plays. Every change is stored as it is made. */
export function Tactics() {
  const tt = useTacticsText();
  const { readOnly, club } = useCareer();
  const { plan, players, change } = usePlan();
  const [params, setParams] = useSearchParams();
  const [isManaging, setManaging] = useState(false);
  const [notice, setNotice] = useState<{ text: string; before: Plan }>();
  const tab = tabNames.find((name) => name === params.get("parte")) ?? "escalacao";
  if (!plan || !club) {
    return <Screen title={tt("title")}>{!plan && <Loading />}</Screen>;
  }
  const tactic = tacticOf(plan);
  const update = (next: Plan, text?: string) => {
    setNotice(text ? { text, before: plan } : undefined);
    change(next);
  };
  const heading = (
    <>
      {notice && (
        // Over the title and without room of its own, so that nothing under a finger moves.
        <div className="sticky top-1.5 z-10 -mb-4 h-0">
          <div className="-mt-2 flex max-w-xl items-center rounded-xl bg-navy py-0.5 pl-3.5 text-sm leading-tight text-white ring-1 ring-white/30">
            <p role="status" className="flex-1">
              {notice.text}
            </p>
            <button
              type="button"
              className="min-h-11 cursor-pointer px-3 font-extrabold text-[#9be8bf] focus-visible:outline-white"
              onClick={() => {
                setNotice(undefined);
                change(notice.before);
              }}
            >
              {tt("undo")}
            </button>
            <IconButton
              icon="close"
              look="plain"
              label={tt("closeNotice")}
              onClick={() => setNotice(undefined)}
            />
          </div>
        </div>
      )}
      <h1 className="text-2xl font-bold">{tt("title")}</h1>
    </>
  );
  return (
    <Screen title={tt("title")} heading={heading}>
      <fieldset disabled={readOnly} className="flex max-w-5xl min-w-0 flex-col gap-4">
        <legend className="sr-only">{tt("title")}</legend>
        <div className="flex gap-2">
          <SelectField
            label={tt("inUse")}
            className="min-h-12 flex-1"
            value={plan.current}
            onChange={({ target }) => {
              const next = chooseTactic(plan, Number(target.value), players);
              update(next, tt("said.used", { name: tacticOf(next).name }));
            }}
          >
            {plan.tactics.map(({ name, formation }, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two tactics can have the same name
              <option key={index} value={index}>
                {name} · {formation}
              </option>
            ))}
          </SelectField>
          <Button
            look="line"
            className="shrink-0"
            aria-label={tt("manage")}
            onClick={() => setManaging(true)}
          >
            <Icon name="file" />
            <span className="hidden min-[24rem]:inline">{tt("manageShort")}</span>
          </Button>
        </div>
      </fieldset>
      <div role="tablist" aria-label={tt("parts")} className="flex max-w-5xl border-b border-soft">
        {tabNames.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`tab-${name}`}
            aria-selected={name === tab}
            aria-controls="tactics-part"
            className="min-h-11.5 flex-auto cursor-pointer border-b-3 border-transparent px-1 text-[0.9375rem] font-semibold text-muted aria-selected:border-accent aria-selected:text-ink"
            onClick={() => {
              setNotice(undefined);
              setParams({ parte: name }, { replace: true });
            }}
          >
            {tt(`tab.${tabs[name]}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tactics-part" aria-labelledby={`tab-${tab}`}>
        <fieldset disabled={readOnly} className="max-w-5xl min-w-0">
          <legend className="sr-only">{tt(`tab.${tabs[tab]}`)}</legend>
          {tab === "escalacao" && (
            <LineupTab
              color={club.primaryColor}
              plan={plan}
              players={players}
              isReadOnly={readOnly}
              onChange={update}
            />
          )}
          {tab === "instrucoes" && (
            <div className="flex flex-col gap-4">
              <Instructions tactic={tactic} onChange={(next) => update(withTactic(plan, next))} />
              <Switch
                label={tt("delegate")}
                detail={tt("delegateDetail")}
                isOn={plan.assistantSubstitutes}
                onChange={(assistantSubstitutes) => update({ ...plan, assistantSubstitutes })}
              />
            </div>
          )}
          {tab === "bolas-paradas" && <SetPieces plan={plan} players={players} onChange={update} />}
        </fieldset>
      </div>
      {isManaging && (
        <ManageDialog
          plan={plan}
          players={players}
          onChange={update}
          onClose={() => setManaging(false)}
        />
      )}
    </Screen>
  );
}
