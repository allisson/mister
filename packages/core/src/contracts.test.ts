import { describe, expect, it } from "vitest";
import {
  addMoney,
  calendarDateSchema,
  careerEntityId,
  careerSchema,
  contractSchema,
  databaseIdSchema,
  entityIdSchemas,
  moneySchema,
  ratingSchema,
  teamSchema,
} from ".";

describe("IDs", () => {
  it("accepts database IDs and IDs created during a career", () => {
    expect(entityIdSchemas.club.parse("BRA-CLUB-0001")).toBe("BRA-CLUB-0001");
    expect(careerEntityId("person", 12)).toBe("career:PERSON-12");
  });

  it("keeps the career prefix out of databases and packs", () => {
    expect(databaseIdSchema.safeParse("BRA-CLUB-0001").success).toBe(true);
    expect(databaseIdSchema.safeParse("career:CLUB-1").success).toBe(false);
  });

  it.each(["", "constructor", "__proto__", "BRA CLUB", "-BRA", "A".repeat(65)])(
    "rejects %j",
    (id) => {
      expect(entityIdSchemas.club.safeParse(id).success).toBe(false);
    },
  );
});

describe("money", () => {
  const brl = (amount: number) => ({ amount, currency: "BRL" });

  it("adds integer minor units, including debits", () => {
    expect(addMoney(brl(10), brl(20))).toEqual(brl(30));
    expect(addMoney(brl(10), brl(-25))).toEqual(brl(-15));
  });

  it("refuses to mix currencies or lose precision", () => {
    expect(() => addMoney(brl(1), { amount: 1, currency: "ARS" })).toThrow(RangeError);
    expect(() => addMoney(brl(Number.MAX_SAFE_INTEGER), brl(1))).toThrow(RangeError);
    expect(moneySchema.safeParse(brl(0.5)).success).toBe(false);
  });
});

describe("dates and ratings", () => {
  it("accepts only dates that exist", () => {
    expect(calendarDateSchema.safeParse("2028-02-29").success).toBe(true);
    expect(calendarDateSchema.safeParse("2027-02-29").success).toBe(false);
  });

  it.each([
    [99, false],
    [100, true],
    [2000, true],
    [2001, false],
    [150.5, false],
  ])("rating %d is valid: %s", (rating, valid) => {
    expect(ratingSchema.safeParse(rating).success).toBe(valid);
  });
});

describe("entities", () => {
  it("rejects a contract that ends before it starts, naming the field", () => {
    const contract = {
      id: "BRA-CONTRACT-1",
      personId: "BRA-PERSON-1",
      clubId: "BRA-CLUB-1",
      start: "2027-01-01",
      end: "2026-12-31",
      monthlyWage: { amount: 100, currency: "BRL" },
    };
    expect(contractSchema.safeParse(contract).error?.issues[0]?.path).toEqual(["end"]);
    expect(contractSchema.safeParse({ ...contract, end: "2027-01-01" }).success).toBe(true);
  });

  it("rejects a squad that repeats a player", () => {
    const team = { id: "T-1", clubId: "C-1", category: "senior", squad: ["P-1", "P-1"] };
    expect(teamSchema.safeParse(team).success).toBe(false);
  });

  it("stores the same seed for the same accented text", () => {
    const seed = careerSchema.shape.seed;
    expect(seed.parse("Sa\u0303o Joa\u0303o")).toBe(seed.parse("S\u00e3o Jo\u00e3o"));
  });
});
