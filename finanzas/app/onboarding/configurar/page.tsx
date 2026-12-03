"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { AccountCreator } from "@/components/account-creator";
import { BrandWordmark } from "@/components/brand-wordmark";
import { useFinance } from "@/lib/finance-provider";
import { hasActiveAccount } from "@/lib/financial-setup";
import { supabase } from "@/lib/supabase";
import "./setup.css";

export default function SetupPage() {
  const { user } = useFinance();
  if (!user) return <main className="setup-shell">
    <header className="setup-header"><BrandWordmark/></header>
    <section className="setup-step">
      <h1 className="page-title">Agregá tu primera cuenta</h1>
      <p className="setup-intro">Iniciá sesión para guardarla.</p>
      <Link href="/auth" className="register-button">Iniciar sesión <ArrowRight size={16} aria-hidden="true"/></Link>
    </section>
  </main>;

  return <SignedInSetup key={user.id} userId={user.id}/>;
}

function SignedInSetup({ userId }: { userId: string }) {
  const { setMode } = useFinance();
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "missing" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    hasActiveAccount(client, userId).then((hasAccount) => {
      if (active) setStatus(hasAccount ? "ready" : "missing");
    }).catch(() => {
      if (active) setStatus("error");
    });
    return () => { active = false; };
  }, [userId, attempt]);

  function goToRegister() {
    setStatus("ready");
    setMode("real");
    router.replace("/registrar");
  }

  return <main className="setup-shell">
    <header className="setup-header">
      <BrandWordmark/>
      <button className="text-link" type="button" onClick={() => supabase?.auth.signOut().then(() => router.replace("/auth"))}>Salir</button>
    </header>
    <section className="setup-step">
      <h1 className="page-title">{status === "ready" ? "Ya podés anotar un gasto" : "Agregá tu primera cuenta"}</h1>
      {status === "loading" && <p className="setup-intro" role="status">Cargando tus cuentas…</p>}
      {status === "missing" && <>
        <p className="setup-intro">Elegí de dónde suelen salir tus gastos. Podés agregar más cuentas después.</p>
        <AccountCreator userId={userId} firstAccount onCreated={goToRegister}/>
      </>}
      {status === "ready" && <button type="button" className="register-button setup-submit" onClick={goToRegister}>Anotar gasto <ArrowRight size={17} aria-hidden="true"/></button>}
      {status === "error" && <>
        <p className="error-message my-3" role="alert">No pudimos cargar tus cuentas.</p>
        <button type="button" className="secondary-button" onClick={() => {
          setStatus("loading");
          setAttempt((value) => value + 1);
        }}>Reintentar</button>
      </>}
    </section>
  </main>;
}
