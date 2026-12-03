"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, Pencil, Plus, SlidersHorizontal, Trash2, WalletCards } from "lucide-react";
import { demoAccounts } from "@/lib/demo-data";
import type { Account } from "@/lib/database";
import { expenseDate, expenseMoney, parseSignedAmount } from "@/lib/expense-entry";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { AccountCreator } from "@/components/account-creator";
import { ManagementDialog, ManagementMenu } from "@/components/management-menu";
import { ManagedEntityRemoval } from "@/components/managed-entity-removal";
import { ManagedEntityArchive } from "@/components/managed-entity-archive";

type RealAccount = Account & { balance: number };
type Action = { kind: "edit" | "adjust" | "archive" | "remove"; account: RealAccount };

export default function CuentasPage() {
  const { mode, user, setMode } = useFinance();
  if (mode === "real") return user ? <RealAccounts key={user.id} owner={user.id}/> : <section className="card mx-auto max-w-md">
    <h1 className="page-title">Cuentas</h1><p className="management-copy">Iniciá sesión para administrar tus cuentas.</p>
    <Link href="/auth" className="register-button">Ingresar</Link>
  </section>;

  return <><div className="page-heading"><div><p className="eyebrow">Demostración</p><h1 className="page-title">Cuentas</h1></div>{user
    ? <button className="register-button" type="button" onClick={() => setMode("real")}>Ver mis cuentas</button>
    : <Link href="/auth?register=1" className="register-button">Usar mis cuentas</Link>}
  </div><section className="account-list">{demoAccounts.map((account) => <article className="account-card" key={account.name}>
    <div><span className="account-icon"><WalletCards size={20} aria-hidden="true"/></span></div>
    <p>{account.name}</p><strong>{expenseMoney(account.balance, account.currency)}</strong><span className="account-currency">{account.currency}</span>
  </article>)}</section></>;
}

function RealAccounts({ owner }: { owner: string }) {
  const [accounts, setAccounts] = useState<RealAccount[]>();
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const controller = new AbortController();
    client.from("account_balances").select("id,name,account_type,currency,opening_balance,balance,is_active")
      .eq("user_id", owner).order("name").abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) setError("No pudimos cargar tus cuentas.");
        else setAccounts(data.map(item => ({ ...item, opening_balance: Number(item.opening_balance), balance: Number(item.balance) })) as RealAccount[]);
      });
    return () => controller.abort();
  }, [owner, attempt]);

  function reload() {
    setError("");
    setAttempt(value => value + 1);
  }

  function finish(notice: string) {
    setAction(null);
    setMessage(notice);
    reload();
  }

  const active = accounts?.filter(account => account.is_active) ?? [];
  const archived = accounts?.filter(account => !account.is_active) ?? [];

  function row(account: RealAccount) {
    const pick = (kind: Action["kind"]) => () => { setMessage(""); setAction({ kind, account }); };
    return <article className="account-card" key={account.id}>
      <div><span className="account-icon"><WalletCards size={20} aria-hidden="true"/></span><div>
        <ManagementMenu label={account.name} actions={[
          { label: "Editar cuenta", icon: Pencil, select: pick("edit") },
          ...(account.is_active ? [{ label: "Ajustar saldo", icon: SlidersHorizontal, select: pick("adjust") }] : []),
          { label: account.is_active ? "Archivar cuenta" : "Reactivar cuenta", icon: account.is_active ? Archive : ArchiveRestore, select: pick("archive") },
          { label: "Eliminar cuenta", icon: Trash2, select: pick("remove"), destructive: true },
        ]}/>
      </div></div>
      <p>{account.name}</p>
      <strong>{expenseMoney(account.balance, account.currency)}</strong>
      <span className="account-currency">{account.is_active ? "Saldo actual" : "Archivada"} · {account.currency}</span>
    </article>;
  }

  return <>
    <div className="page-heading"><h1 className="page-title">Cuentas</h1>
      <button className="register-button" type="button" onClick={() => setCreating(value => !value)}><Plus size={18} aria-hidden="true"/>Nueva cuenta</button>
    </div>
    {error && <div className="mb-3"><p className="error-message" role="alert">{error}</p><button type="button" className="text-link mt-2" onClick={reload}>Reintentar</button></div>}
    {message && <p className="success-message mb-3" role="status">{message}</p>}
    {!accounts && !error && <p role="status">Cargando tus cuentas…</p>}
    {accounts && !active.length && !creating && <p className="management-copy">Todavía no hay cuentas activas.</p>}
    {creating && <AccountCreator userId={owner} onCreated={() => {
      setCreating(false);
      finish("Cuenta guardada.");
    }} onCancel={() => setCreating(false)}/>}
    {active.length > 0 && <section className="account-list" aria-label="Cuentas activas">{active.map(row)}</section>}
    {archived.length > 0 && <details className="management-archive">
      <summary>Cuentas archivadas · {archived.length}</summary>
      <section className="account-list" aria-label="Cuentas archivadas">{archived.map(row)}</section>
    </details>}
    {action?.kind === "edit" && <AccountEdit key={action.account.id} account={action.account} owner={owner} onClose={() => setAction(null)} onSaved={() => finish("Cuenta actualizada.")}/>}
    {action?.kind === "adjust" && <BalanceAdjustment key={action.account.id} account={action.account} onClose={() => setAction(null)}
      onSaved={() => finish("Ajuste de saldo registrado.")} onStale={reload}/>}
    {action?.kind === "archive" && <ManagedEntityArchive kind="account" owner={owner} id={action.account.id} name={action.account.name}
      active={action.account.is_active} onClose={() => setAction(null)}
      onSaved={() => finish(action.account.is_active ? "Cuenta archivada." : "Cuenta reactivada.")}/>}
    {action?.kind === "remove" && <ManagedEntityRemoval kind="account" id={action.account.id} name={action.account.name} onClose={() => setAction(null)}
      onRemoved={() => finish("Cuenta eliminada.")} onArchive={action.account.is_active ? () => setAction({ ...action, kind: "archive" }) : undefined}/>}
  </>;
}

