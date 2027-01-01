import { z } from "zod";

export const currencySchema = z.string().regex(/^[A-Z]{3}$/);

/** Amount in minor units, such as centavos. */
export const moneySchema = z.strictObject({ amount: z.int(), currency: currencySchema });
export type Money = z.infer<typeof moneySchema>;

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new RangeError(`Cannot add ${b.currency} to ${a.currency}`);
  }
  const amount = a.amount + b.amount;
  if (!Number.isSafeInteger(amount)) throw new RangeError("Money amount is too large");
  return { amount, currency: a.currency };
}
