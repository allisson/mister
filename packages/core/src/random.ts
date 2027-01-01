import { z } from "zod";

const word = z.int().min(0).max(0xffffffff);

/** State of one random stream. */
export const randomStateSchema = z
  .tuple([word, word, word, word])
  .refine((state) => state.some((value) => value !== 0), "All zero");
export type RandomState = z.infer<typeof randomStateSchema>;

/**
 * Starts the stream that belongs to one domain or match, such as "market" or "match:BRA-MATCH-1".
 * Streams are independent: drawing from one never changes another.
 */
export function createRandomState(seed: string, name: string): RandomState {
  // The length keeps seed "a" + name "bc" apart from seed "ab" + name "c". Hash: cyrb128.
  const text = `${seed.length}:${seed}${name}`;
  let a = 1779033703;
  let b = 3144134277;
  let c = 1013904242;
  let d = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ unit, 597399067);
    b = c ^ Math.imul(b ^ unit, 2869860233);
    c = d ^ Math.imul(c ^ unit, 951274213);
    d = a ^ Math.imul(d ^ unit, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  a ^= b ^ c ^ d;
  return [a >>> 0, (b ^ a) >>> 0, (c ^ a) >>> 0, (d ^ a) >>> 0];
}

/** Draws an integer from 0 to 2^32 - 1 and advances `state` in place. Algorithm: xoshiro128 starstar. */
export function nextUint32(state: RandomState): number {
  const scrambled = Math.imul(state[1], 5);
  const result = Math.imul((scrambled << 7) | (scrambled >>> 25), 9) >>> 0;
  const shifted = state[1] << 9;
  state[2] ^= state[0];
  state[3] ^= state[1];
  state[1] = (state[1] ^ state[2]) >>> 0;
  state[0] = (state[0] ^ state[3]) >>> 0;
  state[2] = (state[2] ^ shifted) >>> 0;
  state[3] = ((state[3] << 11) | (state[3] >>> 21)) >>> 0;
  return result;
}

/** Draws a number from 0 up to, but not including, 1. */
export function nextFraction(state: RandomState): number {
  return nextUint32(state) / 0x100000000;
}

/** Draws an integer from `min` to `max`, both included, all equally likely. */
export function nextInteger(state: RandomState, min: number, max: number): number {
  const size = max - min + 1;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || size < 1 || size > 0x100000000) {
    throw new RangeError(`Invalid range: ${min} to ${max}`);
  }
  // Drawing again above the last full multiple of `size` keeps low numbers from being favored.
  const limit = 0x100000000 - (0x100000000 % size);
  let value = nextUint32(state);
  while (value >= limit) value = nextUint32(state);
  return min + (value % size);
}
