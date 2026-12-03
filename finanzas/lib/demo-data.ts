import type { Currency } from "./database";

type DemoMovement = {
  id: number | string;
  description: string;
  category: string;
  account: string;
  amount: number;
  date: string;
  type: string;
  currency?: Currency;
};

const demoMovements: DemoMovement[] = [
  { id: 1, description: "Sueldo noviembre", category: "Ingreso", account: "Ualá", amount: 1900000, date: "2026-11-19", type: "income" },
  { id: 2, description: "Nafta", category: "Transporte", account: "Mercado Pago", amount: -18500, date: "2026-11-18", type: "expense" },
  { id: 3, description: "Transferencia a Ualá", category: "Transferencia", account: "Mercado Pago → Ualá", amount: -200000, date: "2026-11-17", type: "transfer" },
  { id: 4, description: "Compra de Bitcoin", category: "Inversión", account: "Binance", amount: -100000, date: "2026-11-16", type: "investment" },
  { id: 5, description: "Supermercado", category: "Alimentación", account: "Banco", amount: -52340, date: "2026-11-15", type: "expense" },
];

const demoExpenseKey = "mis-finanzas:demo-expenses";

function loadDemoExpenses(): DemoMovement[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(demoExpenseKey) ?? "[]");
  } catch {
    return [];
  }
}

export function getDemoMovements() {
  return [...loadDemoExpenses(), ...demoMovements].sort((first, second) => second.date.localeCompare(first.date));
}

export function saveDemoExpense(expense: Omit<DemoMovement, "id" | "type">) {
  const movements = [{ ...expense, id: crypto.randomUUID(), type: "expense" }, ...loadDemoExpenses()];
  localStorage.setItem(demoExpenseKey, JSON.stringify(movements));
}

export const demoAccounts = [
  { name: "Efectivo", currency: "ARS", balance: 145000, color: "emerald" },
  { name: "Ualá", currency: "ARS", balance: 845320, color: "violet" },
  { name: "Mercado Pago", currency: "ARS", balance: 319800, color: "sky" },
  { name: "Banco", currency: "ARS", balance: 1534500, color: "amber" },
  { name: "Binance", currency: "USD", balance: 4250, color: "yellow" },
] satisfies { name: string; currency: Currency; balance: number; color: string }[];
