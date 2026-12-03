"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Plus, ReceiptText } from "lucide-react";
import { AccountCreator } from "@/components/account-creator";
import type { Account } from "@/lib/database";
import { expenseMoney } from "@/lib/expense-entry";
import { useFinance } from "@/lib/finance-provider";
import { loadOnboarding, saveOnboarding } from "@/lib/onboarding";
import { supabase } from "@/lib/supabase";
import "./setup.css";

type Portfolio = { id: string; name: string };

export default function SetupPage() {
  const { user } = useFinance();
  if (!user) return <main className="setup-shell"><h1 className="page-title">Configurá tu espacio</h1>
    <p className="setup-intro">Ingresá para guardar tus cuentas en tu perfil.</p>
    <Link href="/auth" className="register-button">Iniciar sesión <ArrowRight size={16}/></Link>
  </main>;

  return <SignedInSetup key={user.id} userId={user.id}/>;
}

function SignedInSetup({ userId }: { userId: string }) {
  const { setMode } = useFinance();
  const router = useRouter();
  const [step, setStep] = useState<"accounts" | "investments">("accounts");
  const [accounts, setAccounts] = useState<Account[]>();
  const [portfolios, setPortfolios] = useState<Portfolio[]>();
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [showPortfolioForm, setShowPortfolioForm] = useState(false);
  const [portfolioName, setPortfolioName] = useState("");
  const [loadError, setLoadError] = useState("");
  const [portfolioError, setPortfolioError] = useState("");
  const [savingPortfolio, setSavingPortfolio] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const portfolioRequest = useRef<{ id: string; name: string } | null>(null);
  const portfolioInFlight = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!supabase) return;
    const controller = new AbortController();
    const client = supabase;
    if (step === "accounts") {
      client.from("accounts").select("id,name,account_type,currency,opening_balance,is_active")
        .eq("user_id", userId).eq("is_active", true).order("name").abortSignal(controller.signal)
        .then(({ data, error }) => {
          if (controller.signal.aborted) return;
          if (error) setLoadError("No pudimos cargar tus cuentas.");
          else {
            setAccounts(data.map((item) => ({ ...item, opening_balance: Number(item.opening_balance) })) as Account[]);
            setLoadError("");
          }
        });
    } else {
      client.from("investment_portfolios").select("id,name").eq("user_id", userId).order("name").abortSignal(controller.signal)
        .then(({ data, error }) => {
          if (controller.signal.aborted) return;
          if (error) setLoadError("No pudimos cargar tus carteras.");
          else {
            setPortfolios(data);
            setLoadError("");
          }
        });
    }
    return () => controller.abort();
  }, [step, userId, attempt]);

  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [step]);

  function changeStep(next: typeof step) {
    setLoadError("");
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  async function createPortfolio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || portfolioInFlight.current) return;
    const name = portfolioName.trim();
    if (!name) {
      setPortfolioError("Poné un nombre para la cartera.");
      return;
    }
    if (portfolios?.some((portfolio) => portfolio.name.trim().toLowerCase() === name.toLowerCase())) {
      setPortfolioError("Ya tenés una cartera con ese nombre.");
      return;
    }
    if (portfolioRequest.current?.name !== name) portfolioRequest.current = { id: crypto.randomUUID(), name };
    const portfolio = portfolioRequest.current;
    portfolioInFlight.current = true;
    setSavingPortfolio(true);
    setPortfolioError("");
    try {
      const { error } = await supabase.from("investment_portfolios").upsert(
        { ...portfolio, user_id: userId }, { onConflict: "id", ignoreDuplicates: true },
      );
      if (error) {
        setPortfolioError(error.code === "23505" ? "Ya tenés una cartera con ese nombre." : "No pudimos guardar la cartera. Volvé a intentar.");
        return;
      }
      setPortfolios((items) => [...(items ?? []), portfolio]);
      setShowPortfolioForm(false);
      setPortfolioName("");
      portfolioRequest.current = null;
    } finally {
      portfolioInFlight.current = false;
      setSavingPortfolio(false);
    }
  }

  async function finish() {
    if (!accounts?.length || !supabase || finishing) return;
    setFinishing(true);
    setFinishError("");
    const { error } = await supabase.from("profiles").update({ onboarding_completed: true }).eq("id", userId).select("id").single();
    if (error) {
      setFinishError("No pudimos terminar la configuración. Tus cuentas ya están guardadas. Volvé a intentar.");
      setFinishing(false);
      return;
    }
    const answers = loadOnboarding(userId);
    saveOnboarding({ ...answers, completedAt: answers.completedAt ?? new Date().toISOString() }, userId);
    setMode("real");
    router.replace("/");
  }

  return <main className="setup-shell">
    <header className="setup-header">
      <div className="brand-wordmark"><span className="brand-mark"><ReceiptText size={17} aria-hidden="true"/></span>Mis Finanzas</div>
      <button className="text-link" type="button" onClick={() => supabase?.auth.signOut().then(() => router.replace("/auth"))}>Salir</button>
    </header>
    <div className="setup-progress" aria-label={step === "accounts" ? "Configuración, paso 1 de 2" : "Configuración, paso 2 de 2"} role="img">
      <span className="complete"/><span className={step === "investments" ? "complete" : ""}/>
    </div>
    {step === "investments" && <button className="text-link setup-back" type="button" disabled={savingPortfolio || finishing} onClick={() => changeStep("accounts")}><ArrowLeft size={16} aria-hidden="true"/> Volver a cuentas</button>}

    <div key={step} className="setup-step">
      {step === "accounts" ? <>
        <div>
          <h1 ref={title} tabIndex={-1} className="page-title">¿Dónde manejás tu plata?</h1>
          <p className="setup-intro">Agregá el banco, la billetera, el efectivo o el broker que ya usás o pensás usar. Con una cuenta alcanza para empezar.</p>
        </div>
        <div className="setup-fields">
          {!accounts && !loadError && <p role="status">Cargando tus cuentas…</p>}
          {!!accounts?.length && <ul className="setup-list" aria-label="Cuentas configuradas">{accounts.map((account) => <li key={account.id}><span>{account.name} · {account.currency}</span><strong>{expenseMoney(account.opening_balance, account.currency)} inicial</strong></li>)}</ul>}
          {accounts && (accounts.length === 0 || showAccountForm) && <AccountCreator userId={userId}
            onCreated={(account) => {
              setAccounts((items) => items?.some((item) => item.id === account.id) ? items : [...(items ?? []), account]);
              setShowAccountForm(false);
            }} onCancel={accounts.length ? () => setShowAccountForm(false) : undefined}/>}
          {!!accounts?.length && !showAccountForm && <div className="setup-actions">
            <button type="button" className="register-button" onClick={() => changeStep("investments")}>Continuar a inversiones <ArrowRight size={17} aria-hidden="true"/></button>
            <button type="button" className="text-link" onClick={() => setShowAccountForm(true)}><Plus size={17} aria-hidden="true"/> Agregar otra cuenta</button>
          </div>}
        </div>
      </> : <>
        <div>
          <h1 ref={title} tabIndex={-1} className="page-title">¿Vas a registrar inversiones?</h1>
          <p className="setup-intro">Una cartera te permite agrupar tus inversiones. Cuando anotes una compra o una venta, también vas a elegir la cuenta de donde salió o llegó el dinero.</p>
        </div>
        <div className="setup-fields">
          {!portfolios && !loadError && <p role="status">Cargando tus carteras…</p>}
          {!!portfolios?.length && <ul className="setup-list" aria-label="Carteras configuradas">{portfolios.map((portfolio) => <li key={portfolio.id}>{portfolio.name}</li>)}</ul>}
          {showPortfolioForm && <form className="form-grid" onSubmit={createPortfolio} aria-label="Nueva cartera">
            <label className="field sm-span"><span>Nombre de la cartera</span><input required maxLength={80} placeholder="Ej. Largo plazo" value={portfolioName} onChange={(event) => setPortfolioName(event.target.value)}/></label>
            {portfolioError && <p className="error-message sm-span" role="alert">{portfolioError}</p>}
            <div className="sm-span flex flex-wrap gap-2"><button className="register-button" type="submit" disabled={savingPortfolio}>{savingPortfolio ? "Guardando…" : "Guardar cartera"}</button>
              <button className="secondary-button" type="button" disabled={savingPortfolio} onClick={() => { setShowPortfolioForm(false); setPortfolioError(""); }}>Cancelar</button></div>
          </form>}
          {!showPortfolioForm && <div className="setup-actions">
            {portfolios && <button className={portfolios.length ? "text-link" : "register-button"} type="button" disabled={finishing} onClick={() => setShowPortfolioForm(true)}><Plus size={17} aria-hidden="true"/> {portfolios.length ? "Agregar otra cartera" : "Crear mi primera cartera"}</button>}
            <button type="button" className={portfolios?.length || loadError ? "register-button" : "text-link"} disabled={finishing} onClick={finish}>{finishing ? "Preparando tu resumen…" : portfolios?.length ? "Ir a mi resumen" : "Configurar inversiones más adelante"} <ArrowRight size={17} aria-hidden="true"/></button>
          </div>}
          {finishError && <p className="error-message mt-3" role="alert">{finishError}</p>}
        </div>
      </>}
    </div>
    {loadError && <div className="setup-actions"><p className="error-message" role="alert">{loadError}</p>
      <button className="text-link" type="button" onClick={() => { setLoadError(""); setAttempt((value) => value + 1); }}>Reintentar</button></div>}
  </main>;
}
