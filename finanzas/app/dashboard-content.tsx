"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronDown, Plus, ReceiptText } from "lucide-react";
import {
  financialObstacles, financialPriorities, financialRoutines, loadOnboarding,
  readFinancialGoal, readFinancialPreferences, type FinancialPreferences,
} from "@/lib/onboarding";
import { demoAccounts, getDemoMovements } from "@/lib/demo-data";
import { expenseDate, expenseMoney } from "@/lib/expense-entry";
import { financialSetupHref } from "@/lib/financial-setup";
import { loadMovementHistory } from "@/lib/movement-history";
import { weeklySpending } from "@/lib/weekly-spending";
import { movementBalanceEffects } from "@/lib/finance-calculations";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { useModules } from "@/lib/module-provider";
import { investmentPositions, loadInvestmentBasis } from "@/lib/investments";
import type { Currency, Movement } from "@/lib/database";
import "./dashboard.css";

type Period = "month" | "three" | "year";
type Balance = { name: string; currency: Currency; balance: number };
type CategoryTotal = { name: string; value: number };

const demoBalances = demoAccounts.filter((account) => account.currency === "ARS");
const demoTotals = { balance: demoBalances.reduce((sum, account) => sum + account.balance, 0), income: 1900000, expense: 428660, savings: 1471340 };
const demoCategories: CategoryTotal[] = [
  { name: "Vivienda", value: 163000 }, { name: "Alimentación", value: 107000 },
  { name: "Transporte", value: 81600 }, { name: "Otros", value: 77060 },
];
const demoTrend = ["Jun", "Jul", "Ago", "Sep", "Oct", "Nov"].map((month, index) => ({
  month,
  accounts: [2210000, 2320000, 2290000, 2440000, 2620000, demoTotals.balance][index],
  spending: [313000, 390000, 371000, 327000, 397000, demoTotals.expense][index],
  saving: [1120000, 1260000, 1170000, 1350000, 1290000, demoTotals.savings][index],
}));

const trendLabels = {
  accounts: "Flujo acumulado", spending: "Gastos por mes", saving: "Ingresos menos gastos por mes",
};

const periodOptions: { value: Period; label: string }[] = [
  { value: "month", label: "Este mes" }, { value: "three", label: "Últimos 3 meses" }, { value: "year", label: "Este año" },
];

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const monthName = new Intl.DateTimeFormat("es-AR", { month: "short" });
const shortDate = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
const showDate = (date: string) => shortDate.format(new Date(`${date}T00:00:00Z`));
const showSpan = (start: string, end: string) => start === end ? showDate(end) : `${showDate(start)} – ${showDate(end)}`;
const isIncome = (type: string) => type === "income" || type === "yield" || type === "investment_sell";
const isOutgoing = (type: string) => ["expense", "fee", "transfer", "investment_buy", "investment"].includes(type);

