import assert from "node:assert/strict";
import { test } from "node:test";
import { investmentAmount, investmentDecimal, investmentPositions, type InvestmentKind } from "../lib/investments";
import { defaultModules, newUserModules, readModules } from "../lib/modules";

test("normaliza cantidades y precios para calcular sin errores de coma flotante", () => {
  assert.equal(investmentDecimal("0,01", 12), "0.01");
  assert.equal(investmentDecimal("75.000", 8, true), "75000");
  assert.equal(investmentDecimal("0.001", 8, true), "0.001");
  assert.equal(investmentDecimal("1.234,56", 8, true), "1234.56");
  assert.equal(investmentDecimal("0,0000000000001", 12), null);
  assert.equal(investmentAmount("opening", "0.01", "75000", "0"), "750.00");
  assert.equal(investmentAmount("buy", "0.02", "60000", "5"), "1205.00");
  assert.equal(investmentAmount("sell", "1", "100.005", "0"), "100.01");
  assert.equal(investmentAmount("sell", "1", "10", "20"), null);
});

const make = (id: number, type: InvestmentKind, quantity: string, unit_price: string, costs = "0",
  currency: "ARS" | "USD" = "USD", portfolio_id: string | null = null) => ({
  id: String(id), asset_id: "btc", portfolio_id, currency, type, quantity, unit_price, costs,
  occurred_at: `2026-12-0${id}T12:00:00Z`, created_at: `2026-12-0${id}T12:00:00Z`,
});

test("pondera apertura, compras y ventas sin mezclar monedas o carteras", () => {
  const basis = investmentPositions([
    make(3, "sell", "0.005", "72000"),
    make(1, "opening", "0.01", "75000"),
    make(2, "buy", "0.02", "60000", "5"),
    make(4, "buy", "0.03", "65000000", "0", "ARS"),
    make(5, "opening", "0.04", "70000", "0", "USD", "otra"),
  ]);
  assert.equal(basis.inconsistent, false);
  assert.equal(basis.positions.length, 3);
  const [usd, ars, other] = basis.positions;
  assert.equal(usd.quantity, 0.025);
  assert.ok(Math.abs(usd.averageCost - 1955 / 0.03) < 0.0001);
  assert.equal(ars.invested, 1950000);
  assert.equal(other.invested, 2800);
});

test("una venta total no deja fracciones fantasma y alerta sobre un historial inconsistente", () => {
  const bought = [make(1, "opening", "0.1", "5000"), make(2, "buy", "0.2", "5000")];
  assert.deepEqual(investmentPositions([...bought, make(3, "sell", "0.3", "5000")]), { positions: [], inconsistent: false });
  assert.equal(investmentPositions([...bought, make(3, "sell", "0.31", "5000")]).inconsistent, true);
});

test("ocultar inversiones permite mantener su costo en patrimonio y conserva los valores anteriores", () => {
  assert.deepEqual(readModules(undefined), defaultModules);
  assert.equal(newUserModules.investments, false);
  const saved = readModules({ investments: false, includeInvestments: true, goals: true, budgets: "yes" });
  assert.equal(saved.investments, false);
  assert.equal(saved.includeInvestments, true);
  assert.equal(saved.goals, true);
  assert.equal(saved.budgets, false);
});
