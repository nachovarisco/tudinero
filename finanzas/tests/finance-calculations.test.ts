import assert from "node:assert/strict";
import test from "node:test";
import { calculateAccountBalance, movementBalanceEffects } from "../lib/finance-calculations";

test("un ingreso suma al saldo de origen", () => {
  const movements = [{ type: "income" as const, account_id: "uala", destination_account_id: null, amount: 100000 }];
  assert.equal(calculateAccountBalance(50000, "uala", movements), 150000);
});

test("un gasto resta una sola vez", () => {
  const movements = [{ type: "expense" as const, account_id: "mp", destination_account_id: null, amount: 18500 }];
  assert.equal(calculateAccountBalance(50000, "mp", movements), 31500);
});

test("una transferencia no crea ingreso ni gasto", () => {
  const transfer = { type: "transfer" as const, account_id: "mp", destination_account_id: "uala", amount: 200000 };
  assert.equal(movementBalanceEffects(transfer, "mp"), -200000);
  assert.equal(movementBalanceEffects(transfer, "uala"), 200000);
  assert.equal(movementBalanceEffects(transfer, "otra"), 0);
});

test("una transferencia entre monedas usa el importe recibido", () => {
  const transfer = { type: "transfer" as const, account_id: "mp", destination_account_id: "wallet-usd", amount: 162500, destination_amount: 100 };
  assert.equal(calculateAccountBalance(500000, "mp", [transfer]), 337500);
  assert.equal(calculateAccountBalance(20, "wallet-usd", [transfer]), 120);
});

test("una compra de inversión resta efectivo pero no se suma como gasto", () => {
  const movements = [{ type: "investment_buy" as const, account_id: "binance", destination_account_id: null, amount: 100000 }];
  assert.equal(calculateAccountBalance(300000, "binance", movements), 200000);
});
