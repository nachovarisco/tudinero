"use client";

import "./registrar.css";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, Bitcoin, Check, Landmark, WalletCards,
  BriefcaseBusiness, Store, CircleDollarSign, TrendingUp,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { AccountCreator } from "@/components/account-creator";
import { expenseCategories, expenseDate, expenseMoney, parseExpenseAmount, type ExpenseAccount, type ExpenseCategory } from "@/lib/expense-entry";
import { QuickExpense } from "./quick-expense";
import { resolveTransferAmounts } from "@/lib/transfer-amounts";

type Kind = "income" | "investment" | "transfer";
type Currency = "ARS" | "USD";
type Account = ExpenseAccount;
type RepeatItem = { kind: Kind | "expense"; category: string; customCategory?: string; amount: string; currency: Currency; accountId: string; description: string };
type Portfolio = { id: string; name: string };
type CryptoOption = { id: string; symbol: string; name: string; rank: number | null };

const incomeSources = [
  { name: "Sueldo", icon: BriefcaseBusiness }, { name: "Trabajo extra", icon: BriefcaseBusiness },
  { name: "Venta", icon: Store }, { name: "Otros", icon: CircleDollarSign },
];
const investments = ["Compra", "Venta"];
const assets = ["Cripto", "CEDEAR", "Acción", "Bono", "Fondo", "Otro"];
const demoAccounts: Account[] = [
  { id: "demo-uala", name: "Ualá", currency: "ARS" },
  { id: "demo-mp", name: "Mercado Pago", currency: "ARS" },
  { id: "demo-cash", name: "Efectivo", currency: "ARS" },
];

