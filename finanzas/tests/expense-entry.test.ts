import assert from "node:assert/strict";
import { test } from "node:test";
import { parseExpenseAmount } from "../lib/expense-entry";

test("acepta miles y decimales argentinos o punto decimal del teclado", () => {
  for (const input of ["12.345,67", "12345,67", "12345.67"]) {
    assert.equal(parseExpenseAmount(input), 12345.67);
  }
  assert.equal(parseExpenseAmount("1.234"), 1234);
  assert.equal(parseExpenseAmount("1,2"), 1.2);
});

test("rechaza textos ambiguos o importes sin precisión suficiente", () => {
  for (const input of ["", "-4", "1,200", "12.3,4", "4.50.00", "1e3", "9999999999999999999"]) {
    assert.equal(parseExpenseAmount(input), null);
  }
});
