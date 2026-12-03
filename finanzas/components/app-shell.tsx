"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChartNoAxesColumnIncreasing, Landmark, LogIn, LogOut, Moon, Plus, ReceiptText, Settings2, Sun, WalletCards } from "lucide-react";
import { BrandWordmark } from "@/components/brand-wordmark";
import { useFinance } from "@/lib/finance-provider";
import { useModules } from "@/lib/module-provider";
import { supabase } from "@/lib/supabase";

const navigation = [
  { href: "/", label: "Inicio", icon: ChartNoAxesColumnIncreasing },
  { href: "/historial", label: "Movimientos", icon: ReceiptText },
  { href: "/registrar", label: "Anotar", icon: Plus },
  { href: "/cuentas", label: "Cuentas", icon: WalletCards },
  { href: "/inversiones", label: "Inversiones", icon: Landmark },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { modules, ready } = useModules();
  const tabs = navigation.filter(({ href }) => href !== "/inversiones" || (ready && modules.investments));
  const activeTab = tabs.findIndex(({ href }) => href === pathname || (href !== "/" && pathname.startsWith(href + "/")));
  const marker = tabs.length === 4 && activeTab === 3 ? 80 : 10 + Math.max(0, activeTab) * 20;
  const { mode, setMode, user } = useFinance();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [dark, setDark] = useState(() => {
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("mf-theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    function updateKeyboard() {
      if (!viewport) return;
      const editing = document.activeElement?.matches("input:not([type=radio], [type=checkbox]), textarea");
      setKeyboardOpen(Boolean(editing && viewport.scale <= 1.05 && window.innerHeight - viewport.height > 140));
    }

    viewport.addEventListener("resize", updateKeyboard);
    document.addEventListener("focusin", updateKeyboard);
    document.addEventListener("focusout", updateKeyboard);
    return () => {
      viewport.removeEventListener("resize", updateKeyboard);
      document.removeEventListener("focusin", updateKeyboard);
      document.removeEventListener("focusout", updateKeyboard);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", dark ? "#111a15" : "#f7f8f2");
    });
  }, [dark]);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    localStorage.setItem("mf-theme", next ? "dark" : "light");
  }

  if (pathname === "/onboarding" || pathname.startsWith("/onboarding/")) return <>{children}</>;

  return (
    <div className="app-shell" data-keyboard-open={keyboardOpen}>
      <a className="skip-link" href="#contenido">Ir al contenido</a>
      <header className="app-header">
        <div className="app-header-inner">
          <Link href="/" className="brand-link" aria-label="Fluo, inicio"><BrandWordmark/></Link>
          <div className="app-header-tools">
            {user ? <>
              <button className="app-mode" type="button" aria-label={mode === "real" ? "Cambiar a demostración" : "Cambiar a datos reales"}
                onClick={() => setMode(mode === "real" ? "demo" : "real")}>{mode === "real" ? "Datos reales" : "Demostración"}</button>
              <button type="button" className="app-tool" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={() => supabase?.auth.signOut()}><LogOut size={18}/></button>
            </> : <Link href="/auth" className="app-access"><LogIn size={16} aria-hidden="true"/> Ingresar</Link>}
            <button type="button" className="app-tool" onClick={toggleTheme} aria-label={dark ? "Activar tema claro" : "Activar tema oscuro"}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>
            <Link href="/configuracion" className="app-tool" aria-label="Configuración" aria-current={pathname === "/configuracion" ? "page" : undefined}><Settings2 size={18} aria-hidden="true"/></Link>
          </div>
        </div>
      </header>

      <nav className="app-nav" aria-label="Navegación principal">
        <div className="app-nav-inner" data-active={activeTab >= 0} data-compact={tabs.length === 4} style={{ "--nav-position": `${marker}%` } as React.CSSProperties}>
          {tabs.map(({ href, label, icon: Icon }, index) => {
            const active = activeTab === index;
            const register = href === "/registrar";
            return <Link key={href} href={href} className={register ? "app-nav-item app-nav-create" : "app-nav-item"}
              aria-current={active ? "page" : undefined} aria-label={register ? "Anotar gasto" : undefined}>
              <span className="app-nav-icon"><Icon size={19} aria-hidden="true"/></span><span>{label}</span>
            </Link>;
          })}
        </div>
      </nav>

      <main id="contenido" className="app-main" tabIndex={-1}>
        <div className="app-scene" key={pathname}>{children}</div>
      </main>
    </div>
  );
}
