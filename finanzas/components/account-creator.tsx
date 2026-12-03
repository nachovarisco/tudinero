"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Banknote, ChartNoAxesColumnIncreasing, Landmark, MoreHorizontal, Plus, WalletCards } from "lucide-react";
import type { Account, Currency } from "@/lib/database";
import { parseExpenseAmount } from "@/lib/expense-entry";
import { supabase } from "@/lib/supabase";

const accountTypes = {
  cash: { label: "Efectivo", example: "Efectivo", icon: Banknote },
  bank: { label: "Banco", example: "Mi banco", icon: Landmark },
  wallet: { label: "Billetera digital", example: "Mi billetera", icon: WalletCards },
  broker: { label: "Broker o exchange", example: "Mi broker", icon: ChartNoAxesColumnIncreasing },
  custom: { label: "Otro", example: "Cuenta personal", icon: MoreHorizontal },
} satisfies Record<Account["account_type"], { label: string; example: string; icon: typeof Plus }>;

const accountTypeOptions = Object.keys(accountTypes) as Account["account_type"][];
const currencyOptions = { ARS: "Peso argentino", USD: "Dólar" } satisfies Record<Currency, string>;

type Props = {
  userId: string;
  initialType?: Account["account_type"];
  initialCurrency?: Currency;
  fixedCurrency?: boolean;
  visualChoices?: boolean;
  onCreated: (account: Account) => void;
  onCancel?: () => void;
};

export function AccountCreator({ userId, initialType = "cash", initialCurrency = "ARS", fixedCurrency, visualChoices, onCreated, onCancel }: Props) {
  const formId = useId();
  const [name, setName] = useState(accountTypes[initialType].example);
  const [type, setType] = useState(initialType);
  const [currency, setCurrency] = useState(initialCurrency);
  const [balance, setBalance] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  function changeType(nextType: Account["account_type"]) {
    if (name === accountTypes[type].example) setName(accountTypes[nextType].example);
    setType(nextType);
  }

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
      {visualChoices ? <fieldset className="setup-choices sm-span">
        <legend>Tipo de cuenta</legend>
        <div>{accountTypeOptions.map((key) => {
          const { label, icon: Icon } = accountTypes[key];
          return <label className="setup-choice" key={key}>
            <input type="radio" name={`${formId}-type`} checked={key === type} onChange={() => changeType(key)}/>
            <span><Icon size={17} aria-hidden="true"/>{label}</span>
          </label>;
        })}</div>
      </fieldset> : <div className="field"><label htmlFor={`${formId}-type`}>Tipo de cuenta</label>
        <select id={`${formId}-type`} value={type} onChange={(event) => changeType(event.target.value as Account["account_type"])}>
          {accountTypeOptions.map((key) => <option key={key} value={key}>{accountTypes[key].label}</option>)}
        </select>
      </div>}
      {visualChoices && !fixedCurrency ? <fieldset className="setup-choices sm-span">
        <legend>Moneda</legend>
        <div>{(Object.keys(currencyOptions) as Currency[]).map((option) => <label className="setup-choice" key={option}>
          <input type="radio" name={`${formId}-currency`} checked={option === currency} onChange={() => setCurrency(option)}/>
          <span><strong>{option}</strong>{currencyOptions[option]}</span>
        </label>)}</div>
      </fieldset> : <div className="field"><label htmlFor={`${formId}-currency`}>Moneda</label>
        <select id={`${formId}-currency`} value={fixedCurrency ? initialCurrency : currency} disabled={fixedCurrency}
          onChange={(event) => setCurrency(event.target.value as Currency)}><option>ARS</option><option>USD</option></select>
      </div>}
      <label className="field sm-span"><span>Nombre de la cuenta</span><input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80}/></label>
      <label className={visualChoices ? "field sm-span setup-balance" : "field sm-span"}><span>Saldo inicial (opcional)</span><input value={balance} inputMode="decimal" placeholder="0" maxLength={24} onChange={(event) => setBalance(event.target.value)}/><small>Si todavía no tenés plata ahí, dejalo en cero.</small></label>
      {error && <p className="error-message sm-span" role="alert">{error}</p>}
      <div className="sm-span flex flex-wrap gap-2"><button className="register-button" type="submit"><Plus size={17} aria-hidden="true"/>{saving ? "Guardando…" : "Guardar cuenta"}</button>
        {onCancel && <button type="button" className="secondary-button" onClick={onCancel}>Cancelar</button>}</div>
    </fieldset>
  </form>;
}
