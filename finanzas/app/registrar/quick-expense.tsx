import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { ExpenseEntry } from "@/components/expense-entry";
import { saveDemoExpense } from "@/lib/demo-data";
import { expenseMoney, type ExpenseAccount, type ExpenseCategory, type ExpenseDraft } from "@/lib/expense-entry";
import { supabase } from "@/lib/supabase";

type Props = {
  userId?: string;
  demo: boolean;
  accounts: ExpenseAccount[];
  initial?: { amount: string; category: ExpenseCategory; description: string; customCategory?: string; accountId: string };
  onExpenseSaved: (draft: ExpenseDraft, account: ExpenseAccount) => void;
};

export function QuickExpense({ userId, demo, accounts, initial, onExpenseSaved }: Props) {
  const preferenceKey = `mis-finanzas:expense-account:${demo ? "demo" : userId}`;
  const [preferredAccount, setPreferredAccount] = useState(() => initial?.accountId ?? (typeof window === "undefined" ? "" : localStorage.getItem(preferenceKey) ?? ""));
  const [initialEntry, setInitialEntry] = useState(initial);
  const [receipt, setReceipt] = useState<{ draft: ExpenseDraft; account: ExpenseAccount }>();
  const pending = useRef<{ payload: string; key: string } | null>(null);

  async function save(draft: ExpenseDraft) {
    const account = draft.account;
    const categoryName = draft.customCategory || draft.category;
    const description = draft.description || categoryName;

    if (demo) {
      saveDemoExpense({ description, category: categoryName, account: account.name, currency: account.currency, amount: -draft.amount, date: draft.date });
    } else {
      if (!supabase || !userId) throw new Error("Iniciá sesión para guardar el gasto.");
      const names = categoryName === "Comida" ? ["Comida", "Alimentación"] : [categoryName];
      const { data: categories, error: readError } = await supabase.from("categories").select("id,name")
        .eq("user_id", userId).eq("movement_type", "expense").in("name", names);
      if (readError) throw new Error("No pudimos consultar tus categorías. Volvé a intentar.");
      let categoryId = categories.find((item) => item.name === categoryName)?.id ?? categories[0]?.id;
      if (!categoryId) {
        const { data: category, error: categoryError } = await supabase.from("categories").upsert({
          user_id: userId, movement_type: "expense", name: categoryName, is_custom: Boolean(draft.customCategory),
        }, { onConflict: "user_id,name,movement_type" }).select("id").single();
        if (categoryError) throw new Error("No pudimos guardar la categoría. Volvé a intentar.");
        categoryId = category.id;
      }

      const movement = {
        p_type: "expense",
        p_account_id: account.id,
        p_category_id: categoryId,
        p_amount: draft.amount.toFixed(2),
        p_currency: account.currency,
        p_description: description,
        p_occurred_at: `${draft.date}T12:00:00.000Z`,
      };
      const payload = JSON.stringify(movement);
      if (pending.current?.payload !== payload) pending.current = { payload, key: crypto.randomUUID() };
      const { error } = await supabase.rpc("register_guided_movement", { ...movement, p_idempotency_key: pending.current.key });
      if (error) throw new Error("No pudimos guardar el gasto. Volvé a intentar.");
      pending.current = null;
    }

    try { localStorage.setItem(preferenceKey, account.id); } catch { /* The expense is already saved. */ }
    setPreferredAccount(account.id);
    setReceipt({ draft, account });
    onExpenseSaved(draft, account);
  }

  if (receipt) return <section className="quick-expense-card quick-expense-receipt" aria-label="Gasto guardado">
    <div className="quick-expense-success" role="status"><span><Check size={19} aria-hidden="true"/></span>{demo ? "Gasto guardado en la demo" : "Gasto guardado"}</div>
    <strong>{expenseMoney(receipt.draft.amount, receipt.account.currency)}</strong>
    <p>{receipt.draft.customCategory || receipt.draft.category} · {receipt.account.name}</p>
    <div className="quick-expense-actions">
      <button type="button" className="expense-action" onClick={() => { setInitialEntry(undefined); setReceipt(undefined); }}>Registrar otro gasto <ArrowRight size={18} aria-hidden="true"/></button>
      <Link href="/historial" className="quick-expense-link">Ver movimientos</Link>
    </div>
  </section>;

  return <div className="quick-expense-card">
    <ExpenseEntry accounts={accounts} preferredAccountId={preferredAccount} initial={initialEntry}
      saveLabel={demo ? "Guardar gasto de prueba" : "Guardar gasto"} onSave={save}/>
  </div>;
}
