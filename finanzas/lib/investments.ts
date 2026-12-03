import type { SupabaseClient } from "@supabase/supabase-js";
import type { Currency } from "./database";

export type InvestmentKind = "opening" | "buy" | "sell";
export type AssetType = "crypto" | "cedear" | "stock" | "bond" | "fund" | "other";

export function investmentDecimal(value: string, scale: number, localizedPrice = false): string | null {
  let text = value.trim();
  if (text.includes(",")) {
    if (!/^\d+(?:,\d+)$|^\d{1,3}(?:\.\d{3})+,\d+$/.test(text)) return null;
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(text) || (localizedPrice && /^[1-9]\d{0,2}\.\d{3}$/.test(text))) {
    text = text.replace(/\./g, "");
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const integer = whole.replace(/^0+(?=\d)/, "");
  if (fraction.length > scale || integer.length > (scale === 8 ? 12 : 18)) return null;
  return fraction ? `${integer}.${fraction}` : integer;
}

function scaledDecimal(decimal: string, scale: number): bigint {
  const [whole, fraction = ""] = decimal.split(".");
  return BigInt(whole + fraction.padEnd(scale, "0"));
}

export function investmentAmount(kind: InvestmentKind, quantity: string, price: string, fee: string) {
  const units = scaledDecimal(quantity, 12);
  const unitPrice = scaledDecimal(price, 8);
  const commission = scaledDecimal(fee, 2);
  const scale = BigInt("1000000000000000000");
  const gross = units * unitPrice;
  const exact = gross + (kind === "sell" ? -commission : kind === "buy" ? commission : BigInt(0)) * scale;
  if (units <= BigInt(0) || exact < BigInt(0)) return null;
  const cents = (exact + scale / BigInt(2)) / scale;
  if ((kind !== "opening" && cents === BigInt(0)) || cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const text = cents.toString().padStart(3, "0");
  return `${text.slice(0, -2)}.${text.slice(-2)}`;
}

type BasisOperation = {
  id: string;
  asset_id: string;
  portfolio_id: string | null;
  currency: Currency;
  type: InvestmentKind;
  quantity: string;
  unit_price: string;
  costs: string;
  occurred_at: string;
  created_at: string;
};

export function compareInvestmentDates(first: BasisOperation, second: BasisOperation) {
  return Date.parse(first.occurred_at) - Date.parse(second.occurred_at)
    || Date.parse(first.created_at) - Date.parse(second.created_at)
    || first.id.localeCompare(second.id);
}

export function investmentPositions(operations: BasisOperation[]) {
  const positions = new Map<string, {
    key: string; assetId: string; portfolioId: string | null; currency: Currency;
    units: bigint; invested: number;
  }>();
  let inconsistent = false;
  for (const operation of [...operations].sort(compareInvestmentDates)) {
    const key = `${operation.asset_id}:${operation.portfolio_id ?? ""}:${operation.currency}`;
    const existing = positions.get(key) ?? {
      key, assetId: operation.asset_id, portfolioId: operation.portfolio_id, currency: operation.currency,
      units: BigInt(0), invested: 0,
    };
    const units = scaledDecimal(operation.quantity, 12);
    if (operation.type === "sell") {
      const remaining = existing.units - units;
      existing.invested = remaining > BigInt(0) ? existing.invested * Number(remaining) / Number(existing.units) : 0;
      existing.units = remaining;
      if (remaining < BigInt(0)) inconsistent = true;
    } else {
      const next = existing.units + units;
      const cost = Number(operation.quantity) * Number(operation.unit_price) + Number(operation.costs);
      existing.invested += existing.units >= BigInt(0) ? cost : Math.max(0, Number(next)) / Number(units) * cost;
      existing.units = next;
    }
    positions.set(key, existing);
  }
  return {
    positions: [...positions.values()].filter(position => position.units > BigInt(0)).map(({ units, ...position }) => {
      const quantity = Number(units) / 1e12;
      return { ...position, quantity, averageCost: position.invested / quantity };
    }),
    inconsistent,
  };
}

export async function loadInvestmentBasis(client: SupabaseClient, userId: string, signal: AbortSignal) {
  const rows: BasisOperation[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from("investment_operations")
      .select("id,asset_id,portfolio_id,currency,type,quantity::text,unit_price::text,costs::text,occurred_at,created_at")
      .eq("user_id", userId).order("id").range(offset, offset + pageSize - 1).abortSignal(signal);
    if (error || !data || signal.aborted) return null;
    rows.push(...data as BasisOperation[]);
    if (data.length < pageSize) return rows;
  }
}