function summarize(movements: Movement[], accounts: Balance[], currency: Currency, period: Period) {
  const today = new Date();
  const startMonth = monthKey(new Date(today.getFullYear(), period === "year" ? 0 : today.getMonth() - (period === "three" ? 2 : 0), 1));
  const endDate = expenseDate();
  const categories = new Map<string, number>();
  const incomeSources = new Map<string, number>();
  const transfers = new Map<string, number>();
  const monthly = new Map<string, { flow: number; income: number; expense: number }>();
  let income = 0;
  let expense = 0;

  for (const movement of movements) {
    if (movement.currency !== currency) continue;
    const date = movement.occurred_at.slice(0, 10);
    if (date > endDate) continue;
    const month = date.slice(0, 7);
    const monthTotals = monthly.get(month) ?? { flow: 0, income: 0, expense: 0 };
    const operatingIncome = movement.type === "income" || movement.type === "yield";
    const operatingExpense = movement.type === "expense" || movement.type === "fee";
    if (movement.type !== "transfer") {
      monthTotals.flow += movementBalanceEffects({ ...movement, account_id: movement.account_id ?? "" }, movement.account_id ?? "");
    }
    if (operatingIncome) monthTotals.income += movement.amount;
    if (operatingExpense) monthTotals.expense += movement.amount;
    monthly.set(month, monthTotals);
    if (month < startMonth) continue;

    if (operatingIncome) {
      income += movement.amount;
      const name = movement.description?.trim() || "Sin detalle";
      incomeSources.set(name, (incomeSources.get(name) ?? 0) + movement.amount);
    } else if (operatingExpense) {
      expense += movement.amount;
      const name = movement.category?.name || (movement.type === "fee" ? "Comisiones" : "Otros");
      categories.set(name, (categories.get(name) ?? 0) + movement.amount);
    } else if (movement.type === "transfer") {
      const name = movement.destination?.name || "Cuenta de destino";
      transfers.set(name, (transfers.get(name) ?? 0) + movement.amount);
    }
  }

  const firstMonth = monthKey(new Date(today.getFullYear(), today.getMonth() - 5, 1));
  let running = Array.from(monthly).reduce((sum, [month, totals]) => month < firstMonth ? sum + totals.flow : sum, 0);
  const trend = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - 5 + index, 1);
    const totals = monthly.get(monthKey(date));
    const spending = totals?.expense ?? 0;
    running += totals?.flow ?? 0;
    return { month: monthName.format(date).replace(/\.$/, ""), accounts: running, spending, saving: (totals?.income ?? 0) - spending };
  });
  const sorted = (totals: Map<string, number>) => Array.from(totals, ([name, value]) => ({ name, value })).sort((first, second) => second.value - first.value);
  return {
    balance: accounts.filter((account) => account.currency === currency).reduce((sum, account) => sum + account.balance, 0),
    income, expense, savings: income - expense, categories: sorted(categories), trend,
    incomeSources: sorted(incomeSources), transfers: sorted(transfers),
  };
}

function TotalsList({ rows, currency, empty }: { rows: CategoryTotal[]; currency: Currency; empty: string }) {
  if (!rows.length) return <p className="overview-empty">{empty}</p>;
  return <ul className="overview-amount-list">
    {rows.map(({ name, value }, index) => <li key={name} style={{ "--row-delay": `${index * 50}ms` } as React.CSSProperties}>
      <div><span>{name}</span><strong>{expenseMoney(value, currency)}</strong></div>
      <div className="overview-bar" aria-hidden="true"><i style={{ width: `${100 * value / rows[0].value}%` }}/></div>
    </li>)}
  </ul>;
}

