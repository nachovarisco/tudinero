"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2, TrendingUp, X } from "lucide-react";
import { ManagementDialog, ManagementMenu } from "@/components/management-menu";
import { ManagedEntityRemoval } from "@/components/managed-entity-removal";
import { ManagedEntityArchive } from "@/components/managed-entity-archive";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { useModules } from "@/lib/module-provider";
import { compareInvestmentDates, investmentAmount, investmentDecimal, investmentPositions, type InvestmentKind } from "@/lib/investments";
import type { Account } from "@/lib/database";

type Operation = {
  id: string;
  type: InvestmentKind;
  asset_id: string;
  platform: string | null;
  calculated_cash: boolean;
  quantity: string;
  unit_price: string;
  costs: string;
  currency: "ARS" | "USD";
  occurred_at: string;
  created_at: string;
  account_id: string | null;
  portfolio_id: string | null;
  movement: { amount: string; description: string | null } | null;
  asset: { id: string; symbol: string; name: string; type: string; currency: "ARS" | "USD" } | null;
};

type Portfolio = { id: string; name: string; description: string | null; is_active: boolean };
type PortfolioAction = { kind: "edit" | "archive" | "remove"; portfolio: Portfolio };
type AccountOption = Pick<Account, "id" | "name" | "currency" | "is_active">;
type OperationRow = Omit<Operation, "platform" | "calculated_cash" | "asset" | "movement"> & {
  platform?: string | null;
  calculated_cash?: boolean;
  asset: Operation["asset"] | NonNullable<Operation["asset"]>[];
  movement: Operation["movement"] | NonNullable<Operation["movement"]>[];
};
const operationFields = "id,asset_id,type,quantity::text,unit_price::text,costs::text,currency,occurred_at,created_at,account_id,portfolio_id,asset:financial_assets(id,symbol,name,type,currency),movement:movements(amount::text,description)";

const money = (value: number, currency: "ARS" | "USD") => new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

export default function InversionesPage() {
  const { mode, user } = useFinance();
  const { modules, ready, failed } = useModules();
  if (!ready && !failed) return <p role="status">Cargando tus preferencias…</p>;
  if (!ready || !modules.investments) return <section className="mx-auto max-w-md"><h1 className="page-title">Inversiones</h1>
    <Link className="text-link mt-4" href="/configuracion">Personalizá tu Fluo</Link></section>;
  return <InvestmentOverview key={`${mode}:${user?.id ?? ""}`}/>;
}