function AccountEdit({ account, owner, onClose, onSaved }: {
  account: RealAccount; owner: string; onClose: () => void; onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name")).trim();
    const currency = String(fields.get("currency"));
    const balance = parseSignedAmount(String(fields.get("opening")));
    if (!name || balance === null) { setError("Revisá el nombre y el saldo inicial."); return; }
    const client = supabase;
    setBusy(true);
    setError("");
    try {
      if (currency !== account.currency) {
        const { count, error } = await client.from("movements").select("id", { count: "exact", head: true })
          .eq("user_id", owner).or(`account_id.eq.${account.id},destination_account_id.eq.${account.id}`);
        if (error || count) {
          setError(error ? "No pudimos verificar el historial de la cuenta." : "Una cuenta con movimientos conserva su moneda original.");
          return;
        }
      }
      const { data, error } = await client.from("accounts")
        .update({ name, currency, account_type: String(fields.get("type")), opening_balance: balance.toFixed(2) })
        .eq("id", account.id).eq("user_id", owner).select("id").maybeSingle();
      if (error || !data) { setError(error?.message ?? "No pudimos guardar la cuenta."); return; }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title="Editar cuenta" onClose={onClose} busy={busy}>
    <form onSubmit={save}>
      <fieldset className="form-grid" disabled={busy}>
        <label className="field sm-span"><span>Nombre</span><input name="name" defaultValue={account.name} required maxLength={80}/></label>
        <label className="field"><span>Tipo</span><select name="type" defaultValue={account.account_type}>
          <option value="bank">Banco</option><option value="wallet">Billetera</option><option value="cash">Efectivo</option>
          <option value="broker">Broker / inversiones</option><option value="custom">Otro</option>
        </select></label>
        <label className="field"><span>Moneda</span><select name="currency" defaultValue={account.currency}><option>ARS</option><option>USD</option></select></label>
        <label className="field sm-span"><span>Saldo inicial</span><input name="opening" inputMode="decimal" defaultValue={String(account.opening_balance)} required/>
          <small>Corregí el saldo original. Para conciliar una diferencia de hoy, usá Ajustar saldo.</small>
        </label>
      </fieldset>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="management-footer"><button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button className="register-button" type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button></div>
    </form>
  </ManagementDialog>;
}

function BalanceAdjustment({ account, onClose, onSaved, onStale }: {
  account: RealAccount; onClose: () => void; onSaved: () => void; onStale: () => void;
}) {
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ payload: string; id: string } | null>(null);
  const balance = parseSignedAmount(target);
  const difference = balance === null ? null : Math.round(balance * 100 - account.balance * 100) / 100;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy || stale || balance === null || difference === 0) return;
    const values = {
      p_account_id: account.id, p_expected_balance: account.balance.toFixed(2), p_new_balance: balance.toFixed(2),
      p_description: reason.trim(), p_occurred_at: `${expenseDate()}T12:00:00.000Z`,
    };
    const payload = JSON.stringify(values);
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.rpc("adjust_account_balance", { ...values, p_idempotency_key: request.current.id });
      if (error) {
        if (error.code === "40001") {
          setStale(true);
          onStale();
        }
        setError(error.code === "PGRST202" ? "Falta aplicar la migración de gestión." : error.message);
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title="Ajustar saldo" onClose={onClose} busy={busy}>
    <p className="management-copy">{account.name} · Saldo en Fluo {expenseMoney(account.balance, account.currency)}</p>
    <form onSubmit={save}>
      <fieldset className="form-grid" disabled={busy || stale}>
        <label className="field sm-span"><span>Saldo real ({account.currency})</span>
          <input value={target} onChange={event => setTarget(event.target.value)} inputMode="decimal" placeholder="0" maxLength={24} required/>
        </label>
        <label className="field sm-span"><span>Motivo (opcional)</span>
          <input value={reason} onChange={event => setReason(event.target.value)} maxLength={160}/>
        </label>
      </fieldset>
      {difference !== null && <p className="management-copy">Ajuste <strong>{difference > 0 ? "+" : ""}{expenseMoney(difference, account.currency)}</strong></p>}
      <p className="management-copy">La diferencia queda en Movimientos como ajuste de saldo.</p>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="management-footer"><button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button className="register-button" type="submit" disabled={busy || stale || balance === null || difference === 0}>{busy ? "Guardando…" : "Registrar ajuste"}</button></div>
    </form>
  </ManagementDialog>;
}