export default function DashboardContent() {
  const { mode, user } = useFinance();
  const { modules, ready: modulesReady } = useModules();
  const router = useRouter();
  const owner = user?.id;
  const localAnswers = useMemo(() => loadOnboarding(owner), [owner]);
  const [profile, setProfile] = useState<{ owner: string; goal?: FinancialPreferences["priority"]; preferences?: FinancialPreferences }>();
  const [activity, setActivity] = useState<{ owner: string; movements: Movement[]; error: boolean }>();
  const [accountData, setAccountData] = useState<{ owner: string; accounts: (Balance & { isActive: boolean })[]; error: boolean }>();
  const [investmentCost, setInvestmentCost] = useState<{ owner: string; totals: Record<Currency, number> | null }>();
  const [period, setPeriod] = useState<Period>("month");
  const [selectedCurrency, setSelectedCurrency] = useState<Currency>("ARS");

  useEffect(() => {
    const client = supabase;
    if (mode !== "real" || !client || !owner) {
      if (!localAnswers.completedAt) router.replace("/onboarding");
      return;
    }

    const controller = new AbortController();
    if (!readFinancialGoal(localAnswers.goal) || !readFinancialPreferences(localAnswers.preferences)) {
      client.from("profiles").select("onboarding_answers").eq("id", owner)
        .abortSignal(controller.signal).maybeSingle().then(({ data }) => {
          if (controller.signal.aborted) return;
          setProfile({
            owner,
            goal: readFinancialGoal(data?.onboarding_answers?.goal),
            preferences: readFinancialPreferences(data?.onboarding_answers?.preferences),
          });
        });
    }
    loadMovementHistory(client, owner, controller.signal).then((movements) => {
      if (!controller.signal.aborted) setActivity({ owner, movements: movements ?? [], error: movements === null });
    });
    client.from("account_balances").select("name,currency,balance,is_active").eq("user_id", owner).abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        const accounts = (data ?? []).map((item) => ({ name: String(item.name), currency: item.currency as Currency, balance: Number(item.balance), isActive: item.is_active }));
        setAccountData({ owner, accounts, error: Boolean(error) });
      });
    return () => controller.abort();
  }, [mode, owner, router, localAnswers]);

  useEffect(() => {
    const client = supabase;
    if (!modulesReady || !modules.includeInvestments || mode !== "real" || !client || !owner) return;
    const controller = new AbortController();
    loadInvestmentBasis(client, owner, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const basis = rows && investmentPositions(rows);
      if (!basis || basis.inconsistent) { setInvestmentCost({ owner, totals: null }); return; }
      const totals = basis.positions.reduce((sums, position) => {
        sums[position.currency] += position.invested;
        return sums;
      }, { ARS: 0, USD: 0 });
      setInvestmentCost({ owner, totals });
    });
    return () => controller.abort();
  }, [modulesReady, modules.includeInvestments, mode, owner]);

  const ownProfile = profile?.owner === owner ? profile : undefined;
  const preferences = readFinancialPreferences(localAnswers.preferences) ?? ownProfile?.preferences;
  const goal = readFinancialGoal(localAnswers.goal) ?? ownProfile?.goal;
  const demo = mode === "demo";
  const currency = demo ? "ARS" : selectedCurrency;
  const movements = activity?.owner === owner ? activity?.movements : undefined;
  const allAccounts = accountData?.owner === owner ? accountData?.accounts : undefined;
  const balances = useMemo(() => allAccounts?.filter(account => account.isActive), [allAccounts]);
  const stats = useMemo(() => summarize(movements ?? [], balances ?? [], currency, period), [movements, balances, currency, period]);
  const today = expenseDate();
  const week = useMemo(() => !demo && movements && !activity?.error ? weeklySpending(movements, currency, today) : null,
    [demo, movements, activity?.error, currency, today]);
  const needsAccount = !demo && Boolean(owner) && allAccounts?.length === 0 && !accountData?.error;

  useEffect(() => {
    if (needsAccount) router.replace(financialSetupHref);
  }, [needsAccount, router]);

  if (!demo && !user) return <section className="card mx-auto max-w-md"><h1 className="page-title">Datos reales</h1><p className="mb-4 mt-2 text-sm text-[var(--muted)]">Ingresá para ver tu resumen privado.</p><Link className="register-button w-fit" href="/auth">Ingresar</Link></section>;
  if (!demo && (!balances || needsAccount)) return <p role="status" className="text-sm text-[var(--muted)]">Preparando tu espacio…</p>;

  const totals = demo ? demoTotals : stats;
  const ownInvestmentCost = investmentCost?.owner === owner ? investmentCost?.totals : undefined;
  const totalAccountBalance = allAccounts?.reduce((sum, account) => account.currency === currency ? sum + account.balance : sum, 0) ?? 0;
  const registeredWorth = accountData?.error || (modules.includeInvestments && !ownInvestmentCost)
    ? undefined : totalAccountBalance + (modules.includeInvestments ? ownInvestmentCost?.[currency] ?? 0 : 0);
  const categories = demo ? demoCategories : stats.categories;
  const trend = demo ? demoTrend : stats.trend;
  const priority = goal ?? preferences?.priority ?? "accounts";
  const nextStep = preferences ? financialObstacles[preferences.obstacle] : undefined;
  const amount = priority === "spending" ? totals.expense : priority === "saving" ? totals.savings : totals.balance;
  const readiness = priority === "accounts" ? accountData : activity;
  const hasSummaryError = !demo && (activity?.error || accountData?.error);
  const heroValue = demo || (readiness?.owner === owner && !readiness?.error) ? expenseMoney(amount, currency) : "—";
  const recent = demo
    ? getDemoMovements().map((item) => ({ ...item, amount: Math.abs(item.amount), currency: item.currency ?? "ARS", positive: item.amount > 0 }))
    : (movements ?? []).map((item) => ({
      id: item.id, description: item.description || item.category?.name || "Movimiento",
      account: item.account?.name || "Cuenta", date: item.occurred_at.slice(0, 10),
      type: item.type, amount: item.amount, currency: item.currency, positive: isIncome(item.type),
    }));
  const accounts = (demo ? demoBalances : balances ?? []).filter((account) => account.currency === currency).sort((first, second) => second.balance - first.balance);
  const spendingBreakdown = <details className="overview-disclosure" open={priority === "spending" && categories.length > 0}>
    <summary>Gastos por categoría <ChevronDown size={17} aria-hidden="true"/></summary>
    <div className="overview-disclosure-content">
      <TotalsList key={`${period}:${currency}`} rows={categories} currency={currency} empty={activity?.error ? "No pudimos cargar tus gastos." : "Anotá un gasto para empezar a ver en qué usás tu plata."}/>
    </div>
  </details>;
  const accountBreakdown = <details className="overview-disclosure" open={priority === "accounts" && accounts.length > 0}>
    <summary>Saldo por cuenta <ChevronDown size={17} aria-hidden="true"/></summary>
    <div className="overview-disclosure-content">
      {accounts.length ? <ul className="overview-balances">{accounts.map((account, index) => <li key={`${account.name}:${index}`}><span>{account.name}</span><strong>{expenseMoney(account.balance, currency)}</strong></li>)}</ul>
        : <p className="overview-empty">{accountData?.error ? "No pudimos cargar tus cuentas." : "Cuando agregues una cuenta, su saldo va a aparecer acá."}</p>}
      <Link className="text-link overview-accounts-link" href="/cuentas">Ver cuentas <ArrowRight size={15} aria-hidden="true"/></Link>
    </div>
  </details>;

  return <div className="overview">
    <header className="overview-heading">
      <div>
        <h1 className="page-title">Tu resumen</h1>
        {goal && <p className="overview-goal">Tu objetivo: <strong>{financialPriorities[goal].goal}</strong></p>}
      </div>
      {demo && <p className="overview-demo">Datos de demostración</p>}
      {!demo && <div className="overview-controls">
        <label><span className="sr-only">Período</span><select className="filter-select" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
          {periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>
        <label><span className="sr-only">Moneda</span><select className="filter-select" value={selectedCurrency} onChange={(event) => setSelectedCurrency(event.target.value as Currency)}><option>ARS</option><option>USD</option></select></label>
      </div>}
    </header>

    {hasSummaryError && <p className="error-message" role="alert">Algunos datos quedaron sin cargar. Volvé a abrir el resumen para reintentar.</p>}
    <section className="overview-hero" aria-label={financialPriorities[priority].metric}>
      <div className="overview-hero-content">
        <p>{financialPriorities[priority].metric} <span>{currency}</span></p>
        <strong key={`${priority}:${heroValue}`} className="overview-value">{heroValue}</strong>
        <Link className="overview-hero-action" href="/registrar"><Plus size={18} aria-hidden="true"/> Anotar gasto</Link>
      </div>
      {(demo || movements?.some((movement) => movement.currency === currency)) && <div className="overview-trend" key={`${priority}:${currency}`} role="img" aria-label={`${trendLabels[priority]} de los últimos seis meses`}>
        <span>{trendLabels[priority]} · {demo ? "ejemplo" : "últimos 6 meses"}</span>
        <ResponsiveContainer width="100%" height={128} minWidth={0}>
          <AreaChart data={trend} margin={{ top: 8, right: 4, left: 4, bottom: 1 }}>
            <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "var(--hero-muted)", fontSize: 12 }} height={23}/>
            <Tooltip contentStyle={{ borderRadius: 10, background: "var(--hero)", border: "1px solid var(--hero-muted)", color: "var(--hero-ink)" }} itemStyle={{ color: "var(--hero-ink)" }}
              formatter={(value) => [expenseMoney(Number(value), currency), trendLabels[priority]]}/>
            <Area type="monotone" dataKey={priority} stroke="var(--lime)" fill="var(--lime)" fillOpacity={0.07} strokeWidth={2} isAnimationActive={false}/>
          </AreaChart>
        </ResponsiveContainer>
      </div>}
    </section>

    <dl className="overview-metrics">
      {[
        { name: "Ingresos", value: totals.income },
        { name: "Gastos", value: totals.expense },
        { name: "Diferencia", value: totals.savings },
      ].map(({ name, value }) => <div key={name}><dt>{name}</dt><dd>{demo || (movements && !activity?.error) ? expenseMoney(value, currency) : "—"}</dd></div>)}
    </dl>

    {!demo && modulesReady && <div className="overview-worth">
      <div><h2>Patrimonio registrado · {currency}</h2>
        <p>{modules.includeInvestments ? ownInvestmentCost === null ? "Revisá la base de costo de las inversiones." : "Saldos de cuentas e inversiones al costo." : "Saldos de cuentas, incluidas las archivadas."}</p></div>
      <strong>{registeredWorth === undefined ? "—" : expenseMoney(registeredWorth, currency)}</strong>
    </div>}

    {week && <section className="overview-week" aria-labelledby="overview-week-title">
      <header><h2 id="overview-week-title">Cierre semanal</h2><span>Gastos registrados · {currency}</span></header>
      <dl>
        <div><dt>Esta semana · {showSpan(week.current.start, week.current.end)}</dt><dd>{expenseMoney(week.current.amount, currency)}</dd></div>
        {week.comparable && <div><dt>Semana anterior · {showSpan(week.previous.start, week.previous.end)}</dt><dd>{expenseMoney(week.previous.amount, currency)}</dd></div>}
      </dl>
      {week.comparable ? <>
        <p className="overview-week-difference">{week.difference === 0 ? "Registraste el mismo total que en los mismos días de la semana pasada."
          : `Registraste ${expenseMoney(Math.abs(week.difference), currency)} ${week.difference > 0 ? "más" : "menos"} que en los mismos días de la semana pasada.`}</p>
        {week.driver && <p>El mayor {week.driver.difference > 0 ? "aumento" : "descenso"} fue en <strong>{week.driver.category}</strong> por {expenseMoney(Math.abs(week.driver.difference), currency)}.</p>}
      </> : <p>Vas a ver la comparación cuando tengas movimientos de una semana anterior en {currency}.</p>}
    </section>}

    {nextStep && preferences && <section className="overview-plan" aria-label="Tu plan">
      <div><h2>Tu primer paso</h2><p>{nextStep.description} {financialRoutines[preferences.routine].description}</p></div>
      <Link className="text-link" href={nextStep.href}>{nextStep.action}<ArrowRight size={16} aria-hidden="true"/></Link>
    </section>}

    <div className="overview-sections">
      <section className="overview-section overview-recent">
        <header><h2>Últimos movimientos</h2><Link className="text-link" href="/historial">Ver todos <ArrowRight size={15} aria-hidden="true"/></Link></header>
        {recent.length ? <ul className="overview-activity">
          {recent.slice(0, 5).map((item) => {
            const Icon = item.positive ? ArrowDownLeft : ReceiptText;
            return <li key={item.id} className="movement-row">
              <span className={`movement-icon ${item.type}`}><Icon size={16} aria-hidden="true"/></span>
              <div className="min-w-0 flex-1"><strong>{item.description}</strong><span>{item.account} · {item.date.slice(8, 10)}/{item.date.slice(5, 7)}</span></div>
              <strong className={item.positive ? "positive" : ""}>{item.positive ? "+" : isOutgoing(item.type) ? "−" : ""}{expenseMoney(item.amount, item.currency)}</strong>
            </li>;
          })}
        </ul> : <p className="overview-empty">{activity?.error ? "No pudimos cargar tus movimientos." : movements ? "Todavía no hay movimientos." : "Cargando movimientos…"}</p>}
      </section>

      <div className="overview-secondary">
        {priority === "accounts" ? <>{accountBreakdown}{spendingBreakdown}</> : <>{spendingBreakdown}{accountBreakdown}</>}
        {!demo && (stats.incomeSources.length > 0 || stats.transfers.length > 0) && <details className="overview-disclosure">
          <summary>Ver más del período <ChevronDown size={17} aria-hidden="true"/></summary>
          <div className="overview-disclosure-content overview-breakdown">
            <section><h2>Principales ingresos</h2><TotalsList rows={stats.incomeSources.slice(0, 5)} currency={currency} empty="Todavía no hay ingresos en este período."/></section>
            <section><h2>Destinos de transferencias</h2><TotalsList rows={stats.transfers.slice(0, 5)} currency={currency} empty="Todavía no hay transferencias en este período."/></section>
          </div>
        </details>}
      </div>
    </div>
    <Link className="overview-customize text-link" href="/onboarding?personalizar=1">Personalizar mi resumen <ArrowUpRight size={15} aria-hidden="true"/></Link>
  </div>;
}
