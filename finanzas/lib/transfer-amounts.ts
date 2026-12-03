import { parseExpenseAmount } from "./expense-entry";
import type { Currency } from "./database";

type TransferAmounts = { destinationAmount: number; exchangeRate: number; exchangeSource: string };

export function resolveTransferAmounts(
  sourceAmount: number, from: Currency, to: Currency, conversion?: { received: string } | { rate: string },
): TransferAmounts | null {
  if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) return null;
  if (from === to) return { destinationAmount: sourceAmount, exchangeRate: 1, exchangeSource: "Misma moneda" };
  if (!conversion) return null;

  let destinationAmount: number | null;
  if ("received" in conversion) {
    destinationAmount = parseExpenseAmount(conversion.received);
  } else {
    const rate = conversion.rate.trim().replace(",", ".");
    if (!/^\d{1,12}(?:\.\d{1,8})?$/.test(rate)) return null;
    const [integer, fraction = ""] = rate.split(".");
    const rateUnits = BigInt(integer + fraction.padEnd(8, "0"));
    const sourceCents = Math.round(sourceAmount * 100);
    if (!Number.isSafeInteger(sourceCents)) return null;
    const cents = (BigInt(sourceCents) * rateUnits + BigInt(50_000_000)) / BigInt(100_000_000);
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    destinationAmount = Number(cents) / 100;
  }

  if (destinationAmount === null || destinationAmount <= 0) return null;
  const exchangeRate = Number((destinationAmount / sourceAmount).toFixed(8));
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0 || exchangeRate >= 1e12) return null;
  return { destinationAmount, exchangeRate, exchangeSource: "Manual" };
}
