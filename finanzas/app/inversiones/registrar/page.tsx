"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, ChevronDown } from "lucide-react";
import { demoAccounts } from "@/lib/demo-data";
import type { Account, Currency } from "@/lib/database";
import { expenseDate, expenseMoney } from "@/lib/expense-entry";
import { useFinance } from "@/lib/finance-provider";
import { investmentAmount, investmentDecimal, type AssetType, type InvestmentKind } from "@/lib/investments";
import { useModules } from "@/lib/module-provider";
import { supabase } from "@/lib/supabase";

const kinds = { opening: "Posición existente", buy: "Nueva compra", sell: "Venta" } satisfies Record<InvestmentKind, string>;
const assets = { crypto: "Cripto", cedear: "CEDEAR", stock: "Acción", bond: "Bono", fund: "Fondo", other: "Otro" } satisfies Record<AssetType, string>;
type Portfolio = { id: string; name: string };
type CatalogItem = { id: string; symbol: string; name: string };
type Data = { accounts: Pick<Account, "id" | "name" | "currency">[]; portfolios: Portfolio[] };

export default function InvestmentEntryPage() {
  const { mode, user } = useFinance();
  const { modules, ready, failed } = useModules();
  if (!ready && !failed) return <p role="status">Cargando tus preferencias…</p>;
  if (!ready || !modules.investments) return <section className="mx-auto max-w-xl">
    <h1 className="page-title">Inversiones</h1>
    <Link href="/configuracion" className="text-link mt-4">Personalizá tu Fluo</Link>
  </section>;
  if (mode === "real" && !user) return <Link href="/auth" className="register-button">Iniciar sesión</Link>;
  return <InvestmentForm key={`${mode}:${user?.id ?? ""}`} owner={mode === "real" ? user?.id : undefined}/>;
}

