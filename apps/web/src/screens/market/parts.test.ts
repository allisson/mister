import { expect, it } from "vitest";
import { stepFor } from "./parts";

it("changes an amount in round steps of about a twentieth of it", () => {
  const amounts = [0, 9_000, 244_000, 1_000_000, 10_400_000, 200_000_000];
  expect(amounts.map((amount) => stepFor(amount))).toEqual([
    500, 500, 10_000, 50_000, 500_000, 10_000_000,
  ]);
});
