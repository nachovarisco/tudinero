import type { Currency } from "./database";

export const expenseCategories = ["Comida", "Transporte", "Compras", "Servicios", "Salud", "Entretenimiento", "Otros"] as const;
export type ExpenseCategory = typeof expenseCategories[number];

export type ExpenseAccount = { id: string; name: string; currency: Currency };

export type ExpenseDraft = {
  amount: number;
  category: ExpenseCategory;
  customCategory: string;
  description: string;
  date: string;
  account: ExpenseAccount;
};

export function parseExpenseAmount(value: string): number | null {
  const input = value.replace(/\s/g, "");
  const local = /^\d+(?:,\d{1,2})?$|^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(input);
  const decimal = /^\d+\.\d{1,2}$/.test(input);
  if (!local && !decimal) return null;

  const normalized = local ? input.replaceAll(".", "").replace(",", ".") : input;
  const [integer, fraction = ""] = normalized.split(".");
  const cents = Number(integer + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}

export function expenseMoney(value: number, currency: Currency = "ARS") {
  return new Intl.NumberFormat("es-AR", {
    style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(value);
}

export function expenseDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