function InvestmentForm({ owner }: { owner?: string }) {
  const [kind, setKind] = useState<InvestmentKind>("opening");
  const [asset, setAsset] = useState<AssetType>("crypto");
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [commission, setCommission] = useState("");
  const [accountId, setAccountId] = useState("");
  const [portfolioId, setPortfolioId] = useState("");
  const [platform, setPlatform] = useState("");
  const [date, setDate] = useState(expenseDate);
  const [data, setData] = useState<Data | null>(() => owner ? null : {
    accounts: demoAccounts.map(({ name, currency }) => ({ id: `demo:${name}`, name, currency })),
    portfolios: [],
  });
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<{ query: string; items: CatalogItem[] }>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<{ payload: string; key: string } | null>(null);

  useEffect(() => {
    const client = supabase;
    if (!owner || !client) return;
    const controller = new AbortController();
    Promise.all([
      client.from("accounts").select("id,name,currency").eq("user_id", owner).eq("is_active", true).order("name").abortSignal(controller.signal),
      client.from("investment_portfolios").select("id,name").eq("user_id", owner).eq("is_active", true).order("name").abortSignal(controller.signal),
    ]).then(async ([accounts, portfolios]) => {
      if (portfolios.error?.code === "42703" || portfolios.error?.code === "PGRST204") {
        portfolios = await client.from("investment_portfolios").select("id,name").eq("user_id", owner).order("name").abortSignal(controller.signal);
      }
      if (controller.signal.aborted) return;
      if (accounts.error || portfolios.error) setLoadError(true);
      else setData({ accounts: (accounts.data ?? []) as Data["accounts"], portfolios: portfolios.data ?? [] });
    });
    return () => controller.abort();
  }, [owner, attempt]);

  const catalogQuery = query.trim();
  useEffect(() => {
    if (asset !== "crypto" || catalogQuery.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/crypto-assets?q=${encodeURIComponent(catalogQuery)}`, { signal: controller.signal });
        const result = response.ok ? await response.json() as { assets?: CatalogItem[] } : undefined;
        if (!controller.signal.aborted) setMatches({ query: catalogQuery, items: result?.assets ?? [] });
      } catch {
        if (!controller.signal.aborted) setMatches({ query: catalogQuery, items: [] });
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [asset, catalogQuery]);

  const opening = kind === "opening";
  const cashAccounts = data?.accounts.filter(account => account.currency === currency) ?? [];
  const account = cashAccounts.find(item => item.id === accountId) ?? cashAccounts[0];
  const units = investmentDecimal(quantity, 12);
  const unitPrice = investmentDecimal(price, 8, true);
  const fee = opening ? "0" : investmentDecimal(commission || "0", 2, true);
  const total = units && unitPrice && fee ? investmentAmount(kind, units, unitPrice, fee) : null;
  const totalLabel = opening ? "Capital invertido" : kind === "buy" ? "Sale de la cuenta" : "Entra en la cuenta";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !data) return;
    if (!symbol.trim() || !units || !unitPrice || fee === null || !total || !date || (!opening && !account)) {
      setError("Revisá el símbolo, la cantidad, el precio y los datos de la operación.");
      return;
    }
    if (!owner) { setSaved(true); return; }
    if (!supabase) return;
    const fields = {
      p_kind: kind, p_asset_type: asset, p_symbol: symbol.trim().toUpperCase(), p_name: name.trim() || symbol.trim().toUpperCase(),
      p_currency: currency, p_quantity: units, p_unit_price: unitPrice, p_costs: fee,
      p_portfolio_id: portfolioId || null, p_account_id: opening ? null : account?.id ?? null,
      p_platform: platform.trim() || null, p_occurred_at: `${date}T12:00:00.000Z`,
    };
    const payload = JSON.stringify(fields);
    if (request.current?.payload !== payload) request.current = { payload, key: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const { error: failure } = await supabase.rpc("register_investment_entry", { ...fields, p_idempotency_key: request.current.key });
      if (failure) {
        setError(failure.code === "PGRST202" ? "Falta aplicar la migración de inversiones." : failure.message);
        return;
      }
      setSaved(true);
    } catch {
      setError("No pudimos verificar el guardado. Podés volver a intentar.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <section className="mx-auto max-w-xl">
    <Link href="/inversiones" className="text-link mb-3 min-h-11"><ArrowLeft size={17} aria-hidden="true"/> Inversiones</Link>
    <h1 className="page-title">{saved ? owner ? "Operación guardada" : "Cálculo de prueba" : "Registrar inversión"}</h1>
    {saved ? <div className="card mt-4">
      <p className="text-sm text-[var(--muted)]" role="status">{kinds[kind]} · {symbol.toUpperCase()}</p>
      <strong className="mt-2 block text-3xl">{expenseMoney(Number(total), currency)}</strong>
      {opening && <p className="mt-2 text-sm text-[var(--muted)]">Registrada como parte del patrimonio. Las cuentas conservan sus saldos.</p>}
      <Link href="/inversiones" className="register-button mt-4">Ver inversiones <Check size={17} aria-hidden="true"/></Link>
    </div> : loadError ? <div className="mt-4"><p className="error-message" role="alert">No pudimos cargar las cuentas y carteras.</p>
      <button type="button" className="secondary-button mt-3" onClick={() => { setLoadError(false); setAttempt(value => value + 1); }}>Reintentar</button>
    </div> : !data ? <p className="mt-4" role="status">Cargando cuentas y carteras…</p> : <form className="mt-4" onSubmit={submit}>
      <fieldset disabled={busy}>
        <div className="grid grid-cols-3 gap-1 border-b border-[var(--border)]" role="group" aria-label="Operación">
          {(Object.keys(kinds) as InvestmentKind[]).map(option => <button key={option} type="button" aria-pressed={kind === option} className={`min-h-12 border-b-2 px-1 text-sm font-semibold ${kind === option ? "border-[var(--accent)] text-[var(--accent)]" : "border-transparent text-[var(--muted)]"}`}
            onClick={() => { setKind(option); setError(""); }}>{kinds[option]}</button>)}
        </div>
        {opening && <p className="mt-3 text-sm text-[var(--muted)]">Cargá lo que ya tenías y su precio promedio. Tus cuentas conservan el saldo actual.</p>}
        <div className="form-grid">
          <label className="field"><span>Tipo de activo</span><select value={asset} onChange={event => setAsset(event.target.value as AssetType)}>
            {Object.entries(assets).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label className="field"><span>Moneda</span><select value={currency} onChange={event => setCurrency(event.target.value as Currency)}><option>USD</option><option>ARS</option></select></label>
          {asset === "crypto" && <details className="sm-span border-b border-[var(--border)]">
            <summary className="min-h-11 py-2 text-sm font-semibold text-[var(--accent)]">Buscar en el catálogo de cripto</summary>
            <label className="field"><span>Nombre o símbolo</span><input value={query} placeholder="Ej. Bitcoin" onChange={event => setQuery(event.target.value)} maxLength={60}/></label>
            {catalogQuery.length >= 2 && (matches?.query === catalogQuery ? matches.items.length ? <ul className="divide-y divide-[var(--border)]">
              {matches.items.slice(0, 5).map(item => <li key={item.id}><button type="button" className="min-h-11 w-full text-left text-sm" onClick={() => {
                setSymbol(item.symbol.toUpperCase()); setName(item.name); setQuery("");
              }}>{item.name} · {item.symbol.toUpperCase()}</button></li>)}
            </ul> : <p className="py-2 text-sm text-[var(--muted)]">Podés ingresar el símbolo manualmente.</p>
              : <p className="py-2 text-sm text-[var(--muted)]" role="status">Buscando…</p>)}
          </details>}
          <label className="field"><span>Símbolo</span><input value={symbol} onChange={event => setSymbol(event.target.value)} placeholder="Ej. BTC" maxLength={32} autoCapitalize="characters" required/></label>
          <label className="field"><span>Nombre (opcional)</span><input value={name} onChange={event => setName(event.target.value)} maxLength={120}/></label>
          <label className="field"><span>Unidades</span><input value={quantity} onChange={event => setQuantity(event.target.value)} placeholder="Ej. 0,01" inputMode="decimal" maxLength={32} required/></label>
          <label className="field"><span>{opening ? "Costo promedio por unidad" : "Precio por unidad"}</span><input value={price} onChange={event => setPrice(event.target.value)} placeholder="Ej. 75.000" inputMode="decimal" maxLength={30} required/></label>
          <label className="field sm-span"><span>{opening ? "Cartera" : "Cartera de la operación"} (opcional)</span><select value={portfolioId} onChange={event => setPortfolioId(event.target.value)}>
            <option value="">Sin cartera</option>{data.portfolios.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          {!opening && <label className="field sm-span"><span>{kind === "sell" ? "Cuenta que recibe el dinero" : "Cuenta de origen"}</span>
            {account ? <select value={account.id} onChange={event => setAccountId(event.target.value)}>
              {cashAccounts.map(item => <option key={item.id} value={item.id}>{item.name} · {currency}</option>)}
            </select> : <Link href="/cuentas" className="text-link min-h-11">Agregá una cuenta en {currency}</Link>}
          </label>}
          <details className="sm-span border-y border-[var(--border)]">
            <summary className="flex min-h-11 items-center justify-between text-sm font-semibold text-[var(--accent)]">{opening ? "Fecha o plataforma" : "Fecha, plataforma o comisión"} <ChevronDown size={16} aria-hidden="true"/></summary>
            <div className="form-grid">
              <label className="field"><span>Fecha</span><input type="date" value={date} max={expenseDate()} onChange={event => setDate(event.target.value || expenseDate())}/></label>
              <label className="field"><span>Plataforma (opcional)</span><input value={platform} onChange={event => setPlatform(event.target.value)} placeholder="Ej. Binance" maxLength={80}/></label>
              {!opening && <label className="field"><span>Comisión (opcional)</span><input value={commission} onChange={event => setCommission(event.target.value)} placeholder="0" inputMode="decimal" maxLength={24}/></label>}
            </div>
          </details>
        </div>
        <dl className="flex items-baseline justify-between gap-3 py-2"><dt className="text-sm text-[var(--muted)]">{totalLabel}</dt><dd className="text-xl font-semibold tabular-nums">{total ? expenseMoney(Number(total), currency) : "—"}</dd></dl>
        {error && <p className="error-message mt-3" role="alert">{error}</p>}
        <button className="register-button mt-3 w-full" disabled={busy || (!opening && !account)} type="submit">
          {busy ? "Guardando…" : owner ? opening ? "Guardar posición" : "Guardar operación" : "Probar el cálculo"}
        </button>
      </fieldset>
    </form>}
  </section>;
}
