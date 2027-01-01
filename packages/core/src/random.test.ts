import { describe, expect, it } from "vitest";
import {
  createRandomState,
  nextFraction,
  nextInteger,
  nextUint32,
  type RandomState,
  randomStateSchema,
} from ".";

const draw = (state: RandomState, count: number) =>
  Array.from({ length: count }, () => nextUint32(state));

describe("random streams", () => {
  // Values from the xoshiro128starstar tests in github.com/rust-random/rngs.
  it("matches the published xoshiro128** sequence", () => {
    expect(draw([1, 2, 3, 4], 10)).toEqual([
      11520, 0, 5927040, 70819200, 2031721883, 1637235492, 1287239034, 3734860849, 3729100597,
      4258142804,
    ]);
  });

  it("repeats with the same seed and name, and differs with another seed or name", () => {
    const first = draw(createRandomState("seed", "market"), 5);
    expect(draw(createRandomState("seed", "market"), 5)).toEqual(first);
    expect(draw(createRandomState("seed2", "market"), 5)).not.toEqual(first);
    expect(draw(createRandomState("seed", "weather"), 5)).not.toEqual(first);
    expect(createRandomState("a", "bc")).not.toEqual(createRandomState("ab", "c"));
  });

  it("rejects an all-zero state, which would draw only zeros", () => {
    expect(randomStateSchema.safeParse([0, 0, 0, 0]).success).toBe(false);
  });

  it("continues from a stored state", () => {
    const state = createRandomState("seed", "market");
    draw(state, 100);
    const stored = randomStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(draw(stored, 5)).toEqual(draw(state, 5));
  });

  it("draws integers evenly and includes both ends", () => {
    const state = createRandomState("seed", "dice");
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60_000; i++) {
      const index = nextInteger(state, 1, 6) - 1;
      counts[index] = (counts[index] ?? 0) + 1;
    }
    expect(counts).toHaveLength(6);
    for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(500);
  });

  it("draws again instead of favoring low numbers", () => {
    // With 3 * 2^30 values, the last quarter of the 32-bit range must be skipped.
    const size = 3 * 2 ** 30;
    const state = createRandomState("seed", "bias");
    const copy: RandomState = [...state];
    const expected = draw(copy, 1000).filter((value) => value < size);
    const actual = Array.from({ length: 500 }, () => nextInteger(state, 0, size - 1));
    expect(actual).toEqual(expected.slice(0, 500));
  });

  it("rejects an invalid range and keeps fractions below 1", () => {
    const state = createRandomState("seed", "range");
    expect(() => nextInteger(state, 2, 1)).toThrow(RangeError);
    expect(() => nextInteger(state, 0, 0.5)).toThrow(RangeError);
    for (let i = 0; i < 1000; i++) {
      const value = nextFraction(state);
      expect(value >= 0 && value < 1).toBe(true);
    }
  });
});
