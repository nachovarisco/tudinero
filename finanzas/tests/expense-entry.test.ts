import assert from "node:assert/strict";
import { test } from "node:test";
import { parseExpenseAmount, parseExpensePhrase, parseSignedAmount } from "../lib/expense-entry";

test("un saldo real puede ser cero, positivo o negativo", () => {
  assert.equal(parseSignedAmount("0"), 0);
  assert.equal(parseSignedAmount("2.500,10"), 2500.10);
  assert.equal(parseSignedAmount("-2.500,10"), -2500.10);
  assert.equal(parseSignedAmount(""), null);
  assert.equal(parseSignedAmount("--2"), null);
});

test("acepta miles y decimales argentinos o punto decimal del teclado", () => {
  for (const input of ["12.345,67", "12345,67", "12345.67"]) {
    assert.equal(parseExpenseAmount(input), 12345.67);
  }
  assert.equal(parseExpenseAmount("1.234"), 1234);
  assert.equal(parseExpenseAmount("1,2"), 1.2);
});

test("prepara el concepto y el importe de una frase cotidiana", () => {
  assert.deepEqual(parseExpensePhrase("Café 2800."), { amount: "2800", description: "Café", currency: undefined });
  assert.deepEqual(parseExpensePhrase("Gasté $2.800,50 en café"), { amount: "2.800,50", description: "café", currency: "ARS" });
  assert.deepEqual(parseExpensePhrase("Pagué US $ 12,5 por café"), { amount: "12,5", description: "café", currency: "USD" });
});

test("una frase ambigua, negativa o fuera de formato se tiene que corregir", () => {
  for (const phrase of ["café", "café 0", "café -200", "café - 200", "café 100 y medialuna 200", "café 1e3", "café 10,023", "café € 100"]) {
    assert.equal(parseExpensePhrase(phrase), undefined, phrase);
  }
});

test("rechaza textos ambiguos o importes sin precisión suficiente", () => {
  for (const input of ["", "-4", "1,200", "12.3,4", "4.50.00", "1e3", "9999999999999999999"]) {
    assert.equal(parseExpenseAmount(input), null);
  }
});
