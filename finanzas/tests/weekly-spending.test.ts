import assert from "node:assert/strict";
import { test } from "node:test";
import type { Currency, MovementType } from "../lib/database";
import { weeklySpending } from "../lib/weekly-spending";

const entry = (date: string, amount: number, name = "Comida", currency: Currency = "ARS", type: MovementType = "expense") =>
  ({ occurred_at: `${date}T12:00:00Z`, amount, currency, type, category: { name } });

test("compara lunes y martes con los mismos días anteriores, en la moneda elegida", () => {
  const summary = weeklySpending([
    entry("2026-11-30", 685.15), entry("2026-12-01", 15.2, "Transporte"),
    entry("2026-11-23", 155.12), entry("2026-11-24", 20, "Transporte"),
    entry("2026-11-25", 800), entry("2026-12-02", 500),
    entry("2026-12-01", 350, "Comida", "USD"), entry("2026-12-01", 1000, "Comida", "ARS", "transfer"),
    entry("2026-12-01", 200, "Comida", "ARS", "investment_buy"),
  ], "ARS", "2026-12-01");
  assert.deepEqual(summary.current, { start: "2026-11-30", end: "2026-12-01", amount: 700.35 });
  assert.deepEqual(summary.previous, { start: "2026-11-23", end: "2026-11-24", amount: 175.12 });
  assert.equal(summary.difference, 525.23);
  assert.deepEqual(summary.driver, { category: "Comida", difference: 530.03 });
});

test("indica cuándo falta historial para comparar y conserva el total registrado", () => {
  const summary = weeklySpending([entry("2026-12-01", 25, "Comida", "USD")], "USD", "2026-12-01");
  assert.equal(summary.current.amount, 25);
  assert.equal(summary.comparable, false);
});

test("compara la semana completa un domingo y detecta la mayor baja", () => {
  const summary = weeklySpending([entry("2026-12-06", 40), entry("2026-11-29", 100)], "ARS", "2026-12-06");
  assert.equal(summary.current.start, "2026-11-30");
  assert.equal(summary.previous.end, "2026-11-29");
  assert.deepEqual(summary.driver, { category: "Comida", difference: -60 });
});
