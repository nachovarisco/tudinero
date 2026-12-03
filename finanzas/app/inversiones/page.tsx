"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus, TrendingUp, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import type { Account } from "@/lib/database";

type Operation = {
  id: string;
  type: "buy" | "sell";
  quantity: string;
  unit_price: string;
  costs: string;
  currency: "ARS" | "USD";
  occurred_at: string;
  created_at: string;
  account_id: string;
  portfolio_id: string | null;
  movement: { amount: string; description: string | null } | null;
  asset: { id: string; symbol: string; name: string; type: string; currency: "ARS" | "USD" } | null;
};

type Portfolio = { id: string; name: string };
type AccountOption = Pick<Account, "id" | "name" | "currency" | "is_active">;

type Position = {
  symbol: string;
  name: string;
  type: string;
  currency: "ARS" | "USD";
  quantity: number;
  averageCost: number;
  invested: number;
  portfolioId: string | null;
  portfolioName: string;
};

const money = (value: number, currency: "ARS" | "USD") => new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

export default function InversionesPage() {
  const { mode, user, loading } = useFinance();
  const userId = user?.id;
  const [operations, setOperations] = useState<Operation[]>([]);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [showPortfolioForm, setShowPortfolioForm] = useState(false);
  const [portfolioName, setPortfolioName] = useState("");
  const [error, setError] = useState("");
  const [quotes, setQuotes] = useState<Record<string, number>>({});

  useEffect(() => {
    if (mode !== "real" || !supabase || !userId) return;
    const controller = new AbortController();
    supabase
      .from("investment_portfolios")
      .select("id,name")
      .eq("user_id", userId)
      .order("name")
      .abortSignal(controller.signal)
      .then(({ data, error: queryError }) => {
        if (controller.signal.aborted) return;
        if (queryError) setError(queryError.message);
        else setPortfolios(data ?? []);
      });
    supabase
      .from("accounts")
      .select("id,name,currency,is_active")
      .eq("user_id", userId)
      .order("name")
      .abortSignal(controller.signal)
      .then(({ data, error: queryError }) => {
        if (controller.signal.aborted) return;
        if (queryError) setError(queryError.message);
        else setAccounts((data ?? []) as AccountOption[]);
      });
    supabase
      .from("investment_operations")
      .select("id,type,quantity::text,unit_price::text,costs::text,currency,occurred_at,created_at,account_id,portfolio_id,asset:financial_assets(id,symbol,name,type,currency),movement:movements(amount::text,description)")
      .eq("user_id", userId)
      .order("occurred_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .abortSignal(controller.signal)
      .then(({ data, error: queryError }) => {
        if (controller.signal.aborted) return;
        if (queryError) setError(queryError.message);
        else setOperations((data ?? []).map((item) => {
          const asset = Array.isArray(item.asset) ? item.asset[0] : item.asset;
          const movement = Array.isArray(item.movement) ? item.movement[0] : item.movement;
          return {
            ...item,
            quantity: String(item.quantity),
            unit_price: String(item.unit_price),
            costs: String(item.costs),
            asset,
            movement: movement ? { ...movement, amount: String(movement.amount) } : null,
          };
        }) as unknown as Operation[]);
      });
    return () => controller.abort();
  }, [mode, userId]);

  const orderedOperations = useMemo(() => [...operations].sort((first, second) =>
    Date.parse(first.occurred_at) - Date.parse(second.occurred_at)
    || first.created_at.localeCompare(second.created_at)
    || first.id.localeCompare(second.id)
  ), [operations]);

  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (mode === "real" && target.startsWith("operacion-") && operations.length) {
      document.getElementById(target)?.scrollIntoView();
    }
  }, [mode, operations]);

  const positions = useMemo(() => {
    const map = new Map<string, Position>();
    for (const operation of orderedOperations) {
      if (!operation.asset) continue;
      const portfolioId = operation.portfolio_id ?? null;
      const portfolioName = portfolios.find((portfolio) => portfolio.id === portfolioId)?.name ?? "Sin cartera";
      const positionKey = `${portfolioId ?? "sin-cartera"}:${operation.asset.symbol}`;
      const current = map.get(positionKey) ?? {
        symbol: operation.asset.symbol,
        name: operation.asset.name,
        type: operation.asset.type,
        currency: operation.asset.currency,
        quantity: 0,
        averageCost: 0,
        invested: 0,
        portfolioId,
        portfolioName,
      };

      if (operation.type === "buy") {
        const quantity = Number(operation.quantity);
        const totalQuantity = current.quantity + quantity;
        const operationCost = quantity * Number(operation.unit_price) + Number(operation.costs);
        current.averageCost = totalQuantity > 0 ? (current.invested + operationCost) / totalQuantity : 0;
        current.invested += operationCost;
        current.quantity = totalQuantity;
      } else {
        current.quantity = Math.max(0, current.quantity - Number(operation.quantity));
        if (current.quantity === 0) {
          current.invested = 0;
          current.averageCost = 0;
        } else {
          current.invested = current.quantity * current.averageCost;
        }
      }
      map.set(positionKey, current);
    }
    return Array.from(map.values()).filter((position) => position.quantity > 0);
  }, [orderedOperations, portfolios]);

  useEffect(() => {
    const cryptoPositions = positions.filter((position) => position.type === "crypto");
    if (cryptoPositions.length === 0) return;

    let cancelled = false;
    Promise.all(cryptoPositions.map(async (position) => {
      const { symbol, currency, name } = position;
      const response = await fetch(`/api/quotes?symbol=${encodeURIComponent(symbol)}&name=${encodeURIComponent(name)}&currency=${encodeURIComponent(currency)}`);
      if (!response.ok) throw new Error("No se pudo consultar la cotización");
      const data = await response.json() as { price?: number | null };
      return [symbol, Number(data.price)] as const;
    })).then((entries) => {
      if (cancelled) return;
      setQuotes(Object.fromEntries(entries.filter(([, price]) => Number.isFinite(price) && price > 0)));
    }).catch(() => {
      if (!cancelled) setQuotes({});
    });

    return () => { cancelled = true; };
  }, [positions]);

  const portfolioTotals = useMemo(() => {
    const totals = new Map<string, { name: string; cost: number; current: number; currency: "ARS" | "USD" }>();
    for (const position of positions) {
      const key = position.portfolioId ?? "sin-cartera";
      const entry = totals.get(key) ?? {
        name: position.portfolioName,
        cost: 0,
        current: 0,
        currency: position.currency,
      };
      entry.cost += position.invested;
      entry.current += quotes[position.symbol] ? position.quantity * quotes[position.symbol] : position.invested;
      totals.set(key, entry);
    }
    return Array.from(totals.entries()).map(([id, value]) => ({ id, ...value }));
  }, [positions, quotes]);

  const totals = useMemo(() => positions.reduce((acc, position) => {
    acc[position.currency] = (acc[position.currency] ?? 0) + position.invested;
    return acc;
  }, { ARS: 0, USD: 0 } as Record<"ARS" | "USD", number>), [positions]);

  if (mode === "real" && !loading && !user) {
    return <section className="card mx-auto max-w-md"><h1 className="page-title">Inversiones reales</h1><p className="mt-3 text-sm text-[var(--muted)]">Iniciá sesión para consultar tu cartera.</p><a className="register-button mt-4 w-fit" href="/auth">Ingresar</a></section>;
  }

  const createPortfolio = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!supabase || !user || !portfolioName.trim()) return;
    const { data, error: insertError } = await supabase
      .from("investment_portfolios")
      .insert({ user_id: user.id, name: portfolioName.trim() })
      .select("id,name")
      .single();
    if (insertError) { setError(insertError.message); return; }
    setPortfolios((items) => [...items, data as Portfolio].sort((a, b) => a.name.localeCompare(b.name)));
    setPortfolioName("");
    setShowPortfolioForm(false);
  };

  const saveOperation = async (event: FormEvent<HTMLFormElement>, operation: Operation) => {
    event.preventDefault();
    if (!supabase || !userId || savingEdit || !operation.movement) return;

    const fields = new FormData(event.currentTarget);
    const date = String(fields.get("date"));
    const description = String(fields.get("description")).trim() || null;
    const accountId = String(fields.get("account"));
    const portfolioId = String(fields.get("portfolio")) || null;
    const quantity = String(fields.get("quantity"));
    const unitPrice = String(fields.get("price"));
    const costs = String(fields.get("costs"));
    const amount = String(fields.get("amount"));
    const occurredAt = date === operation.occurred_at.slice(0, 10)
      ? operation.occurred_at
      : `${date}T12:00:00.000Z`;

    setSavingEdit(true);
    setEditError("");
    const { error: saveError } = await supabase.rpc("update_investment_operation", {
      p_operation_id: operation.id,
      p_account_id: accountId,
      p_portfolio_id: portfolioId,
      p_quantity: quantity,
      p_unit_price: unitPrice,
      p_costs: costs,
      p_amount: amount,
      p_occurred_at: occurredAt,
      p_description: description,
    });
    setSavingEdit(false);

    if (saveError) {
      setEditError(saveError.message);
      return;
    }

    setOperations((items) => items.map((item) => item.id === operation.id ? {
      ...item,
      account_id: accountId,
      portfolio_id: portfolioId,
      quantity,
      unit_price: unitPrice,
      costs,
      occurred_at: occurredAt,
      movement: { amount, description },
    } : item));
    setEditing(null);
  };

  if (mode === "real") {
    return <>
      <div className="page-heading"><div><p className="eyebrow">Portafolio real</p><h1 className="page-title">Inversiones</h1></div><a href="/registrar?tipo=inversion" className="register-button"><Plus size={18}/>Nueva operación</a></div>
      {error && <p className="error-message mb-3">{error}</p>}
      <p className="mb-3 text-sm text-[var(--muted)]">Organizá inversiones por objetivo. Por ejemplo: “Cripto ahorro” para largo plazo o “Fondo de reserva” para proteger liquidez.</p>
      <button className="secondary-button mb-3" onClick={() => setShowPortfolioForm(true)}><Plus size={16}/>Nueva cartera</button>
      {showPortfolioForm && <form className="card mb-3 form-grid" onSubmit={createPortfolio}><label className="field sm-span"><span>Nombre de la cartera</span><input value={portfolioName} onChange={(event) => setPortfolioName(event.target.value)} placeholder="Ej. Cripto ahorro" required/></label><div className="sm-span flex gap-2"><button className="register-button h-11 flex-1 justify-center" type="submit">Crear cartera</button><button className="icon-button h-11 w-11" type="button" aria-label="Cancelar" onClick={() => setShowPortfolioForm(false)}><X size={16}/></button></div></form>}
      {portfolios.length > 0 && <section className="card mb-3"><p className="eyebrow">Tus carteras</p>{portfolioTotals.length > 0 ? <div className="mt-2 grid gap-2 sm:grid-cols-2">{portfolioTotals.map((portfolio) => { const profit = portfolio.current - portfolio.cost; return <article className="movement-row" key={portfolio.id}><div className="min-w-0 flex-1"><strong>{portfolio.name}</strong><span>Valor actual estimado</span></div><div className="text-right"><strong>{money(portfolio.current, portfolio.currency)}</strong><span>{profit >= 0 ? "+" : ""}{money(profit, portfolio.currency)}</span></div></article>; })}</div> : <div className="mt-2 flex flex-wrap gap-2">{portfolios.map((portfolio) => <span className="demo-badge" key={portfolio.id}>{portfolio.name}</span>)}</div>}</section>}
      <article className="investment-summary"><div><span>Costo invertido ARS</span><strong>{money(totals.ARS, "ARS")}</strong></div><div><span>Costo invertido USD</span><strong>{money(totals.USD, "USD")}</strong></div></article>
      <section className="card mt-3"><div className="card-heading"><div><p className="eyebrow">Posiciones reales</p><h2>Cartera</h2></div></div>{positions.length ? positions.map((position) => { const currentValue = quotes[position.symbol] ? position.quantity * quotes[position.symbol] : position.invested; const profit = currentValue - position.invested; return <div className="movement-row" key={`${position.portfolioId ?? "sin-cartera"}:${position.symbol}`}><span className="asset-icon">{position.symbol.slice(0, 1)}</span><div className="min-w-0 flex-1"><strong>{position.name}</strong><span>{position.quantity} · {position.symbol} · {position.portfolioName}</span></div><div className="text-right"><strong>{money(currentValue, position.currency)}</strong><span>{quotes[position.symbol] ? `${profit >= 0 ? "+" : ""}${money(profit, position.currency)} vs. costo` : `Costo medio ${money(position.averageCost, position.currency)}`}</span></div></div>; }) : <p className="py-8 text-center text-sm text-[var(--muted)]">Todavía no registraste posiciones de inversión.</p>}</section>
      <section className="card mt-3" aria-labelledby="investment-operations">
        <div className="card-heading"><h2 id="investment-operations">Operaciones</h2></div>
        {operations.length === 0 && <p className="py-8 text-center text-sm text-[var(--muted)]">Todavía no registraste compras ni ventas.</p>}
        <div className="divide-y divide-[var(--border)]">
          {[...orderedOperations].reverse().map((operation) => {
            const label = `${operation.type === "buy" ? "Compra" : "Venta"} de ${operation.asset?.symbol ?? "activo"}`;
            const portfolio = portfolios.find((item) => item.id === operation.portfolio_id);
            const compatibleAccounts = accounts.filter((account) => account.currency === operation.currency
              && (account.is_active || account.id === operation.account_id));
            const currentAccount = compatibleAccounts.find((account) => account.id === operation.account_id);
            const canEdit = compatibleAccounts.length > 0 && (!operation.portfolio_id || Boolean(portfolio));
            return <article key={operation.id} id={`operacion-${operation.id}`} className="scroll-mt-24 target:bg-[var(--surface-2)]">
              <div className="movement-row">
                <div className="min-w-0 flex-1">
                  <strong>{label}</strong>
                  <span>{operation.occurred_at.slice(0, 10)} · {Number(operation.quantity)} unidades · {portfolio?.name ?? "Sin cartera"}</span>
                </div>
                {operation.movement && <>
                  <strong>{money(Number(operation.movement.amount), operation.currency)}</strong>
                  <button type="button" className="icon-button" aria-label={`Editar ${label.toLowerCase()}`}
                    aria-expanded={editing === operation.id} disabled={savingEdit || !canEdit}
                    onClick={() => { setEditError(""); setEditing(editing === operation.id ? null : operation.id); }}>
                    <Pencil size={16}/>
                  </button>
                </>}
              </div>
              {editing === operation.id && operation.movement && <form className="form-grid px-2 pb-4" aria-label={`Editar ${label.toLowerCase()}`} onSubmit={(event) => saveOperation(event, operation)}>
                <label className="field"><span>Cantidad</span><input name="quantity" type="number" min="0.000000000001" step="0.000000000001" defaultValue={operation.quantity} required/></label>
                <label className="field"><span>Precio unitario ({operation.currency})</span><input name="price" type="number" min="0" step="0.00000001" defaultValue={operation.unit_price} required/></label>
                <label className="field"><span>Comisiones</span><input name="costs" type="number" min="0" step="0.01" defaultValue={operation.costs} required/></label>
                <label className="field"><span>Importe en cuenta ({operation.currency})</span><input name="amount" type="number" min="0.01" step="0.01" defaultValue={operation.movement.amount} required/></label>
                <label className="field"><span>Cuenta</span><select name="account" defaultValue={currentAccount?.id ?? ""} required>
                  <option value="" disabled>Seleccioná una cuenta</option>
                  {compatibleAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </select></label>
                <label className="field"><span>Cartera</span><select name="portfolio" defaultValue={operation.portfolio_id ?? ""}>
                  <option value="">Sin cartera</option>
                  {portfolios.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
                <label className="field"><span>Fecha</span><input name="date" type="date" defaultValue={operation.occurred_at.slice(0, 10)} required/></label>
                <label className="field"><span>Descripción</span><input name="description" defaultValue={operation.movement.description ?? ""}/></label>
                {editError && <p className="error-message sm-span" role="alert">{editError}</p>}
                <div className="sm-span flex flex-wrap gap-2">
                  <button type="submit" className="register-button" disabled={savingEdit}>{savingEdit ? "Guardando..." : "Guardar cambios"}</button>
                  <button type="button" className="secondary-button" disabled={savingEdit} onClick={() => setEditing(null)}>Cancelar</button>
                </div>
              </form>}
            </article>;
          })}
        </div>
      </section>
    </>;
  }

  const demoAssets = [
    { name: "Bitcoin", symbol: "BTC", amount: "0.0048", value: "$385.000" },
    { name: "CEDEAR Apple", symbol: "AAPL", amount: "3", value: "$300.000" },
  ];
  return <><div className="page-heading"><div><p className="eyebrow">Portafolio · demostración</p><h1 className="page-title">Inversiones</h1></div><a href="/registrar?tipo=inversion" className="register-button"><Plus size={18}/>Nueva operación</a></div>
    <article className="investment-summary"><div><span>Valor ficticio del portafolio</span><strong>$685.000</strong></div><div className="portfolio-change"><TrendingUp size={18}/>Datos demo</div></article>
    <section className="card mt-3"><div className="card-heading"><div><p className="eyebrow">Activos ficticios</p><h2>Posiciones</h2></div></div>{demoAssets.map((asset) => <div className="movement-row" key={asset.symbol}><span className="asset-icon">{asset.symbol.slice(0, 1)}</span><div className="min-w-0 flex-1"><strong>{asset.name}</strong><span>{asset.amount} · {asset.symbol}</span></div><div className="text-right"><strong>{asset.value}</strong></div></div>)}</section>
    <p className="demo-note">Datos ficticios de demostración. En datos reales, las cotizaciones disponibles se actualizan automáticamente.</p></>;
}
