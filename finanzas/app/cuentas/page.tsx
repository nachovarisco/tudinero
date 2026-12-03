"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Pencil, Plus, Trash2, WalletCards, X } from "lucide-react";
import { demoAccounts } from "@/lib/demo-data";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { AccountCreator } from "@/components/account-creator";
import { financialSetupHref } from "@/lib/financial-setup";

type RealAccount = { id: string; name: string; account_type: "cash"|"bank"|"wallet"|"broker"|"custom"; currency: "ARS"|"USD"; opening_balance: number; balance: number };

const money = (n: number, currencyCode: string) => new Intl.NumberFormat("es-AR", { style: "currency", currency: currencyCode, maximumFractionDigits: 2 }).format(n);

export default function CuentasPage() {
  const { mode, user, loading, setMode } = useFinance();
  const [accounts, setAccounts] = useState<RealAccount[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<RealAccount | null>(null);
  const [editName, setEditName] = useState("");
  const [editAccountType, setEditAccountType] = useState<RealAccount["account_type"]>("bank");
  const [editCurrency, setEditCurrency] = useState<"ARS"|"USD">("ARS");
  const [editOpeningBalance, setEditOpeningBalance] = useState("0");
  const [error, setError] = useState("");
  const [accountsOwner, setAccountsOwner] = useState<string>();
  const owner = user?.id;

  useEffect(() => {
    if (mode !== "real" || !supabase || !owner) return;
    const controller = new AbortController();
    supabase.from("account_balances").select("id,name,account_type,currency,opening_balance,balance,is_active")
      .eq("user_id", owner).eq("is_active", true).order("name").abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) setError("No pudimos cargar tus cuentas. Volvé a abrir esta página para reintentar.");
        else {
          setAccounts((data ?? []).map((item) => ({ ...item, opening_balance: Number(item.opening_balance), balance: Number(item.balance) })) as RealAccount[]);
          setAccountsOwner(owner);
        }
      });
    return () => controller.abort();
  }, [mode, owner]);

  if (mode === "real") {
    if (!loading && !user) return <section className="card mx-auto max-w-md"><h1 className="page-title">Cuentas reales</h1><p className="mt-3 text-sm text-[var(--muted)]">Iniciá sesión para administrar tus cuentas.</p><a className="register-button mt-4 w-fit" href="/auth">Ingresar</a></section>;

    const visibleAccounts = accountsOwner === owner ? accounts : [];

    const openEdit = (account: RealAccount) => {
      setEditing(account);
      setEditName(account.name);
      setEditAccountType(account.account_type);
      setEditCurrency(account.currency);
      setEditOpeningBalance(String(account.opening_balance));
      setError("");
    };

    const saveEdit = async () => {
      if (!editing || !supabase) return;
      const opening = Number(editOpeningBalance);
      if (!editName.trim() || !Number.isFinite(opening)) {
        setError("Completá un nombre y saldo inicial válidos.");
        return;
      }

      const { count } = await supabase.from("movements").select("id", { count: "exact", head: true }).or(`account_id.eq.${editing.id},destination_account_id.eq.${editing.id}`);
      if (editing.currency !== editCurrency && (count ?? 0) > 0) {
        setError("No se puede cambiar la moneda de una cuenta con movimientos registrados.");
        return;
      }

      const { error: updateError } = await supabase.from("accounts").update({
        name: editName.trim(),
        account_type: editAccountType,
        currency: editCurrency,
        opening_balance: opening.toFixed(2),
      }).eq("id", editing.id);
      if (updateError) {
        setError(updateError.message);
        return;
      }

      setAccounts((items) => items.map((item) => item.id === editing.id ? {
        ...item,
        name: editName.trim(),
        account_type: editAccountType,
        currency: editCurrency,
        opening_balance: opening,
        balance: opening + (item.balance - item.opening_balance),
      } : item));
      setEditing(null);
    };

    const remove = async (account: RealAccount) => {
      if (!confirm(`¿Eliminar la cuenta ${account.name}? También se bloqueará si tiene movimientos asociados.`)) return;
      if (!supabase) return;
      const { error: deleteError } = await supabase.from("accounts").delete().eq("id", account.id);
      if (deleteError) setError(deleteError.message);
      else setAccounts((items) => items.filter((item) => item.id !== account.id));
    };

    return <>
      <div className="page-heading"><div><p className="eyebrow">Administración real</p><h1 className="page-title">Cuentas</h1></div><button className="register-button" onClick={() => setShowForm(!showForm)}><Plus size={18}/>Nueva cuenta</button></div>
      <p className="mb-3 text-sm text-[var(--muted)]">Acá están tus cuentas reales. Agregá banco, billetera, efectivo o broker con el nombre que uses, su moneda y el saldo actual.</p>
      {accountsOwner === owner && visibleAccounts.length === 0 && !showForm && <section className="card mb-3"><p className="font-medium">Todavía no agregaste cuentas.</p><p className="mt-1 text-sm text-[var(--muted)]">Empezá por el lugar donde usás o vas a guardar tu plata.</p><Link className="text-link mt-3" href={financialSetupHref}>Configurar mi espacio</Link></section>}
      {error && <p className="error-message mb-3">{error}</p>}
      {showForm && owner && <AccountCreator userId={owner} onCreated={(account) => {
        setAccounts((items) => [...(accountsOwner === owner ? items : []), { ...account, balance: account.opening_balance }]);
        setAccountsOwner(owner);
        setShowForm(false);
      }} onCancel={() => setShowForm(false)}/>}
      <section className="account-list">{visibleAccounts.map((account) => <article className="account-card" key={account.id}><div className="flex items-start justify-between"><span className="account-icon emerald"><WalletCards size={20}/></span><div className="flex gap-2"><button className="icon-button" onClick={() => openEdit(account)} aria-label="Editar cuenta"><Pencil size={16}/></button><button className="icon-button danger-button" onClick={() => remove(account)} aria-label="Eliminar cuenta"><Trash2 size={16}/></button></div></div><p>{account.name}</p><strong>{money(account.balance, account.currency)}</strong><span className="account-currency">Saldo actual · {account.currency}</span></article>)}</section>
      {editing && <div className="history-modal-backdrop" role="dialog" aria-modal="true"><div className="history-modal"><div className="card-heading"><div><p className="eyebrow">Editar cuenta</p><h2>{editing.name}</h2></div><button className="icon-button" aria-label="Cerrar" onClick={() => setEditing(null)}><X size={17}/></button></div>{error && <p className="error-message mb-3">{error}</p>}<div className="form-grid"><label className="field"><span>Nombre</span><input value={editName} onChange={(e) => setEditName(e.target.value)}/></label><label className="field"><span>Tipo</span><select value={editAccountType} onChange={(e) => setEditAccountType(e.target.value as RealAccount["account_type"])}><option value="bank">Banco</option><option value="wallet">Billetera</option><option value="cash">Efectivo</option><option value="broker">Broker / inversiones</option><option value="custom">Otro</option></select></label><label className="field"><span>Moneda</span><select value={editCurrency} onChange={(e) => setEditCurrency(e.target.value as "ARS"|"USD") }><option>ARS</option><option>USD</option></select></label><label className="field"><span>Saldo inicial</span><input type="number" step="0.01" value={editOpeningBalance} onChange={(e) => setEditOpeningBalance(e.target.value)}/></label></div><button className="register-button h-12 w-full justify-center" onClick={saveEdit}>Guardar cambios</button></div></div>}
    </>;
  }

  return <><div className="page-heading"><div><p className="eyebrow">Demostración</p><h1 className="page-title">Cuentas</h1></div>{user
    ? <button className="register-button" type="button" onClick={() => setMode("real")}>Ver mis cuentas</button>
    : <Link href="/auth?register=1" className="register-button">Usar mis cuentas</Link>}
    </div><section className="account-list">{demoAccounts.map((account) => <article className="account-card" key={account.name}><div><span className="account-icon"><WalletCards size={20}/></span></div><p>{account.name}</p><strong>{money(account.balance, account.currency)}</strong><span className="account-currency">{account.currency}</span></article>)}</section></>;
}
