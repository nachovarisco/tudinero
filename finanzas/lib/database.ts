export type MovementType = "income" | "expense" | "transfer" | "investment_buy" | "investment_sell" | "yield" | "fee" | "adjustment";
export type Currency = "ARS" | "USD";

export type Account = {
  id: string;
  name: string;
  account_type: "cash" | "bank" | "wallet" | "broker" | "custom";
  currency: Currency;
  opening_balance: number;
  is_active: boolean;
};

export type Category = { id: string; name: string; movement_type: MovementType };

export type Movement = {
  id: string;
  type: MovementType;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  amount: number;
  currency: Currency;
  description: string | null;
  occurred_at: string;
  account?: { name: string } | null;
  destination?: { name: string } | null;
  category?: { name: string } | null;
};
