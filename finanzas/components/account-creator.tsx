"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import type { Account, Currency } from "@/lib/database";
import { parseExpenseAmount } from "@/lib/expense-entry";
import { supabase } from "@/lib/supabase";

const accountTypes: Record<Account["account_type"], { label: string; example: string }> = {
  cash: { label: "Efectivo", example: "Efectivo" },
  bank: { label: "Banco", example: "Mi banco" },
  wallet: { label: "Billetera digital", example: "Mi billetera" },
  broker: { label: "Broker o exchange", example: "Mi broker" },
  custom: { label: "Otro", example: "Cuenta personal" },
};

type Props = {
  userId: string;
  initialType?: Account["account_type"];
  initialCurrency?: Currency;
  fixedCurrency?: boolean;
  onCreated: (account: Account) => void;
  onCancel?: () => void;
};

export function AccountCreator({ userId, initialType = "cash", initialCurrency = "ARS", fixedCurrency, onCreated, onCancel }: Props) {
  const formId = useId();
  const [name, setName] = useState(accountTypes[initialType].example);
  const [type, setType] = useState(initialType);
  const [currency, setCurrency] = useState(initialCurrency);
  const [balance, setBalance] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || inFlight.current) return;

    const balanceText = balance.trim();
    const magnitude = balanceText ? parseExpenseAmount(balanceText.replace(/^-/, "")) : 0;
    if (!name.trim() || magnitude === null) {
      setError("Ingresá un nombre y un saldo válido. Podés dejar el saldo en blanco para empezar en cero.");
      return;
    }

    const details = {
      name: name.trim(), account_type: type, currency: fixedCurrency ? initialCurrency : currency,
      opening_balance: balanceText.startsWith("-") ? -magnitude : magnitude,
      is_active: true,
    };
    const signature = JSON.stringify(details);
    if (pending.current?.signature !== signature) pending.current = { signature, id: crypto.randomUUID() };
    const account = { ...details, id: pending.current.id };

    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const { error: saveError } = await supabase.from("accounts").upsert(
        { ...account, user_id: userId }, { onConflict: "id", ignoreDuplicates: true },
      );
      if (saveError) {
        setError("No pudimos guardar la cuenta. Volvé a intentar.");
        return;
      }
      pending.current = null;
      onCreated(account);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <form className="account-creator" aria-label="Nueva cuenta" onSubmit={create} aria-busy={saving}>
    <fieldset className="form-grid" disabled={saving}>
      <div className="field"><label htmlFor={`${formId}-type`}>Tipo de cuenta</label><select id={`${formId}-type`} value={type} onChange={(event) => {
        const nextType = event.target.value as Account["account_type"];
        if (name === accountTypes[type].example) setName(accountTypes[nextType].example);
        setType(nextType);
      }}>{Object.entries(accountTypes).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}</select></div>
      <div className="field"><label htmlFor={`${formId}-currency`}>Moneda</label><select id={`${formId}-currency`} value={fixedCurrency ? initialCurrency : currency} disabled={fixedCurrency}
        onChange={(event) => setCurrency(event.target.value as Currency)}><option>ARS</option><option>USD</option></select></div>
      <label className="field sm-span"><span>Nombre de la cuenta</span><input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80}/></label>
      <label className="field sm-span"><span>Saldo inicial (opcional)</span><input value={balance} inputMode="decimal" placeholder="0" maxLength={24} onChange={(event) => setBalance(event.target.value)}/><small>Si todavía no tenés plata ahí, dejalo en cero.</small></label>
      {error && <p className="error-message sm-span" role="alert">{error}</p>}
      <div className="sm-span flex flex-wrap gap-2"><button className="register-button" type="submit"><Plus size={17} aria-hidden="true"/>{saving ? "Guardando…" : "Guardar cuenta"}</button>
        {onCancel && <button type="button" className="secondary-button" onClick={onCancel}>Cancelar</button>}</div>
    </fieldset>
  </form>;
}
