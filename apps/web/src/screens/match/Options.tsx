import { type Quality, qualities, type ViewingMode, viewingModes } from "@mister/match-viewer";
import { Button, Dialog, Icon, SelectField, useTranslation } from "@mister/ui";
import { useState } from "react";

export interface ViewerSettings {
  hasNames: boolean;
  hasReplays: boolean;
  quality: Quality;
}

export function ModePicker({
  mode,
  modes = viewingModes,
  onMode,
}: {
  mode: ViewingMode;
  modes?: readonly ViewingMode[];
  onMode: (mode: ViewingMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{t("viewer.mode.label")}</legend>
      <div className="divide-y divide-soft">
        {modes.map((name) => (
          <label key={name} className="flex min-h-14 cursor-pointer items-center gap-3 py-1.5">
            <input
              type="radio"
              name="mode"
              className="size-5 shrink-0 accent-accent"
              checked={name === mode}
              onChange={() => onMode(name)}
            />
            <span>
              <span className="block font-semibold">{t(`viewer.mode.${name}`)}</span>
              <span className="block text-sm text-muted">{t(`viewer.modeDetail.${name}`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Switch({
  label,
  detail,
  isOn,
  onChange,
}: {
  label: string;
  detail: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3">
      <span className="flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={isOn}
        className="size-5.5 shrink-0 accent-accent"
        checked={isOn}
        onChange={({ target }) => onChange(target.checked)}
      />
    </label>
  );
}

/** Everything that changes how the match is shown. The instant result asks first. */
export function Options({
  mode,
  settings,
  onMode,
  onSettings,
  onFullScreen,
  onClose,
}: {
  mode: ViewingMode;
  settings: ViewerSettings;
  onMode: (mode: ViewingMode) => void;
  onSettings: (settings: ViewerSettings) => void;
  /** Undefined where the browser has no full screen. */
  onFullScreen: (() => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [isInstant, setInstant] = useState(false);
  if (isInstant) {
    return (
      <Dialog
        key="instant"
        title={t("viewer.instantTitle")}
        onClose={() => setInstant(false)}
        footer={
          <>
            <Button look="line" onClick={() => setInstant(false)}>
              {t("action.cancel")}
            </Button>
            <Button onClick={() => onMode("instant")}>{t("viewer.seeResult")}</Button>
          </>
        }
      >
        <p>{t("viewer.instantBody")}</p>
      </Dialog>
    );
  }
  const { hasNames, hasReplays, quality } = settings;
  return (
    <Dialog
      key="options"
      title={t("viewer.options")}
      onClose={onClose}
      footer={
        <>
          {onFullScreen && (
            <Button look="line" onClick={onFullScreen}>
              <Icon name="fullScreen" />
              {t("viewer.fullScreen")}
            </Button>
          )}
          <Button onClick={onClose}>{t("action.close")}</Button>
        </>
      }
    >
      <ModePicker
        mode={mode}
        onMode={(mode) => (mode === "instant" ? setInstant(true) : onMode(mode))}
      />
      <Switch
        label={t("viewer.names")}
        detail={t("viewer.namesDetail")}
        isOn={hasNames}
        onChange={(hasNames) => onSettings({ ...settings, hasNames })}
      />
      <Switch
        label={t("viewer.replays")}
        detail={t("viewer.replaysDetail")}
        isOn={hasReplays}
        onChange={(hasReplays) => onSettings({ ...settings, hasReplays })}
      />
      <div className="flex flex-col gap-1.5">
        <span className="font-semibold" aria-hidden="true">
          {t("viewer.quality.label")}
        </span>
        <SelectField
          label={t("viewer.quality.label")}
          value={quality}
          onChange={({ target }) => onSettings({ ...settings, quality: target.value as Quality })}
        >
          {qualities.map((name) => (
            <option key={name} value={name}>
              {t(`viewer.quality.${name}`)}
            </option>
          ))}
        </SelectField>
      </div>
    </Dialog>
  );
}