export default function RegistrarPage() {
  const router = useRouter();
  const { mode, user, loading } = useFinance();
  const [kind, setKind] = useState<Kind | null>(null);
  const [step, setStep] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountStatus, setAccountStatus] = useState<{ userId: string; failed: boolean }>();
  const [accountLoadAttempt, setAccountLoadAttempt] = useState(0);
  const [createAccountFor, setCreateAccountFor] = useState<"source" | "destination">();
  const [quickSeed, setQuickSeed] = useState<{ version: number; amount: string; category: ExpenseCategory; description: string; customCategory?: string; accountId: string }>();
  const [incomeSource, setIncomeSource] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [amount, setAmount] = useState("");
  const [destinationAmount, setDestinationAmount] = useState("");
  const [exchangeRate, setExchangeRate] = useState("");
  const [conversionMode, setConversionMode] = useState<"received" | "rate">("received");
  const [currency, setCurrency] = useState<Currency>("ARS");
  const [description, setDescription] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [operation, setOperation] = useState("Compra");
  const [asset, setAsset] = useState("Cripto");
  const [assetName, setAssetName] = useState("");
  const [cryptoName, setCryptoName] = useState("Bitcoin");
  const [cryptoSymbol, setCryptoSymbol] = useState("BTC");
  const [cryptoId, setCryptoId] = useState("bitcoin");
  const [cryptoQuery, setCryptoQuery] = useState("");
  const [cryptoOptions, setCryptoOptions] = useState<CryptoOption[]>([]);
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [cryptoQuote, setCryptoQuote] = useState<number | null>(null);
  const [platform, setPlatform] = useState("");
  const [quantity, setQuantity] = useState("");
  const [executionPrice, setExecutionPrice] = useState("");
  const [commission, setCommission] = useState("");
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [portfolioId, setPortfolioId] = useState("");
  const [repeatItems, setRepeatItems] = useState<RepeatItem[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const userId = user?.id;
  const recentKey = `mis-finanzas:recent-operations:${mode === "demo" ? "demo" : userId}`;

  useEffect(() => {
    let recentFrame: number | null = null;
    const dateFrame = window.requestAnimationFrame(() => {
      setOccurredAt((current) => current || expenseDate());
    });
    try {
      const recent = JSON.parse(localStorage.getItem(recentKey) ?? localStorage.getItem("mis-finanzas:recent-operations") ?? "[]") as RepeatItem[];
      recentFrame = window.requestAnimationFrame(() => setRepeatItems(recent.slice(0, 3)));
    } catch {
      localStorage.removeItem(recentKey);
    }

    const controller = new AbortController();
    if (mode === "real" && supabase && userId) {
      supabase.from("investment_portfolios").select("id,name").eq("user_id", userId).order("name").abortSignal(controller.signal).then(({ data }) => {
        if (!controller.signal.aborted) setPortfolios((data ?? []) as Portfolio[]);
      });
      supabase.from("accounts").select("id,name,currency").eq("user_id", userId).eq("is_active", true).order("name").abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setAccounts((data ?? []) as Account[]);
        setAccountId((data?.[0]?.id as string) ?? "");
        if (data?.[0]) setCurrency(data[0].currency as Currency);
        setAccountStatus({ userId, failed: Boolean(error) });
      });
    }

    return () => {
      if (recentFrame) window.cancelAnimationFrame(recentFrame);
      window.cancelAnimationFrame(dateFrame);
      controller.abort();
    };
  }, [mode, recentKey, userId, accountLoadAttempt]);

  useEffect(() => {
    if (kind !== "investment" || step !== 1 || asset !== "Cripto") return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCryptoLoading(true);
      try {
        const response = await fetch(`/api/crypto-assets?q=${encodeURIComponent(cryptoQuery)}`, { signal: controller.signal });
        if (!response.ok) throw new Error("No pudimos buscar activos");
        const data = await response.json() as { assets?: CryptoOption[] };
        if (!controller.signal.aborted) setCryptoOptions(data.assets ?? []);
      } catch {
        if (!controller.signal.aborted) setCryptoOptions([]);
      } finally {
        if (!controller.signal.aborted) setCryptoLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [kind, step, asset, cryptoQuery]);

  useEffect(() => {
    if (kind !== "investment" || step !== 5 || asset !== "Cripto" || !cryptoId) return;
    const controller = new AbortController();
    fetch(`/api/quotes?symbol=${encodeURIComponent(cryptoSymbol)}&id=${encodeURIComponent(cryptoId)}&currency=${encodeURIComponent(currency)}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<{ price?: number | null }>)
      .then((data) => {
        if (!controller.signal.aborted) setCryptoQuote(typeof data.price === "number" ? data.price : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCryptoQuote(null);
      });
    return () => controller.abort();
  }, [kind, step, asset, cryptoId, cryptoSymbol, currency]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (new URLSearchParams(window.location.search).get("tipo") === "inversion") setKind("investment");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const visibleAccounts = mode === "demo" ? demoAccounts : accountStatus?.userId === userId ? accounts : [];
  const accountsInCurrency = visibleAccounts.filter((account) => account.currency === currency);
  const chosenAccount = visibleAccounts.find((item) => item.id === accountId);
  const chosenDestination = visibleAccounts.find((item) => item.id === destinationId);
  const crossCurrency = kind === "transfer" && chosenAccount && chosenDestination && chosenAccount.currency !== chosenDestination.currency;
  const numericAmount = parseExpenseAmount(amount);
  const transferAmounts = kind === "transfer" && chosenAccount && chosenDestination && accountId !== destinationId && numericAmount !== null
    ? resolveTransferAmounts(numericAmount, chosenAccount.currency, chosenDestination.currency,
      conversionMode === "received" ? { received: destinationAmount } : { rate: exchangeRate }) : null;

  const maxSteps = kind === "investment" ? 8 : 4;
  const progress = kind ? ((step + 1) / maxSteps) * 100 : 0;

  const remember = (item: RepeatItem) => {
    const items = [item, ...repeatItems.filter((entry) =>
      visibleAccounts.some((account) => account.id === entry.accountId)
      && !(entry.kind === item.kind && entry.category === item.category && entry.customCategory === item.customCategory && entry.amount === item.amount && entry.accountId === item.accountId)
    )].slice(0, 5);
    try { localStorage.setItem(recentKey, JSON.stringify(items)); } catch { /* The movement is already saved. */ }
    setRepeatItems(items);
  };
  const rememberIncome = () => {
    if (kind === "income") remember({ kind, category: incomeSource, amount: String(parseExpenseAmount(amount) ?? 0), currency, accountId, description });
  };

  function clearConversion() {
    setDestinationAmount("");
    setExchangeRate("");
    setConversionMode("received");
  }

  const reset = () => {
    setKind(null); setStep(0); setSaved(false); setError(""); setAmount(""); setDescription("");
    setDestinationId(""); clearConversion(); submission.current = null;
  };

  function selectCurrency(next: Currency) {
    setCurrency(next);
    if (chosenAccount?.currency !== next) setAccountId("");
    setError("");
  }

  function accountCreated(account: Account) {
    setAccounts((items) => items.some((item) => item.id === account.id) ? items : [...items, account]);
    if (createAccountFor === "destination") {
      setDestinationId(account.id);
      clearConversion();
      setStep(2);
    } else {
      setAccountId(account.id);
      setCurrency(account.currency);
    }
    setCreateAccountFor(undefined);
  }

  const submit = async () => {
    if (submitting.current) return;
    setError("");
    if (numericAmount === null || numericAmount <= 0) { setError("Ingresá un importe válido mayor que cero."); return; }
    if (!chosenAccount || chosenAccount.currency !== currency) { setError("Seleccioná una cuenta en la moneda del movimiento."); return; }
    if (!occurredAt) { setError("Elegí la fecha del movimiento."); return; }
    if (kind === "transfer" && !transferAmounts) { setError("Revisá las cuentas y el importe recibido."); return; }

    if (mode === "demo") {
      rememberIncome(); setSaved(true); return;
    }
    if (!supabase || !user) { setError("Iniciá sesión para guardar el movimiento."); return; }

    const movementType = kind === "income" ? "income" : kind === "transfer" ? "transfer" : operation === "Venta" ? "investment_sell" : "investment_buy";
    const metadata: Record<string, unknown> = kind === "investment" ? {
      operation,
      asset,
      platform: platform || "No indicada",
      quantity: quantity || null,
      execution_price: executionPrice || null,
      commission: commission || null,
      source_account_id: accountId,
    } : {};

    const rpcName = kind === "investment" ? "register_investment_operation" : "register_guided_movement";
    const rpcParams = kind === "investment" ? {
      p_movement_type: movementType,
      p_account_id: accountId,
      p_asset_type: asset === "Cripto" ? "crypto" : asset === "CEDEAR" ? "cedear" : asset === "Acción" ? "stock" : asset === "Bono" ? "bond" : asset === "Fondo" ? "fund" : "other",
      p_asset_symbol: asset === "Cripto" ? cryptoSymbol : assetName.trim().toUpperCase() || asset,
      p_asset_name: asset === "Cripto" ? cryptoName.trim() : assetName.trim() || asset,
      p_asset_currency: currency,
      p_quantity: Number(quantity),
      p_unit_price: Number(executionPrice),
      p_costs: Number(commission || 0),
      p_amount: Number(numericAmount.toFixed(2)),
      p_currency: currency,
      p_description: description.trim() || `${operation} ${asset}`,
      p_occurred_at: `${occurredAt}T12:00:00.000Z`,
      p_portfolio_id: portfolioId || null,
    } : {
      p_type: movementType,
      p_account_id: accountId,
      p_destination_account_id: kind === "transfer" ? destinationId : null,
      p_category_id: null,
      p_amount: Number(numericAmount.toFixed(2)),
      p_currency: currency,
      p_description: description.trim() || (kind === "income" ? incomeSource : kind === "transfer" ? "Transferencia entre cuentas" : `${operation} ${asset}`),
      p_occurred_at: `${occurredAt}T12:00:00.000Z`,
      p_destination_amount: transferAmounts?.destinationAmount ?? null,
      p_exchange_rate: transferAmounts?.exchangeRate ?? null,
      p_exchange_source: transferAmounts?.exchangeSource ?? null,
      p_metadata: metadata,
    };

    const payload = JSON.stringify({ rpcName, rpcParams, userId });
    if (submission.current?.payload !== payload) submission.current = { payload, key: crypto.randomUUID() };
    submitting.current = true;
    setBusy(true);
    try {
      const { error: saveError } = await supabase.rpc(rpcName, { ...rpcParams, p_idempotency_key: submission.current.key });
      if (saveError) { setError(saveError.message); return; }
      submission.current = null;
      rememberIncome();
      setSaved(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const repeat = (item: RepeatItem) => {
    if (item.kind === "expense") {
      const category = expenseCategories.find((name) => name === item.category) ?? "Otros";
      setQuickSeed((previous) => ({ version: (previous?.version ?? 0) + 1, amount: item.amount, category, description: item.description, customCategory: item.customCategory, accountId: item.accountId }));
      window.scrollTo(0, 0);
    } else if (item.kind === "income") {
      setKind("income"); setIncomeSource(item.category); setAmount(item.amount); setCurrency(item.currency); setAccountId(item.accountId); setDescription(item.description); setStep(3); setSaved(false); setError("");
    }
  };

  if (!loading && mode === "real" && !user) {
    return <section className="guided-shell"><div className="guided-card"><h1>Iniciar sesión</h1><p>Necesitás una cuenta para registrar movimientos reales.</p><button className="guided-primary" onClick={() => router.push("/auth")}>Ir al acceso</button></div></section>;
  }

  if (mode === "real" && user && (accountStatus?.userId !== user.id || accountStatus.failed)) {
    return <section className="guided-shell"><div className="guided-card"><h1>Tus cuentas</h1>
      {accountStatus?.userId === user.id && accountStatus.failed ? <>
        <p className="error-message" role="alert">No pudimos cargar tus cuentas.</p>
        <button className="secondary-button mt-3" type="button" onClick={() => { setAccountStatus(undefined); setAccountLoadAttempt((value) => value + 1); }}>Reintentar</button>
      </> : <p className="guided-helper" role="status">Cargando tus cuentas…</p>}
    </div></section>;
  }

  if (mode === "real" && user && (visibleAccounts.length === 0 || createAccountFor)) {
    const firstAccount = visibleAccounts.length === 0;
    return <section className="guided-shell"><div className="guided-card guided-scene">
      <h1>{firstAccount ? "Primero agregá una cuenta" : createAccountFor === "destination" ? "Agregá la cuenta de destino" : "Agregá una cuenta"}</h1>
      <p className="guided-helper">{kind === "investment"
        ? "Elegí la cuenta que vas a usar para pagar o recibir dinero de tus inversiones. Puede ser un broker, un banco o una billetera."
        : firstAccount ? "Decinos dónde manejás o vas a guardar tu plata para poder registrar tus movimientos."
          : "Guardá la cuenta y seguí con el movimiento que estabas cargando."}</p>
      <AccountCreator userId={user.id} initialType={kind === "investment" ? "broker" : "cash"} initialCurrency={currency}
        fixedCurrency={!firstAccount && (kind === "investment" || kind === "income")}
        onCreated={accountCreated} onCancel={firstAccount ? undefined : () => setCreateAccountFor(undefined)}/>
    </div></section>;
  }

  if (kind === null) {
    const repeatable = repeatItems.filter((item) => (item.kind === "expense" || item.kind === "income")
      && visibleAccounts.some((account) => account.id === item.accountId)).slice(0, 3);
    return <section className="quick-register">
      <header className="quick-register-heading"><h1>Registrar gasto</h1>{mode === "demo" && <span>Demostración</span>}</header>
      <div className="quick-register-layout"><QuickExpense key={`${mode}:${userId}:${quickSeed?.version ?? 0}`} userId={userId} demo={mode === "demo"}
        accounts={visibleAccounts} initial={quickSeed}
        onExpenseSaved={(draft, account) => remember({ kind: "expense", category: draft.category, customCategory: draft.customCategory || undefined, amount: String(draft.amount), currency: account.currency, accountId: account.id, description: draft.description })}/>
      <aside className="quick-register-sidebar">{repeatable.length > 0 && <section className="quick-register-repeat" aria-labelledby="repeat-recent"><h2 id="repeat-recent">Repetir reciente</h2>
        {repeatable.map((item, index) => <button key={`${item.kind}-${index}`} type="button" onClick={() => repeat(item)}><span>{item.description || item.customCategory || item.category || "Ingreso"}</span><strong>{expenseMoney(Number(item.amount), item.currency)}</strong><ArrowRight size={16} aria-hidden="true"/></button>)}
      </section>}
      <section className="quick-register-other" aria-labelledby="other-movements"><h2 id="other-movements">Otros movimientos</h2>
        <div>
          <button type="button" onClick={() => { setKind("income"); setStep(0); }}><CircleDollarSign size={19} aria-hidden="true"/> Ingreso</button>
          <button type="button" onClick={() => { setKind("transfer"); setStep(0); }}><ArrowLeftRight size={19} aria-hidden="true"/> Transferencia</button>
          <button type="button" onClick={() => { setKind("investment"); setStep(0); }}><Bitcoin size={19} aria-hidden="true"/> Inversión</button>
        </div>
      </section></aside></div>
    </section>;
  }

  if (saved) return <section className="guided-shell"><div className="guided-success"><div><Check size={32}/></div><p className="guided-eyebrow">{mode === "demo" ? "Demostración" : "Guardado"}</p><h1>Movimiento registrado</h1><p>{mode === "demo" ? "Este dato no se guardó en Supabase." : "Ya quedó reflejado en tu historial y tus saldos."}</p><button className="guided-primary" onClick={reset}>Registrar otro</button><button className="guided-secondary" onClick={() => router.push("/")}>Volver al inicio</button></div></section>;

  const next = () => { setError(""); setStep((value) => value + 1); };
  const validAmount = (numericAmount ?? 0) > 0;
  const amountEntry = (label: string) => <div className="money-entry">
    <div className="currency-switch" aria-label="Moneda del movimiento">
      {(["ARS", "USD"] as const).map((code) => <button key={code} type="button" aria-pressed={currency === code}
        className={currency === code ? "selected" : ""} onClick={() => selectCurrency(code)}>{code}</button>)}
    </div>
    <label><span>{currency === "ARS" ? "$" : "US$"}</span><input aria-label={label} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0" maxLength={24}/></label>
  </div>;
  const accountChoices = (choices: Account[], selected: string, choose: (id: string) => void) => choices.length > 0 && <div className="account-options">
    {choices.map((account) => <button type="button" key={account.id} aria-pressed={account.id === selected}
      className={account.id === selected ? "selected" : ""} onClick={() => choose(account.id)}><WalletCards size={18} aria-hidden="true"/>
      <span><strong>{account.name}</strong><small>{account.currency}</small></span>
      {account.id === selected && <Check size={16} aria-hidden="true"/>}
    </button>)}
  </div>;

  return <section className="guided-shell"><div className="guided-main"><div className="guided-progress" role="progressbar" aria-label="Progreso del registro" aria-valuenow={progress}><span style={{ width: `${progress}%` }}/></div><button className="guided-back" onClick={() => step === 0 ? reset() : setStep((value) => value - 1)} aria-label="Volver"><ArrowLeft size={20}/></button><div className="guided-scene" key={`${kind}:${step}`}>

    {kind === "income" && step === 0 && <><p className="guided-eyebrow">Ingreso · Paso 1 de 4</p><h1>¿De dónde vino la plata?</h1><div className="guided-options category-options">{incomeSources.map(({ name, icon: Icon }) => <button className={incomeSource === name ? "selected" : ""} key={name} onClick={() => { setIncomeSource(name); setStep(1); }}><span><Icon size={20}/></span>{name}</button>)}</div></>}
    {kind === "income" && step === 1 && <>
      <p className="guided-eyebrow">Ingreso · Paso 2 de 4</p><h1>¿Cuánto ingresó?</h1>
      {amountEntry("Importe del ingreso")}
      <button className="guided-primary" disabled={!validAmount} onClick={next}>Continuar</button>
    </>}
    {kind === "income" && step === 2 && <>
      <p className="guided-eyebrow">Ingreso · Paso 3 de 4</p><h1>¿En qué cuenta lo recibiste?</h1>
      {accountChoices(accountsInCurrency, accountId, setAccountId)}
      {!accountsInCurrency.length && <p className="guided-helper">Todavía no hay una cuenta en {currency}. Agregá la cuenta donde recibiste el ingreso o volvé a cambiar la moneda.</p>}
      {mode === "real" && <button type="button" className="guided-add" onClick={() => setCreateAccountFor("source")}>+ Agregar cuenta en {currency}</button>}
      <button className="guided-primary" disabled={chosenAccount?.currency !== currency} onClick={next}>Continuar</button>
    </>}

    {kind === "transfer" && step === 0 && <>
      <p className="guided-eyebrow">Transferencia · Paso 1 de 4</p><h1>¿Desde qué cuenta?</h1>
      {accountChoices(visibleAccounts, accountId, (id) => {
        const selected = visibleAccounts.find((account) => account.id === id);
        if (!selected) return;
        if (id !== accountId) clearConversion();
        setAccountId(id);
        setCurrency(selected.currency);
        if (destinationId === id) setDestinationId("");
        setStep(1);
      })}
      {mode === "real" && <button type="button" className="guided-add" onClick={() => setCreateAccountFor("source")}>+ Agregar cuenta de origen</button>}
    </>}
    {kind === "transfer" && step === 1 && <>
      <p className="guided-eyebrow">Transferencia · Paso 2 de 4</p><h1>¿A qué cuenta?</h1>
      {accountChoices(visibleAccounts.filter((account) => account.id !== accountId), destinationId, (id) => {
        if (id !== destinationId) clearConversion();
        setDestinationId(id);
        setStep(2);
      })}
      {visibleAccounts.length < 2 && <p className="guided-helper">Para registrar una transferencia necesitás otra cuenta donde llegó la plata.</p>}
      {mode === "real" && <button type="button" className="guided-add" onClick={() => setCreateAccountFor("destination")}>+ Agregar cuenta de destino</button>}
    </>}
    {kind === "transfer" && step === 2 && <>
      <p className="guided-eyebrow">Transferencia · Paso 3 de 4</p><h1>¿Cuánto transferiste?</h1>
      <div className="money-entry"><label><span>{currency === "USD" ? "US$" : "$"}</span>
        <input inputMode="decimal" aria-label="Importe transferido" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0"/>
      </label></div>
      {crossCurrency && chosenAccount && chosenDestination && <>
        <div className="currency-switch" role="group" aria-label="Cómo convertir la transferencia">
          <button type="button" className={conversionMode === "received" ? "selected" : ""} aria-pressed={conversionMode === "received"} onClick={() => setConversionMode("received")}>Importe recibido</button>
          <button type="button" className={conversionMode === "rate" ? "selected" : ""} aria-pressed={conversionMode === "rate"} onClick={() => setConversionMode("rate")}>Tipo de cambio</button>
        </div>
        {conversionMode === "received"
          ? <label className="guided-field"><span>Importe recibido ({chosenDestination.currency})</span><input inputMode="decimal" value={destinationAmount} onChange={(event) => setDestinationAmount(event.target.value)} placeholder="0"/></label>
          : <label className="guided-field"><span>{chosenDestination.currency} recibidos por 1 {chosenAccount.currency}</span><input inputMode="decimal" value={exchangeRate} onChange={(event) => setExchangeRate(event.target.value)} placeholder="0"/></label>}
        {transferAmounts && <p className="guided-helper">Llegan {expenseMoney(transferAmounts.destinationAmount, chosenDestination.currency)} a {chosenDestination.name}.</p>}
      </>}
      <button className="guided-primary" disabled={!transferAmounts} onClick={next}>Continuar</button>
    </>}

    {kind === "investment" && step === 0 && <><p className="guided-eyebrow">Inversión · Operación</p><h1>¿Qué realizaste?</h1><div className="guided-options category-options">{investments.map((name) => <button className={operation === name ? "selected" : ""} key={name} onClick={() => { setOperation(name); setStep(1); }}><span><TrendingUp size={20}/></span>{name}</button>)}</div></>}
    {kind === "investment" && step === 1 && <><p className="guided-eyebrow">Inversión · Activo</p><h1>¿Qué activo querés registrar?</h1><div className="guided-options category-options">{assets.map((name) => <button className={asset === name ? "selected" : ""} key={name} onClick={() => { setAsset(name); if (name === "Cripto") setStep(1); else { setAssetName(""); setStep(2); } }}><span>{name === "Cripto" ? <Bitcoin size={20}/> : <Landmark size={20}/>}</span>{name}</button>)}</div>{asset === "Cripto" && <><label className="guided-field"><span>Buscá por nombre o símbolo</span><input value={cryptoQuery} onChange={(event) => setCryptoQuery(event.target.value)} placeholder="Ej. Bitcoin, BTC, Solana" autoComplete="off"/></label><div className="crypto-search-results" aria-live="polite">{cryptoLoading && <p className="text-sm text-[var(--muted)]">Buscando activos...</p>}{!cryptoLoading && cryptoOptions.map((option) => <button key={option.id} className="crypto-result" onClick={() => { setCryptoName(option.name); setCryptoSymbol(option.symbol.toUpperCase()); setCryptoId(option.id); setStep(2); }}><span><strong>{option.name}</strong><small>{option.symbol.toUpperCase()}{option.rank ? ` · Puesto ${option.rank}` : ""}</small></span><ArrowRight size={17}/></button>)}{!cryptoLoading && cryptoOptions.length === 0 && <p className="text-sm text-[var(--muted)]">No encontramos coincidencias. Probá con el nombre completo o el símbolo.</p>}</div></>}</>}
    {kind === "investment" && step === 2 && <><p className="guided-eyebrow">Inversión · Organización</p><h1>¿Dónde y en qué cartera va?</h1>{asset !== "Cripto" && <label className="guided-field"><span>Nombre o ticker del activo</span><input value={assetName} onChange={(event) => setAssetName(event.target.value)} placeholder={asset === "CEDEAR" ? "Ej. Apple o AAPL" : asset === "Acción" ? "Ej. Galicia o GGAL" : "Ej. nombre o símbolo"}/></label>}<p className="guided-helper">La plataforma es opcional: anotá dónde la compraste si te sirve. Si no, dejala vacía.</p><label className="guided-field"><span>Plataforma (opcional)</span><input value={platform} onChange={(event) => setPlatform(event.target.value)} placeholder="Ej. Binance, IOL, Buenbit"/></label><label className="guided-field"><span>Cartera (opcional)</span><select value={portfolioId} onChange={(event) => setPortfolioId(event.target.value)}><option value="">Sin cartera específica</option>{portfolios.map((portfolio) => <option key={portfolio.id} value={portfolio.id}>{portfolio.name}</option>)}</select></label><button className="guided-primary" disabled={asset !== "Cripto" && !assetName.trim()} onClick={() => setStep(3)}>Continuar</button></>}
    {kind === "investment" && step === 3 && <>
      <p className="guided-eyebrow">Inversión · Dinero</p>
      <h1>{operation === "Venta" ? "¿Cuánto recibiste de la venta?" : "¿Cuánto usaste para la compra?"}</h1>
      {amountEntry("Importe de la operación")}
      <h2 className="compact-question">{operation === "Venta" ? "Cuenta donde llegó el dinero" : "Cuenta de la que salió el dinero"}</h2>
      {accountChoices(accountsInCurrency, accountId, setAccountId)}
      {!accountsInCurrency.length && <p className="guided-helper">Necesitás una cuenta en {currency} para esta operación.</p>}
      {mode === "real" && <button type="button" className="guided-add" onClick={() => setCreateAccountFor("source")}>+ Agregar cuenta en {currency}</button>}
      <button className="guided-primary" disabled={!validAmount || chosenAccount?.currency !== currency} onClick={next}>Continuar</button>
    </>}
    {kind === "investment" && step === 4 && <><p className="guided-eyebrow">Inversión · Cantidad</p><h1>{asset === "Cripto" ? "¿Cuántas unidades compraste?" : "¿Qué cantidad compraste o vendiste?"}</h1><p className="guided-helper">Podés cargar 0.001 BTC, 1 ETH o la cantidad exacta que aparece en tu operación.</p><label className="guided-field"><span>Cantidad del activo</span><input inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} placeholder={asset === "Cripto" ? "Ej. 0.001" : "Ej. 3"}/></label><button className="guided-primary" disabled={!quantity} onClick={next}>Continuar</button></>}
    {kind === "investment" && step === 5 && <><p className="guided-eyebrow">Inversión · Ejecución</p><h1>{asset === "Cripto" ? `¿A qué precio compraste ${cryptoSymbol}?` : "¿A qué precio ejecutaste?"}</h1><p className="guided-helper">Cargá el precio unitario que figura en tu operación. La cotización de hoy sirve solo como referencia.</p>{asset === "Cripto" && cryptoQuote && <div className="crypto-quote-hint"><span>Precio de mercado ahora</span><strong>{new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(cryptoQuote)}</strong><button className="text-link" onClick={() => setExecutionPrice(String(cryptoQuote))}>Usar como referencia</button></div>}<label className="guided-field"><span>Precio real por unidad</span><input inputMode="decimal" value={executionPrice} onChange={(event) => setExecutionPrice(event.target.value)} placeholder={asset === "Cripto" ? "Ej. precio de 1 BTC" : "Ej. 100000"}/></label><button className="guided-primary" disabled={!executionPrice} onClick={next}>Continuar</button></>}
    {kind === "investment" && step === 6 && <><p className="guided-eyebrow">Inversión · Comisiones</p><h1>¿Hubo comisiones?</h1><label className="guided-field"><span>Comisiones (opcional)</span><input inputMode="decimal" value={commission} onChange={(event) => setCommission(event.target.value)} placeholder="0"/></label><button className="guided-primary" onClick={next}>Continuar</button></>}

    {(kind === "income" || kind === "transfer") && step === 3 && <><p className="guided-eyebrow">Confirmación</p><h1>Todo listo</h1><div className="confirmation-card"><div><span>Movimiento</span><strong>{kind === "income" ? incomeSource : "Transferencia"}</strong></div><div><span>Importe</span><strong>{currency === "ARS" ? "$" : "US$"} {amount}</strong></div><div><span>{kind === "transfer" ? "De" : "Cuenta"}</span><strong>{chosenAccount?.name || "Cuenta"}</strong></div>{kind === "transfer" && chosenDestination && transferAmounts && <><div><span>Hacia</span><strong>{chosenDestination.name}</strong></div><div><span>Importe recibido</span><strong>{expenseMoney(transferAmounts.destinationAmount, chosenDestination.currency)}</strong></div></>}<label className="guided-field"><span>Fecha</span><input type="date" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)}/></label><label className="guided-field"><span>Descripción opcional</span><input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ej. Almuerzo"/></label></div>{error && <p className="guided-error">{error}</p>}<button className="guided-primary" disabled={busy} onClick={submit}>{busy ? "Guardando..." : "Confirmar y guardar"}<Check size={18}/></button></>}

    {kind === "investment" && step === 7 && <><p className="guided-eyebrow">Confirmación</p><h1>Revisá la operación</h1><div className="confirmation-card"><div><span>Operación</span><strong>{operation}</strong></div><div><span>Activo</span><strong>{asset}</strong></div><div><span>Plataforma</span><strong>{platform || "No indicada"}</strong></div><div><span>Cantidad</span><strong>{quantity}</strong></div><div><span>Importe</span><strong>{currency === "ARS" ? "$" : "US$"} {amount}</strong></div><div><span>Precio real</span><strong>{executionPrice}</strong></div><div><span>Comisiones</span><strong>{commission || "0"}</strong></div><label className="guided-field"><span>Fecha</span><input type="date" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)}/></label><label className="guided-field"><span>Descripción opcional</span><input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ej. Compra mensual"/></label></div>{error && <p className="guided-error">{error}</p>}<button className="guided-primary" disabled={busy} onClick={submit}>{busy ? "Guardando..." : "Confirmar y guardar"}<Check size={18}/></button></>}
  </div></div></section>;
}
