import { expect, it } from "vitest";
import { chooseKits } from "./kits";
import { QualityControl } from "./quality";

const measure = (control: QualityControl, seconds: number, frames = 60) => {
  for (let count = 0; count < frames; count++) control.measure(seconds);
  return control.detail;
};

it("gets simpler only while the device is slow", () => {
  const control = new QualityControl("auto");
  const best = control.detail;
  expect(measure(control, 1 / 60)).toBe(best);
  // Back from another app.
  expect(measure(control, 30)).toBe(best);
  const second = measure(control, 1 / 25);
  expect(second.hasShadows).toBe(false);
  expect(measure(control, 1 / 25, 600).pixelRatio).toBe(1);
});

it("does not change what the user chose", () => {
  expect(measure(new QualityControl("high"), 1 / 10, 600).hasShadows).toBe(true);
  expect(measure(new QualityControl("saver"), 1 / 60).framesPerSecond).toBe(30);
});

it("changes the away shirt when both teams would look the same", () => {
  const red = ["#c1121f", "#ffffff"] as const;
  const kits = chooseKits(red, red);
  expect(kits.home.shirt).toBe("#c1121f");
  expect(kits.away.shirt).toBe("#ffffff");
  expect(chooseKits(red, ["#1d4ed8", "#ffffff"]).away.shirt).toBe("#1d4ed8");
  expect(new Set([kits.home.shirt, kits.away.shirt, ...Object.values(kits.keepers)]).size).toBe(4);
});
