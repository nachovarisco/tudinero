import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTransferAmounts } from "../lib/transfer-amounts";
import { movementCsv } from "../lib/movement-csv";

test("mover o corregir una transferencia en la misma moneda aplica el mismo importe en ambos lados", () => {
  assert.deepEqual(resolveTransferAmounts(48.25, "ARS", "ARS", { received: "20" }), {
    destinationAmount: 48.25, exchangeRate: 1, exchangeSource: "Misma moneda",
  });
});

test("acepta el importe recibido con coma y calcula la tasa por unidad de origen", () => {
  assert.deepEqual(resolveTransferAmounts(100, "USD", "ARS", { received: "162.500,25" }), {
    destinationAmount: 162500.25, exchangeRate: 1625.0025, exchangeSource: "Manual",
  });
});

test("redondea a centavos el importe calculado y conserva el tipo de cambio efectivo", () => {
  assert.deepEqual(resolveTransferAmounts(1, "USD", "ARS", { rate: "1,005" }), {
    destinationAmount: 1.01, exchangeRate: 1.01, exchangeSource: "Manual",
  });
  assert.equal(resolveTransferAmounts(162500, "ARS", "USD", { rate: "0,00061538" })?.destinationAmount, 100);
});

test("rechaza conversiones inválidas y transferencias que redondean a cero", () => {
  assert.equal(resolveTransferAmounts(1, "ARS", "USD"), null);
  assert.equal(resolveTransferAmounts(1, "ARS", "USD", { received: "0" }), null);
  assert.equal(resolveTransferAmounts(1, "ARS", "USD", { rate: "0,0001" }), null);
  assert.equal(resolveTransferAmounts(1, "ARS", "USD", { rate: "0,1,2" }), null);
});

test("el CSV incluye el destino y conserva los campos de texto como texto", () => {
  const csv = movementCsv([{
    fecha: "2026-12-01", tipo: "transfer", descripcion: '  ="Texto"', categoria: "", cuenta: "Banco", importe: 100,
    moneda: "USD", cuenta_destino: "Billetera", importe_recibido: 160000, moneda_destino: "ARS", tipo_de_cambio: 1600,
  }]);
  assert.match(csv, /cuenta_destino;importe_recibido;moneda_destino;tipo_de_cambio/);
  assert.ok(csv.includes(`"'  =""Texto"""`));
  assert.ok(csv.endsWith(`"Billetera";"160000";"ARS";"1600"`));
});
