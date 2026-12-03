"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Pencil, Search, Trash2, X } from "lucide-react";
import { getDemoMovements } from "@/lib/demo-data";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { useModules } from "@/lib/module-provider";
import { expenseDate, expenseMoney, parseExpenseAmount, parseSignedAmount } from "@/lib/expense-entry";
import { movementCsv, type MovementCsvRow } from "@/lib/movement-csv";
import { loadMovementHistory, type HistoryMovement } from "@/lib/movement-history";
import { resolveTransferAmounts } from "@/lib/transfer-amounts";
import type { Currency, Movement, MovementType } from "@/lib/database";

type AccountOption = { id: string; name: string; currency: Currency; is_active: boolean };
type CategoryOption = { id: string; name: string };
const movementLabels: Record<MovementType, string> = {
  income: "Ingreso", expense: "Gasto", transfer: "Transferencia", investment_buy: "Compra de inversión",
  investment_sell: "Venta de inversión", yield: "Rendimiento", fee: "Comisión", adjustment: "Ajuste",
};

export default function HistorialPage() {
  const { mode, user, loading } = useFinance();
  const { modules, ready } = useModules();
  const showInvestments = ready && modules.investments;
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const activeType = type === "investment_buy" && !showInvestments ? "all" : type;
  const [fromDate, setFromDate] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [realMovements, setRealMovements] = useState<HistoryMovement[]>([]);
  const [loadedOwner, setLoadedOwner] = useState<string>();
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [editing, setEditing] = useState<HistoryMovement | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editAccount, setEditAccount] = useState("");
  const [editDestination, setEditDestination] = useState("");
  const [editReceived, setEditReceived] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owner = user?.id;

  useEffect(() => {
    const client = supabase;
    if (mode !== "real" || !client || !owner) return;
    const controller = new AbortController();

    loadMovementHistory(client, owner, controller.signal, showInvestments).then((movements) => {
      if (controller.signal.aborted) return;
      if (!movements) setError("No pudimos cargar el historial completo. Volvé a abrir esta pantalla para reintentar.");
      setRealMovements(movements ?? []);
      setLoadedOwner(owner);
    });
    client.from("accounts").select("id,name,currency,is_active").eq("user_id", owner).order("name").abortSignal(controller.signal)
      .then(({ data, error }) => { if (!controller.signal.aborted && !error) setAccounts(data as AccountOption[]); });
    client.from("categories").select("id,name").eq("user_id", owner).order("usage_count", { ascending: false }).abortSignal(controller.signal)
      .then(({ data, error }) => { if (!controller.signal.aborted && !error) setCategories(data as CategoryOption[]); });
    return () => controller.abort();
  }, [mode, owner, showInvestments]);

  const remove = async (movement: Movement) => {
    if (!confirm("¿Eliminar este movimiento? Esta acción no se puede deshacer.")) return;
    if (!supabase || !owner) return;
    const { data, error: deleteError } = await supabase.from("movements").delete().eq("id", movement.id).eq("user_id", owner).select("id").maybeSingle();
    if (deleteError || !data) setError("No pudimos eliminar el movimiento. Volvé a cargar el historial.");
    else setRealMovements((items) => items.filter((item) => item.id !== movement.id));
  };

  const openEdit = (movement: HistoryMovement) => {
    setEditing(movement);
    setEditAmount(String(movement.amount));
    setEditDescription(movement.description ?? "");
    setEditDate(movement.occurred_at.slice(0, 10));
    setEditAccount(movement.account_id);
    setEditDestination(movement.destination_account_id ?? "");
    const received = movement.destination_amount ?? (movement.exchange_rate && movement.destination && movement.destination.currency !== movement.currency
      ? resolveTransferAmounts(movement.amount, movement.currency, movement.destination.currency, { rate: movement.exchange_rate.toFixed(8) })?.destinationAmount : undefined);
    setEditReceived(received == null ? "" : String(received));
    setEditCategory(movement.category_id ?? "");
    setError("");
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || !supabase || !owner || busy) return;
    const adjustment = editing.type === "adjustment";
    const amount = adjustment ? parseSignedAmount(editAmount) : parseExpenseAmount(editAmount);
    if (amount === null || (adjustment ? amount === 0 : amount <= 0)) {
      setError(adjustment ? "Ingresá un ajuste distinto de cero." : "El importe debe ser mayor que cero.");
      return;
    }
    if (!editDate) { setError("Elegí una fecha válida."); return; }

    const account = accounts.find((item) => item.id === editAccount);
    if (!account) {
      setError("Seleccioná una cuenta válida.");
      return;
    }
    if (account.currency !== editing.currency) {
      setError("La cuenta y el movimiento deben usar la misma moneda.");
      return;
    }
    const isTransfer = editing.type === "transfer";
    const destination = accounts.find((item) => item.id === editDestination);
    const transfer = isTransfer && destination
      ? resolveTransferAmounts(amount, account.currency, destination.currency, { received: editReceived }) : null;
    if (isTransfer) {
      if (!destination || destination.id === account.id) { setError("Elegí dos cuentas distintas para la transferencia."); return; }
      if (!transfer) { setError("Ingresá un importe recibido válido en " + destination.currency + "."); return; }
    }

    const occurredAt = editDate === editing.occurred_at.slice(0, 10) ? editing.occurred_at : `${editDate}T12:00:00.000Z`;
    const transferUpdate = transfer && destination ? {
      destination_account_id: destination.id, destination_amount: transfer.destinationAmount,
      exchange_rate: transfer.exchangeRate, exchange_source: transfer.exchangeSource,
    } : {};
    setBusy(true);
    const { data, error: updateError } = await supabase.from("movements").update({
      account_id: editAccount,
      category_id: editCategory || null,
      amount: amount.toFixed(2),
      description: editDescription.trim() || null,
      occurred_at: occurredAt,
      ...transferUpdate,
    }).eq("id", editing.id).eq("user_id", owner).select("id").maybeSingle();
    setBusy(false);

    if (updateError || !data) {
      setError("No pudimos guardar el movimiento. Revisá los datos y volvé a intentar.");
      return;
    }

    setRealMovements((items) => items.map((item) => item.id === editing.id ? {
      ...item,
      account_id: editAccount,
      category_id: editCategory || null,
      amount,
      description: editDescription.trim() || null,
      occurred_at: occurredAt,
      account: account,
      ...transferUpdate,
      destination: transfer && destination ? destination : item.destination,
      category: categories.find((category) => category.id === editCategory) ?? null,
    } : item).sort((first, second) => second.occurred_at.localeCompare(first.occurred_at) || second.id.localeCompare(first.id)));
    setError("");
    setEditing(null);
  };

  if (mode === "real" && !loading && !user) return <section className="card mx-auto max-w-md"><h1 className="page-title">Historial real</h1><p className="mt-3 text-sm text-[var(--muted)]">Iniciá sesión para consultar tus movimientos.</p><a className="register-button mt-4 w-fit" href="/auth">Ingresar</a></section>;

  const demoItems = getDemoMovements().filter((m) =>
    (activeType === "all" || m.type === activeType || (activeType === "investment_buy" && m.type === "investment")) &&
    (!fromDate || m.date >= fromDate) &&
    `${m.description} ${m.category} ${m.account}`.toLowerCase().includes(query.toLowerCase())
  );

  const realItems = (loadedOwner === owner ? realMovements : []).filter((m) =>
    (activeType === "all" || m.type === activeType || (activeType === "investment_buy" && m.type === "investment_sell")) &&
    (accountFilter === "all" || m.account_id === accountFilter || m.destination_account_id === accountFilter) &&
    (!fromDate || m.occurred_at.slice(0, 10) >= fromDate) &&
    `${m.description ?? ""} ${m.category?.name ?? ""} ${m.account?.name ?? ""} ${m.destination?.name ?? ""}`.toLowerCase().includes(query.toLowerCase())
  );

  const items = mode === "demo" ? demoItems : realItems;

  const exportCsv = () => {
    const rows: MovementCsvRow[] = mode === "demo"
      ? demoItems.map((movement) => ({
          fecha: movement.date,
          tipo: movement.type,
          descripcion: movement.description,
          categoria: movement.category,
          cuenta: movement.account,
          importe: movement.amount,
          moneda: movement.currency ?? "ARS",
          cuenta_destino: "", importe_recibido: null, moneda_destino: "", tipo_de_cambio: null,
        }))
      : realItems.map((movement) => ({
          fecha: movement.occurred_at.slice(0, 10),
          tipo: movement.type,
          descripcion: movement.description ?? "",
          categoria: movement.category?.name ?? "",
          cuenta: movement.account?.name ?? "",
          importe: movement.amount,
          moneda: movement.currency,
          cuenta_destino: movement.destination?.name ?? "",
          importe_recibido: movement.destination_amount ?? (movement.type === "transfer" && movement.destination?.currency === movement.currency ? movement.amount : null),
          moneda_destino: movement.destination?.currency ?? "",
          tipo_de_cambio: movement.exchange_rate,
        }));

    const blob = new Blob(["\ufeff", movementCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `mis-finanzas-${expenseDate()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const editSource = accounts.find((account) => account.id === editAccount);
  const editTarget = accounts.find((account) => account.id === editDestination);
  const editingTransfer = editing?.type === "transfer";

  return <>
    <div className="page-heading"><div><p className="eyebrow">Consulta · {mode === "demo" ? "demostración" : "datos reales"}</p><h1 className="page-title">Movimientos</h1></div><button className="secondary-button" onClick={exportCsv} disabled={items.length === 0}>Exportar CSV</button></div>
    {error && <p className="error-message mb-3">{error}</p>}
    <section className="card">
      <div className="filters">
        <label className="search"><Search size={17}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar movimientos"/></label>
        <select className="filter-select" aria-label="Tipo de movimiento" value={activeType} onChange={(e) => setType(e.target.value)}><option value="all">Todos los tipos</option><option value="income">Ingresos</option><option value="expense">Gastos</option><option value="transfer">Transferencias</option>{showInvestments && <option value="investment_buy">Inversiones</option>}</select>
        {mode === "real" && <select className="filter-select" aria-label="Filtrar por cuenta" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}><option value="all">Todas las cuentas</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>}
        <input className="filter-select" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="Filtrar desde fecha"/>
      </div>
      <div className="divide-y divide-[var(--border)]">
        {mode === "demo" ? demoItems.map((m) => <div className="movement-row" key={m.id}><span className={`movement-icon ${m.type}`}><Pencil size={15}/></span><div className="min-w-0 flex-1"><strong>{m.description}</strong><span>{m.category} · {m.account} · {m.date}</span></div><strong className={m.amount > 0 ? "positive" : ""}>{m.amount > 0 ? "+" : ""}{expenseMoney(m.amount, m.currency)}</strong></div>) : realItems.map((movement) => {
          const investment = movement.investment_operations[0];
          const isInvestment = movement.type === "investment_buy" || movement.type === "investment_sell";
          const outgoing = movement.type === "expense" || movement.type === "transfer" || movement.type === "investment_buy" || movement.type === "fee"
            || (movement.type === "adjustment" && movement.amount < 0);
          const positive = movement.type === "income" || movement.type === "yield" || movement.type === "investment_sell";
          const destinationAmount = movement.destination_amount ?? (movement.destination?.currency === movement.currency ? movement.amount : null);
          return <div className="movement-row" key={movement.id}>
            <span className={`movement-icon ${movement.type}`}><Pencil size={15}/></span>
            <div className="min-w-0 flex-1">
              <strong>{movement.description || movementLabels[movement.type]}</strong>
              <span>{movement.category?.name || movementLabels[movement.type]} · {movement.account?.name || "Cuenta"}{movement.destination?.name ? ` → ${movement.destination.name}` : ""} · {movement.occurred_at.slice(0, 10)}</span>
            </div>
            <div className="movement-values"><strong className={positive ? "positive" : ""}>{outgoing ? "−" : "+"}{expenseMoney(Math.abs(movement.amount), movement.currency)}</strong>
              {movement.type === "transfer" && movement.destination && destinationAmount !== null && <span>+{expenseMoney(destinationAmount, movement.destination.currency)}</span>}
            </div>
            {investment ? showInvestments && <Link className="icon-button ml-2" aria-label="Editar operación de inversión" href={`/inversiones#operacion-${investment.id}`}><Pencil size={16}/></Link> : !isInvestment && <>
              <button className="icon-button ml-2" aria-label="Editar movimiento" onClick={() => openEdit(movement)}><Pencil size={16}/></button>
              <button className="icon-button ml-2 danger-button" aria-label="Eliminar movimiento" onClick={() => remove(movement)}><Trash2 size={16}/></button>
            </>}
          </div>;
        })}
        {items.length === 0 && <p className="py-8 text-center text-sm text-[var(--muted)]">{mode === "real" && loadedOwner !== owner ? "Cargando movimientos…" : "No hay movimientos para mostrar."}</p>}
      </div>
    </section>

    {editing && createPortal(<div className="history-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-movement-title">
      <div className="history-modal">
        <div className="card-heading"><div><p className="eyebrow">{editing.description || movementLabels[editing.type]}</p><h2 id="edit-movement-title">{editingTransfer ? "Editar transferencia" : "Editar movimiento"}</h2></div>
          <button type="button" className="icon-button" aria-label="Cerrar" disabled={busy} onClick={() => { setEditing(null); setError(""); }}><X size={17}/></button>
        </div>
        <form onSubmit={saveEdit}>
          {error && <p className="error-message mb-3" role="alert">{error}</p>}
          <fieldset className="form-grid" disabled={busy}>
            <label className="field"><span>{editingTransfer ? "Importe enviado" : "Importe"} ({editing.currency})</span><input inputMode="decimal" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} required/></label>
            <label className="field"><span>Fecha</span><input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} required/></label>
            <div className="field sm-span"><label htmlFor="history-edit-source">{editingTransfer ? "Cuenta de origen" : "Cuenta"}</label>
              <select id="history-edit-source" value={editAccount} onChange={(event) => {
                const id = event.target.value;
                setEditAccount(id);
                if (id === editDestination) { setEditDestination(""); setEditReceived(""); }
              }} required>
                <option value="">Elegí una cuenta</option>
                {accounts.filter((account) => (account.is_active || account.id === editing.account_id) && account.currency === editing.currency)
                  .map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
              </select>
            </div>
            {editingTransfer && <>
              <div className="field sm-span"><label htmlFor="history-edit-destination">Cuenta de destino</label>
                <select id="history-edit-destination" required value={editDestination} onChange={(event) => {
                  const next = accounts.find((account) => account.id === event.target.value);
                  if (next?.currency !== editTarget?.currency) {
                    setEditReceived(next?.id === editing.destination_account_id && editing.destination_amount !== null ? String(editing.destination_amount) : "");
                  }
                  setEditDestination(event.target.value);
                }}>
                  <option value="">Elegí una cuenta</option>
                  {accounts.filter((account) => account.id !== editAccount && (account.is_active || account.id === editing.destination_account_id))
                    .map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
                </select>
              </div>
              {editTarget && editSource && (editTarget.currency === editSource.currency
                ? <p className="sm-span text-sm text-[var(--muted)]">El importe recibido se actualiza junto con el enviado.</p>
                : <label className="field sm-span"><span>Importe recibido ({editTarget.currency})</span><input inputMode="decimal" value={editReceived} onChange={(e) => setEditReceived(e.target.value)} required/></label>)}
            </>}
            <label className="field sm-span"><span>Categoría</span><select value={editCategory} onChange={(e) => setEditCategory(e.target.value)}><option value="">Sin categoría</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label className="field sm-span"><span>Descripción</span><input value={editDescription} onChange={(e) => setEditDescription(e.target.value)}/></label>
            <button className="register-button sm-span h-12 w-full justify-center" type="submit">{busy ? "Guardando…" : "Guardar cambios"}</button>
          </fieldset>
        </form>
      </div>
    </div>, document.body)}
  </>;
}
