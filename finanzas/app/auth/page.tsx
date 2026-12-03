"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFinance } from "@/lib/finance-provider";
import { financialSetupHref, hasActiveAccount } from "@/lib/financial-setup";
import { emptyOnboardingAnswers, getOnboardingStorageKey, loadOnboarding, saveOnboarding, type OnboardingAnswers } from "@/lib/onboarding";

export default function AuthPage() {
  const router = useRouter();
  const { setMode, configured, user, recoveringPassword, finishPasswordRecovery } = useFinance();
  const [mode, setAuthMode] = useState<"login" | "register" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  useEffect(() => {
    const selectRegister = () => {
      setAuthMode("register");
      sessionStorage.removeItem("mf-auth-mode");
    };
    const selectLogin = () => {
      setAuthMode("login");
      sessionStorage.removeItem("mf-auth-mode");
    };
    window.addEventListener("mf:register", selectRegister);
    window.addEventListener("mf:login", selectLogin);
    const frame = window.requestAnimationFrame(() => {
      const savedMode = sessionStorage.getItem("mf-auth-mode");
      const routeMode = new URLSearchParams(window.location.search).get("register");
      if (savedMode === "register" || routeMode === "1") selectRegister();
      else if (savedMode === "login" || routeMode === "0") selectLogin();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("mf:register", selectRegister);
      window.removeEventListener("mf:login", selectLogin);
    };
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!user || !client || recoveringPassword) return;
    setMode("real");
    let active = true;
    const localAnswers = loadOnboarding(user.id);
    const metadataAnswers = user.user_metadata?.onboarding_answers as Partial<OnboardingAnswers> | undefined;
    async function prepare() {
      if (!client || !user) return;
      const { data, error } = await client.from("profiles").select("onboarding_completed,onboarding_answers").eq("id", user.id).maybeSingle();
      if (!active) return;
      if (error) throw error;
      const profileAnswers = data?.onboarding_answers as Partial<OnboardingAnswers> | undefined;
      const restoredAnswers = localAnswers.completedAt
        ? localAnswers
        : metadataAnswers?.completedAt
          ? { ...emptyOnboardingAnswers, ...metadataAnswers }
          : profileAnswers?.completedAt
            ? { ...emptyOnboardingAnswers, ...profileAnswers }
            : localAnswers;
      const localComplete = Boolean(restoredAnswers.completedAt);
      if (localComplete && !localAnswers.completedAt) saveOnboarding(restoredAnswers, user.id);

      if (!data?.onboarding_completed && restoredAnswers.accountDrafts?.length) {
        const { data: existingAccounts, error } = await client.from("accounts").select("name").eq("user_id", user.id);
        if (error) throw error;
        if (!active) return;
        const existingNames = new Set((existingAccounts ?? []).map((account) => account.name.trim().toLocaleLowerCase()));
        const newAccounts = restoredAnswers.accountDrafts.filter((account) => !existingNames.has(account.name.trim().toLocaleLowerCase()));
        if (newAccounts.length) {
          const { error } = await client.from("accounts").insert(newAccounts.map((account) => ({ ...account, user_id: user.id })));
          if (error) throw error;
        }
      }

      if (!data?.onboarding_completed && restoredAnswers.portfolioDrafts?.length) {
        const { data: existingPortfolios, error } = await client.from("investment_portfolios").select("name").eq("user_id", user.id);
        if (error) throw error;
        if (!active) return;
        const existingNames = new Set((existingPortfolios ?? []).map((portfolio) => portfolio.name.trim().toLocaleLowerCase()));
        const newPortfolios = restoredAnswers.portfolioDrafts.filter((name) => !existingNames.has(name.trim().toLocaleLowerCase()));
        if (newPortfolios.length) {
          const { error } = await client.from("investment_portfolios").insert(newPortfolios.map((name) => ({ user_id: user.id, name })));
          if (error) throw error;
        }
      }

      if (localComplete && !data?.onboarding_completed) {
        const { error } = await client.from("profiles").update({
          onboarding_completed: true,
          onboarding_answers: restoredAnswers,
          situation: restoredAnswers.situation,
          motivations: restoredAnswers.motivations,
          goals: restoredAnswers.goals,
          updated_at: new Date().toISOString(),
        }).eq("id", user.id);
        if (error) throw error;
      }
      if (!active) return;
      const hasAccount = await hasActiveAccount(client, user.id);
      const target = !hasAccount ? financialSetupHref : localComplete || data?.onboarding_completed ? "/" : "/onboarding";
      if (active && window.location.pathname === "/auth") router.replace(target);
    }
    prepare().catch(() => {
      if (active) setRestoreError("No pudimos preparar tu espacio. Volvé a intentar.");
    });
    return () => { active = false; };
  }, [user, router, setMode, restoreAttempt, recoveringPassword]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === "register" && password !== confirmPassword) {
      setError("Las contraseñas no coinciden. Revisalas y probá de nuevo.");
      return;
    }
    if (!supabase) {
      setError("Configurá NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    const result = mode === "reset"
      ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth` })
      : mode === "login"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth`,
            data: { onboarding_answers: loadOnboarding() },
          },
        });
    setBusy(false);
    const responseUser = (result.data as unknown as { user?: unknown } | null)?.user;
    const signedUserId = responseUser && typeof responseUser === "object" && "id" in responseUser && typeof responseUser.id === "string"
      ? responseUser.id
      : null;
    if (!result.error && mode === "register" && signedUserId) {
      const guestAnswers = loadOnboarding();
      if (guestAnswers.completedAt) {
        saveOnboarding(guestAnswers, signedUserId);
        localStorage.removeItem(getOnboardingStorageKey());
      }
    }
    if (result.error) setError(result.error.message);
    else if (mode === "reset") {
      setNotice("Revisá tu email. El enlace de recuperación fue enviado.");
      setBusy(false);
      return;
    }
    else if (mode === "register" && !(result.data && "session" in result.data && result.data.session)) {
      setNotice("Revisá tu email y confirmá la cuenta antes de iniciar sesión.");
    }
  };

  if (recoveringPassword && user) return <PasswordRecovery key={user.id} onSaved={finishPasswordRecovery}/>;

  if (user) {
    return <section className="mx-auto max-w-md"><h1 className="page-title">Tu espacio</h1>
      {restoreError ? <div className="mt-4"><p className="error-message" role="alert">{restoreError}</p><button type="button" className="secondary-button mt-3" onClick={() => { setRestoreError(""); setRestoreAttempt((attempt) => attempt + 1); }}>Reintentar</button></div>
        : <p className="mt-3 text-sm text-[var(--muted)]" role="status">Preparando tus cuentas…</p>}
    </section>;
  }

  return <section className="mx-auto max-w-md"><div className="page-heading"><div><p className="eyebrow">Cuenta privada</p><h1 className="page-title">Acceso</h1></div></div>
    {!configured && <p className="error-message mb-3">Supabase todavía no está configurado. Podés continuar en modo demostración.</p>}
    <form className="card" onSubmit={submit}><div className="segmented mb-4"><button type="button" className={mode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>Iniciar sesión</button><button type="button" className={mode === "register" ? "active" : ""} onClick={() => setAuthMode("register")}>Registrarme</button></div>
      {mode === "register" && <p className="mb-3 text-sm text-[var(--muted)]">Creá tu cuenta con email y contraseña. Si te pedimos confirmar el correo, abrí el enlace que te enviamos para entrar.</p>}
      <div className="form-grid">
        <label className="field sm-span"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required/></label>
        {mode !== "reset" && <label className="field sm-span"><span>Contraseña</span><span className="password-input-wrap"><input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} autoComplete={mode === "register" ? "new-password" : "current-password"} required/><button type="button" className="password-visibility" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></span></label>}
        {mode === "register" && <label className="field sm-span"><span>Repetí la contraseña</span><span className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={6} autoComplete="new-password" required/><button type="button" className="password-visibility" onClick={() => setShowConfirmPassword((visible) => !visible)} aria-label={showConfirmPassword ? "Ocultar repetición de contraseña" : "Mostrar repetición de contraseña"}>{showConfirmPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></span></label>}
      </div>
      {mode === "login" && <button type="button" className="text-link mb-3" onClick={() => setAuthMode("reset")}>Olvidé mi contraseña</button>}
      {mode === "reset" && <p className="success-message mb-3">Ingresá tu email y te enviaremos un enlace seguro de recuperación.</p>}
      {notice && <p className="success-message mb-3">{notice}</p>}
      {mode === "reset" && <button type="button" className="text-link mb-3" onClick={() => { setAuthMode("login"); setNotice(""); }}>Volver a iniciar sesión</button>}
      {error && <p className="error-message">{error}</p>}<button className="register-button h-12 w-full justify-center" disabled={busy} type="submit">{busy ? "Procesando..." : mode === "reset" ? "Enviar enlace" : mode === "login" ? <><LogIn size={18}/>Iniciar sesión</> : <><UserPlus size={18}/>Crear cuenta</>}</button>
    </form><button className="secondary-button mt-3 w-full" onClick={() => { setMode("demo"); router.push("/"); }}>Continuar en modo demostración</button>
  </section>;
}

function PasswordRecovery({ onSaved }: { onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    if (password !== confirmation) { setError("Las contraseñas no coinciden."); return; }
    setError("");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setError(error.code === "same_password" ? "Elegí una contraseña distinta de la anterior."
        : error.code === "weak_password" ? "Elegí una contraseña más segura."
          : "No pudimos cambiar la contraseña. Si el enlace venció, salí y pedí uno nuevo.");
      setBusy(false);
      return;
    }
    onSaved();
  }

  return <section className="mx-auto max-w-md">
    <header className="page-heading"><h1 className="page-title">Elegí una contraseña nueva</h1></header>
    <form className="card" onSubmit={save}>
      <fieldset className="form-grid" disabled={busy}>
        <label className="field sm-span"><span>Nueva contraseña</span><input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)}/></label>
        <label className="field sm-span"><span>Repetí la nueva contraseña</span><input type="password" autoComplete="new-password" minLength={6} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)}/></label>
        {error && <p className="error-message sm-span" role="alert">{error}</p>}
        <button className="register-button sm-span" type="submit">{busy ? "Guardando…" : "Guardar nueva contraseña"}</button>
      </fieldset>
    </form>
  </section>;
}
