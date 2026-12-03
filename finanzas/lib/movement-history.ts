import type { SupabaseClient } from "@supabase/supabase-js";
import type { Currency, Movement } from "./database";

export type HistoryMovement = Movement & {
  destination_amount: number | null;
  exchange_rate: number | null;
  destination?: { name: string; currency: Currency } | null;
  investment_operations: { id: string }[];
};

type HistoryRow = Omit<HistoryMovement, "amount" | "exchange_rate" | "destination_amount" | "account" | "destination" | "category" | "investment_operations"> & {
  amount: number | string;
  destination_amount: number | string | null;
  exchange_rate: number | string | null;
  account: HistoryMovement["account"] | { name: string }[];
  destination: HistoryMovement["destination"] | { name: string; currency: Currency }[];
  category: HistoryMovement["category"] | { name: string }[];
  investment_operations?: HistoryMovement["investment_operations"];
};

const historyFields = "id,type,account_id,destination_account_id,category_id,amount,currency,description,occurred_at,destination_amount,exchange_rate,account:accounts!movements_account_id_fkey(name),destination:accounts!movements_destination_account_id_fkey(name,currency),category:categories(name)";

export async function loadMovementHistory(client: SupabaseClient, owner: string, signal: AbortSignal, investmentLinks = false) {
  const pageSize = 500;
  const movements: HistoryMovement[] = [];
  for (let offset = 0; !signal.aborted; offset += pageSize) {
    const { data, error } = await client.from("movements")
      .select(investmentLinks ? `${historyFields},investment_operations(id)` as const : historyFields)
      .eq("user_id", owner).order("occurred_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + pageSize - 1).abortSignal(signal).overrideTypes<HistoryRow[], { merge: false }>();
    if (error || signal.aborted) return null;
    movements.push(...data.map((item) => ({
      ...item, amount: Number(item.amount),
      destination_amount: item.destination_amount == null ? null : Number(item.destination_amount),
      exchange_rate: item.exchange_rate == null ? null : Number(item.exchange_rate),
      account: Array.isArray(item.account) ? item.account[0] : item.account,
      destination: Array.isArray(item.destination) ? item.destination[0] : item.destination,
      category: Array.isArray(item.category) ? item.category[0] : item.category,
      investment_operations: item.investment_operations ?? [],
    })));
    if (data.length < pageSize) return movements;
  }
  return null;
}
