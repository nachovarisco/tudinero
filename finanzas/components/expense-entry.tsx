import { useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Bus, Check, ChevronDown, Gamepad2, HeartPulse, MoreHorizontal, ShoppingBag, Utensils, Zap } from "lucide-react";
import {
  expenseCategories, expenseDate, parseExpenseAmount, parseExpensePhrase,
  type ExpenseAccount, type ExpenseCategory, type ExpenseDraft,
} from "@/lib/expense-entry";
import "./expense-entry.css";

export const expenseIcons = {
  Comida: Utensils, Transporte: Bus, Compras: ShoppingBag, Servicios: Zap,
  Salud: HeartPulse, Entretenimiento: Gamepad2, Otros: MoreHorizontal,
};

type Props = {
  accounts: ExpenseAccount[];
  preferredAccountId?: string;
  initial?: { amount: string; category: ExpenseCategory; description: string; customCategory?: string; date?: string };
  accountStatus?: string;
  saveLabel: string;
  onSave: (draft: ExpenseDraft) => Promise<void> | void;
};

export function ExpenseEntry({ accounts, preferredAccountId, initial, accountStatus, saveLabel, onSave }: Props) {
  const amountId = useId();
  const [amount, setAmount] = useState(initial?.amount ?? "");
  const [category, setCategory] = useState<ExpenseCategory>(initial?.category ?? "Otros");
  const [customCategory, setCustomCategory] = useState(initial?.customCategory ?? "");
  const [accountId, setAccountId] = useState("");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [date, setDate] = useState(() => initial?.date ?? expenseDate());
  const [error, setError] = useState("");
  const [phrase, setPhrase] = useState("");
  const [phraseError, setPhraseError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const phrasePanel = useRef<HTMLDetailsElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  const account = accounts.find((option) => option.id === accountId)
    ?? accounts.find((option) => option.id === preferredAccountId) ?? accounts[0];
  const currency = account?.currency ?? "ARS";
  const categoryLabel = (category === "Otros" && customCategory.trim()) || category;

  function applyPhrase() {
    const entry = parseExpensePhrase(phrase);
    if (!entry) {
      setPhraseError("Probá con un concepto y un solo importe en números. Ejemplo: Café 2800.");
      return;
    }
    if (entry.currency && entry.currency !== currency) {
      setPhraseError(`Elegí una cuenta en ${entry.currency} para este gasto.`);
      return;
    }
    setAmount(entry.amount);
    setDescription(entry.description);
    setPhrase("");
    setPhraseError("");
    setError("");
    if (phrasePanel.current) phrasePanel.current.open = false;
    saveButton.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const value = parseExpenseAmount(amount);
    if (value === null || value <= 0) {
      setError("Ingresá un importe mayor que cero con hasta dos decimales.");
      document.getElementById(amountId)?.focus();
      return;
    }

    if (!account) {
      setError("Elegí una cuenta para registrar el gasto.");
      return;
    }

    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave({
        amount: value, category, customCategory: category === "Otros" ? customCategory.trim() : "",
        description: description.trim(), date, account,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos guardar el gasto. Volvé a intentar.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="expense-entry" onSubmit={submit} aria-label="Registrar gasto" aria-busy={busy}>
      <fieldset className="expense-entry-fields" disabled={busy}>
        <div className="expense-entry-amount">
          <label htmlFor={amountId}>Importe</label>
          <div><span aria-hidden="true">{currency === "USD" ? "US$" : "$"}</span><input id={amountId} value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0" maxLength={24} required/><small>{currency}</small></div>
        </div>
        <details className="expense-entry-details">
          <summary>
            <span><strong>{account?.name ?? "Cuenta"}</strong><span> · {categoryLabel}{description && ` · ${description}`}</span></span>
            <ChevronDown size={16} aria-hidden="true"/>
          </summary>
          <div className="expense-detail-fields">
            {account && <div className="expense-field"><label htmlFor={`${amountId}-account`}>Cuenta</label>
              <select id={`${amountId}-account`} value={account.id} onChange={(event) => setAccountId(event.target.value)}>
                {accounts.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.currency}</option>)}
              </select>
            </div>}
            <fieldset className="expense-categories">
              <legend>Categoría</legend>
              <div>{expenseCategories.map((name) => {
                const Icon = expenseIcons[name];
                return <label key={name} className="expense-category">
                  <input type="radio" name={`${amountId}-category`} checked={name === category} onChange={() => setCategory(name)}/>
                  <span><Icon size={17} aria-hidden="true"/>{name}</span>
                </label>;
              })}</div>
            </fieldset>
            <div className="expense-field-grid">
              <label className="expense-field"><span>Detalle (opcional)</span><input placeholder="Ej. Almuerzo" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={160}/></label>
              <label className="expense-field"><span>Fecha</span><input type="date" value={date} onChange={(event) => setDate(event.target.value || expenseDate())} required/></label>
            </div>
            {category === "Otros" && <label className="expense-field"><span>Categoría personalizada (opcional)</span><input placeholder="Ej. Mascotas" value={customCategory} onChange={(event) => setCustomCategory(event.target.value)} maxLength={60}/></label>}
          </div>
        </details>
        {!account && <p className="expense-account-status" role="status">{accountStatus || "Agregá una cuenta para registrar el gasto."}</p>}
        {error && <p className="expense-entry-error" role="alert">{error}</p>}
        <button className="expense-action" type="submit" ref={saveButton} disabled={!account}>
          {busy ? "Guardando…" : saveLabel}{initial ? <ArrowRight size={19} aria-hidden="true"/> : <Check size={19} aria-hidden="true"/>}
        </button>
        <details className="expense-phrase" ref={phrasePanel}>
          <summary>Escribir o dictar un gasto</summary>
          <label className="expense-field" htmlFor={`${amountId}-phrase`}>Usá el micrófono del teclado o escribí una frase con el importe.</label>
          <div className="expense-phrase-field">
            <div className="expense-field"><input id={`${amountId}-phrase`} value={phrase} placeholder="Café 2800" maxLength={160} onChange={(event) => {
              setPhrase(event.target.value);
              setPhraseError("");
            }} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                applyPhrase();
              }
            }}/></div>
            <button className="secondary-button" type="button" onClick={applyPhrase}>Usar</button>
          </div>
          {phraseError && <p className="expense-entry-error" role="alert">{phraseError}</p>}
        </details>
      </fieldset>
    </form>
  );
}