function InvestmentOverview() {
  const { mode, user, loading } = useFinance();
  const userId = user?.id;
  const [operations, setOperations] = useState<Operation[]>([]);
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const editInFlight = useRef(false);
  const [showPortfolioForm, setShowPortfolioForm] = useState(false);
  const [portfolioName, setPortfolioName] = useState("");
  const [portfolioAction, setPortfolioAction] = useState<PortfolioAction | null>(null);
  const [portfolioNotice, setPortfolioNotice] = useState("");
  const [error, setError] = useState("");
  const [quotes, setQuotes] = useState<Record<string, number>>({});

  useEffect(() => {
    if (mode !== "real" || !supabase || !userId) return;
    const controller = new AbortController();
    const client = supabase;
    client.from("investment_portfolios").select("id,name,description,is_active").eq("user_id", userId)
      .order("name").abortSignal(controller.signal).then(async ({ data, error: queryError }) => {
        if (queryError?.code === "42703" || queryError?.code === "PGRST204") {
          const legacy = await client.from("investment_portfolios").select("id,name").eq("user_id", userId)
            .order("name").abortSignal(controller.signal);
          if (controller.signal.aborted) return;
          if (legacy.error) setError(legacy.error.message);
          else setPortfolios(legacy.data.map(portfolio => ({ ...portfolio, description: null, is_active: true })));
          return;
        }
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
    const loadOperations = async () => {
      const rows: Operation[] = [];
      const pageSize = 500;
      let migrationPresent = true;
      for (let offset = 0; ; offset += pageSize) {
        const read = () => client.from("investment_operations")
          .select(migrationPresent ? `${operationFields},platform,calculated_cash` as const : operationFields)
          .eq("user_id", userId).order("id").range(offset, offset + pageSize - 1).abortSignal(controller.signal)
          .overrideTypes<OperationRow[], { merge: false }>();
        let { data, error: queryError } = await read();
        if (migrationPresent && (queryError?.code === "42703" || queryError?.code === "PGRST204")) {
          migrationPresent = false;
          ({ data, error: queryError } = await read());
        }
        if (controller.signal.aborted) return;
        if (queryError) { setError(queryError.message); return; }
        rows.push(...(data ?? []).map((item) => {
          const asset = Array.isArray(item.asset) ? item.asset[0] : item.asset;
          const movement = Array.isArray(item.movement) ? item.movement[0] : item.movement;
          return {
            ...item,
            quantity: String(item.quantity),
            unit_price: String(item.unit_price),
            costs: String(item.costs),
            platform: item.platform ?? null,
            calculated_cash: item.calculated_cash ?? false,
            asset,
            movement: movement ? { ...movement, amount: String(movement.amount) } : null,
          };
        }));
        if ((data?.length ?? 0) < pageSize) { setOperations(rows); return; }
      }
    };
    void loadOperations();
    return () => controller.abort();
  }, [mode, userId]);

  const orderedOperations = useMemo(() => [...operations].sort(compareInvestmentDates), [operations]);

  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (mode === "real" && target.startsWith("operacion-") && operations.length) {
      document.getElementById(target)?.scrollIntoView();
    }
  }, [mode, operations]);

  const basis = useMemo(() => investmentPositions(operations), [operations]);
  const positions = useMemo(() => {
    const assets = new Map(operations.map(operation => [operation.asset_id, operation.asset]));
    return basis.positions.flatMap(position => {
      const asset = assets.get(position.assetId);
      if (!asset) return [];
      return [{
        ...position, name: asset.name, symbol: asset.symbol, type: asset.type,
        portfolioName: portfolios.find(portfolio => portfolio.id === position.portfolioId)?.name ?? "Sin cartera",
        quoteKey: `${asset.symbol}:${position.currency}`,
      }];
    });
  }, [basis, operations, portfolios]);

  useEffect(() => {
    const cryptoPositions = positions.filter((position) => position.type === "crypto");
    if (cryptoPositions.length === 0) return;

    const controller = new AbortController();
    const unique = [...new Map(cryptoPositions.map(position => [position.quoteKey, position])).values()];
    Promise.allSettled(unique.map(async ({ symbol, currency, name, quoteKey }) => {
      const response = await fetch(`/api/quotes?symbol=${encodeURIComponent(symbol)}&name=${encodeURIComponent(name)}&currency=${encodeURIComponent(currency)}`, { signal: controller.signal });
      if (!response.ok) return [quoteKey, 0] as const;
      const data = await response.json() as { price?: number | null };
      return [quoteKey, Number(data.price)] as const;
    })).then((entries) => {
      if (controller.signal.aborted) return;
      setQuotes(Object.fromEntries(entries.flatMap(entry => entry.status === "fulfilled" && entry.value[1] > 0 && Number.isFinite(entry.value[1]) ? [entry.value] : [])));
    });

    return () => controller.abort();
  }, [positions]);

  const portfolioTotals = useMemo(() => {
    const totals = new Map<string, { portfolioId: string | null; cost: number; current: number; currency: "ARS" | "USD" }>();
    for (const position of positions) {
      const key = `${position.portfolioId ?? "sin-cartera"}:${position.currency}`;
      const entry = totals.get(key) ?? {
        portfolioId: position.portfolioId,
        cost: 0,
        current: 0,
        currency: position.currency,
      };
      entry.cost += position.invested;
      entry.current += quotes[position.quoteKey] ? position.quantity * quotes[position.quoteKey] : position.invested;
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
    setPortfolios((items) => [...items, { ...data, is_active: true, description: null }].sort((a, b) => a.name.localeCompare(b.name)));
    setPortfolioName("");
    setShowPortfolioForm(false);
  };

  const saveOperation = async (event: FormEvent<HTMLFormElement>, operation: Operation) => {
    event.preventDefault();
    const opening = operation.type === "opening";
    if (!supabase || !userId || editInFlight.current || (!opening && !operation.movement)) return;

    const fields = new FormData(event.currentTarget);
    const date = String(fields.get("date"));
    const description = String(fields.get("description") ?? "").trim() || null;
    const accountId = opening ? null : String(fields.get("account"));
    const portfolioId = String(fields.get("portfolio")) || null;
    const quantity = investmentDecimal(String(fields.get("quantity")), 12);
    const unitPrice = investmentDecimal(String(fields.get("price")), 8);
    const costs = opening ? "0" : investmentDecimal(String(fields.get("costs")), 2);
    const amount = opening ? null : operation.calculated_cash && quantity && unitPrice && costs !== null
      ? investmentAmount(operation.type, quantity, unitPrice, costs) : investmentDecimal(String(fields.get("amount")), 2);
    if (!quantity || !unitPrice || costs === null || (!opening && !amount)) {
      setEditError("Revisá la cantidad, el precio y el importe.");
      return;
    }
    const occurredAt = date === operation.occurred_at.slice(0, 10)
      ? operation.occurred_at
      : `${date}T12:00:00.000Z`;

    setSavingEdit(true);
    editInFlight.current = true;
    setEditError("");
    try {
      const { error: saveError } = await supabase.rpc("update_investment_operation", {
        p_operation_id: operation.id,
        p_account_id: accountId,
        p_portfolio_id: portfolioId,
        p_quantity: quantity,
        p_unit_price: unitPrice,
        p_costs: costs,
        p_amount: operation.calculated_cash ? null : amount,
        p_occurred_at: occurredAt,
        p_description: description,
      });
      if (saveError) { setEditError(saveError.message); return; }

      setOperations((items) => items.map((item) => item.id === operation.id ? {
        ...item,
        account_id: accountId,
        portfolio_id: portfolioId,
        quantity,
        unit_price: unitPrice,
        costs,
        occurred_at: occurredAt,
        movement: amount ? { amount, description } : null,
      } : item));
      setEditing(null);
    } catch {
      setEditError("No pudimos verificar los cambios. Volvé a intentar.");
    } finally {
      editInFlight.current = false;
      setSavingEdit(false);
    }
  };

  if (mode === "real") {
    function portfolioRow(portfolio: Portfolio) {
      const choose = (kind: PortfolioAction["kind"]) => () => { setPortfolioNotice(""); setPortfolioAction({ kind, portfolio }); };
      const values = portfolioTotals.filter(total => total.portfolioId === portfolio.id);
      return <article key={portfolio.id} className="portfolio-row">
        <div><h3>{portfolio.name}</h3>{portfolio.description && <p>{portfolio.description}</p>}
          {values.map(total => <p key={total.id}>
            {total.currency} · {money(total.current, total.currency)} · {total.current >= total.cost ? "+" : ""}{money(total.current - total.cost, total.currency)} vs. costo
          </p>)}
        </div>
        <ManagementMenu label={portfolio.name} actions={[
          { label: "Editar portfolio", icon: Pencil, select: choose("edit") },
          { label: portfolio.is_active ? "Archivar portfolio" : "Reactivar portfolio", icon: portfolio.is_active ? Archive : ArchiveRestore, select: choose("archive") },
          { label: "Eliminar portfolio", icon: Trash2, select: choose("remove"), destructive: true },
        ]}/>
      </article>;
    }

    const activePortfolios = portfolios.filter(portfolio => portfolio.is_active);
    const archivedPortfolios = portfolios.filter(portfolio => !portfolio.is_active);

    return <>
      <div className="page-heading"><h1 className="page-title">Inversiones</h1><Link href="/inversiones/registrar" className="register-button"><Plus size={18}/>Registrar inversión</Link></div>
      {error && <p className="error-message mb-3">{error}</p>}
      {basis.inconsistent && <p className="error-message mb-3">Hay ventas históricas con unidades insuficientes en su cartera y moneda. Revisá esas operaciones antes de usar los totales.</p>}
      <button className="secondary-button mb-3" onClick={() => setShowPortfolioForm(true)}><Plus size={16}/>Nueva cartera</button>
      {showPortfolioForm && <form className="card mb-3 form-grid" onSubmit={createPortfolio}><label className="field sm-span"><span>Nombre de la cartera</span><input value={portfolioName} onChange={(event) => setPortfolioName(event.target.value)} placeholder="Ej. Cripto ahorro" required/></label><div className="sm-span flex gap-2"><button className="register-button h-11 flex-1 justify-center" type="submit">Crear cartera</button><button className="icon-button h-11 w-11" type="button" aria-label="Cancelar" onClick={() => setShowPortfolioForm(false)}><X size={16}/></button></div></form>}
      {portfolioNotice && <p className="success-message mb-3" role="status">{portfolioNotice}</p>}
      {portfolios.length > 0 && <section className="card mb-3" aria-labelledby="portfolio-heading">
        <div className="card-heading"><h2 id="portfolio-heading">Tus portfolios</h2></div>
        {activePortfolios.map(portfolioRow)}
        {portfolioTotals.filter(total => !total.portfolioId).map(total => <div className="portfolio-row" key={total.id}>
          <div><h3>Sin cartera</h3><p>{total.currency} · {money(total.current, total.currency)} · {total.current >= total.cost ? "+" : ""}{money(total.current - total.cost, total.currency)} vs. costo</p></div>
        </div>)}
        {archivedPortfolios.length > 0 && <details className="management-archive">
          <summary>Portfolios archivados · {archivedPortfolios.length}</summary>
          {archivedPortfolios.map(portfolioRow)}
        </details>}
      </section>}
      <article className="investment-summary"><div><span>Costo invertido ARS</span><strong>{money(totals.ARS, "ARS")}</strong></div><div><span>Costo invertido USD</span><strong>{money(totals.USD, "USD")}</strong></div></article>
      <section className="card mt-3"><div className="card-heading"><h2>Cartera</h2></div>{positions.length ? positions.map((position) => {
        const quote = quotes[position.quoteKey];
        const currentValue = quote ? position.quantity * quote : position.invested;
        const profit = currentValue - position.invested;
        return <div className="movement-row" key={position.key}><span className="asset-icon">{position.symbol.slice(0, 1)}</span>
          <div className="min-w-0 flex-1"><strong>{position.name}</strong><span>{position.quantity} · {position.symbol} · {position.portfolioName} · {position.currency}</span></div>
          <div className="text-right"><strong>{money(currentValue, position.currency)}</strong><span>{quote ? `${profit >= 0 ? "+" : ""}${money(profit, position.currency)} vs. costo` : `Costo medio ${money(position.averageCost, position.currency)}`}</span></div>
        </div>;
      }) : <p className="py-8 text-center text-sm text-[var(--muted)]">Todavía no registraste posiciones de inversión.</p>}</section>
      <section className="card mt-3" aria-labelledby="investment-operations">
        <div className="card-heading"><h2 id="investment-operations">Operaciones</h2></div>
        {operations.length === 0 && <p className="py-8 text-center text-sm text-[var(--muted)]">Todavía no registraste posiciones ni operaciones.</p>}
        <div className="divide-y divide-[var(--border)]">
          {[...orderedOperations].reverse().map((operation) => {
            const opening = operation.type === "opening";
            const label = `${opening ? "Posición inicial" : operation.type === "buy" ? "Compra" : "Venta"} · ${operation.asset?.symbol ?? "Activo"}`;
            const portfolio = portfolios.find((item) => item.id === operation.portfolio_id);
            const compatibleAccounts = accounts.filter((account) => account.currency === operation.currency
              && (account.is_active || account.id === operation.account_id));
            const currentAccount = compatibleAccounts.find((account) => account.id === operation.account_id);
            const canEdit = (opening || compatibleAccounts.length > 0) && (!operation.portfolio_id || Boolean(portfolio));
            return <article key={operation.id} id={`operacion-${operation.id}`} className="scroll-mt-24 target:bg-[var(--surface-2)]">
              <div className="movement-row">
                <div className="min-w-0 flex-1">
                  <strong>{label}</strong>
                  <span>{operation.occurred_at.slice(0, 10)} · {Number(operation.quantity)} unidades · {portfolio?.name ?? "Sin cartera"}{operation.platform && ` · ${operation.platform}`}</span>
                </div>
                {(opening || operation.movement) && <>
                  <strong>{money(opening ? Number(operation.quantity) * Number(operation.unit_price) : Number(operation.movement?.amount), operation.currency)}</strong>
                  <button type="button" className="icon-button" aria-label={`Editar ${label.toLowerCase()}`}
                    aria-expanded={editing === operation.id} disabled={savingEdit || !canEdit}
                    onClick={() => { setEditError(""); setEditing(editing === operation.id ? null : operation.id); }}>
                    <Pencil size={16}/>
                  </button>
                </>}
              </div>
              {editing === operation.id && (opening || operation.movement) && <form className="form-grid px-2 pb-4" aria-label={`Editar ${label.toLowerCase()}`} onSubmit={(event) => saveOperation(event, operation)}>
                <label className="field"><span>Cantidad</span><input name="quantity" type="number" min="0.000000000001" step="0.000000000001" defaultValue={operation.quantity} required/></label>
                <label className="field"><span>Precio unitario ({operation.currency})</span><input name="price" type="number" min="0" step="0.00000001" defaultValue={operation.unit_price} required/></label>
                {!opening && <label className="field"><span>Comisiones</span><input name="costs" type="number" min="0" step="0.01" defaultValue={operation.costs} required/></label>}
                {!opening && !operation.calculated_cash && <label className="field"><span>Importe del comprobante ({operation.currency})</span><input name="amount" type="number" min="0.01" step="0.01" defaultValue={operation.movement?.amount} required/></label>}
                {!opening && <label className="field"><span>Cuenta</span><select name="account" defaultValue={currentAccount?.id ?? ""} required>
                  <option value="" disabled>Seleccioná una cuenta</option>
                  {compatibleAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </select></label>}
                <label className="field"><span>Cartera</span><select name="portfolio" defaultValue={operation.portfolio_id ?? ""}>
                  <option value="">Sin cartera</option>
                  {portfolios.filter(item => item.is_active || item.id === operation.portfolio_id).map((item) =>
                    <option key={item.id} value={item.id}>{item.name}{item.is_active ? "" : " · Archivado"}</option>)}
                </select></label>
                <label className="field"><span>Fecha</span><input name="date" type="date" defaultValue={operation.occurred_at.slice(0, 10)} required/></label>
                {!opening && <label className="field"><span>Descripción</span><input name="description" defaultValue={operation.movement?.description ?? ""}/></label>}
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
      {portfolioAction?.kind === "edit" && userId && <PortfolioEdit portfolio={portfolioAction.portfolio} owner={userId} onClose={() => setPortfolioAction(null)}
        onSaved={updated => {
          setPortfolios(items => items.map(item => item.id === updated.id ? updated : item).sort((a, b) => a.name.localeCompare(b.name)));
          setPortfolioAction(null);
          setPortfolioNotice("Portfolio actualizado.");
        }}/>}
      {portfolioAction?.kind === "archive" && userId && <ManagedEntityArchive kind="portfolio" owner={userId}
        id={portfolioAction.portfolio.id} name={portfolioAction.portfolio.name} active={portfolioAction.portfolio.is_active}
        onClose={() => setPortfolioAction(null)} onSaved={() => {
          const { id, is_active } = portfolioAction.portfolio;
          setPortfolios(items => items.map(item => item.id === id ? { ...item, is_active: !is_active } : item));
          setPortfolioAction(null);
          setPortfolioNotice(is_active ? "Portfolio archivado." : "Portfolio reactivado.");
        }}/>}
      {portfolioAction?.kind === "remove" && <ManagedEntityRemoval kind="portfolio" id={portfolioAction.portfolio.id} name={portfolioAction.portfolio.name}
        onClose={() => setPortfolioAction(null)} onArchive={portfolioAction.portfolio.is_active ? () => setPortfolioAction({ ...portfolioAction, kind: "archive" }) : undefined}
        onRemoved={() => {
          setPortfolios(items => items.filter(item => item.id !== portfolioAction.portfolio.id));
          setPortfolioAction(null);
          setPortfolioNotice("Portfolio eliminado.");
        }}/>}
    </>;
  }

  const demoAssets = [
    { name: "Bitcoin", symbol: "BTC", amount: "0.0048", value: "$385.000" },
    { name: "CEDEAR Apple", symbol: "AAPL", amount: "3", value: "$300.000" },
  ];
  return <><div className="page-heading"><div><p className="eyebrow">Portafolio · demostración</p><h1 className="page-title">Inversiones</h1></div><Link href="/inversiones/registrar" className="register-button"><Plus size={18}/>Registrar inversión</Link></div>
    <article className="investment-summary"><div><span>Valor ficticio del portafolio</span><strong>$685.000</strong></div><div className="portfolio-change"><TrendingUp size={18}/>Datos demo</div></article>
    <section className="card mt-3"><div className="card-heading"><div><p className="eyebrow">Activos ficticios</p><h2>Posiciones</h2></div></div>{demoAssets.map((asset) => <div className="movement-row" key={asset.symbol}><span className="asset-icon">{asset.symbol.slice(0, 1)}</span><div className="min-w-0 flex-1"><strong>{asset.name}</strong><span>{asset.amount} · {asset.symbol}</span></div><div className="text-right"><strong>{asset.value}</strong></div></div>)}</section>
    <p className="demo-note">Datos ficticios de demostración. En datos reales, las cotizaciones disponibles se actualizan automáticamente.</p></>;
}

function PortfolioEdit({ portfolio, owner, onClose, onSaved }: {
  portfolio: Portfolio; owner: string; onClose: () => void; onSaved: (portfolio: Portfolio) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name")).trim();
    const description = String(fields.get("description")).trim() || null;
    if (!name) { setError("Ingresá un nombre."); return; }
    setBusy(true);
    setError("");
    try {
      const { data, error } = await supabase.from("investment_portfolios").update({ name, description })
        .eq("id", portfolio.id).eq("user_id", owner).select("id,name,description,is_active").maybeSingle();
      if (error || !data) {
        setError(error?.code === "23505" ? "Ya tenés un portfolio con ese nombre."
          : error?.code === "PGRST204" ? "Falta aplicar la migración de gestión."
            : "No pudimos guardar los cambios.");
        return;
      }
      onSaved(data);
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title="Editar portfolio" onClose={onClose} busy={busy}>
    <form onSubmit={save}>
      <fieldset className="form-grid" disabled={busy}>
        <label className="field sm-span"><span>Nombre</span><input name="name" defaultValue={portfolio.name} required maxLength={80}/></label>
        <label className="field sm-span"><span>Descripción u objetivo (opcional)</span>
          <textarea name="description" defaultValue={portfolio.description ?? ""} maxLength={160} rows={2}/>
        </label>
      </fieldset>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="management-footer"><button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button className="register-button" type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button></div>
    </form>
  </ManagementDialog>;
}
