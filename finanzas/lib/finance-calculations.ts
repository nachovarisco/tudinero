export type BalanceMovement = {
  type: "income" | "expense" | "transfer" | "investment_buy" | "investment_sell" | "yield" | "fee" | "adjustment";
  account_id: string;
  destination_account_id: string | null;
  amount: number;
  destination_amount?: number | null;
};

export function movementBalanceEffects(movement: BalanceMovement, accountId: string): number {
  if (movement.type === "income" || movement.type === "yield" || movement.type === "adjustment") {
    return movement.account_id === accountId ? movement.amount : 0;
  }
  if (movement.type === "expense" || movement.type === "fee" || movement.type === "investment_buy") {
    return movement.account_id === accountId ? -movement.amount : 0;
  }
  if (movement.type === "investment_sell") {
    return movement.account_id === accountId ? movement.amount : 0;
  }
  if (movement.type === "transfer") {
    if (movement.account_id === accountId) return -movement.amount;
    if (movement.destination_account_id === accountId) return movement.destination_amount ?? movement.amount;
  }
  return 0;
}

export function calculateAccountBalance(openingBalance: number, accountId: string, movements: BalanceMovement[]): number {
  return movements.reduce((balance, movement) => balance + movementBalanceEffects(movement, accountId), openingBalance);
}
