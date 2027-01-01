import { nextInteger, type RandomState } from "@mister/core";

/** The same items in a random order, all orders equally likely. Advances `random`. */
export function shuffled<T>(random: RandomState, items: readonly T[]): T[] {
  const pool = [...items];
  const result: T[] = [];
  while (pool.length > 0) result.push(...pool.splice(nextInteger(random, 0, pool.length - 1), 1));
  return result;
}
