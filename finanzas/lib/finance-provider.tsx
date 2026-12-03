"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type DataMode = "demo" | "real";

type FinanceContextValue = {
  mode: DataMode;
  setMode: (mode: DataMode) => void;
  user: User | null;
  session: Session | null;
  loading: boolean;
  configured: boolean;
  recoveringPassword: boolean;
  finishPasswordRecovery: () => void;
};

const FinanceContext = createContext<FinanceContextValue | null>(null);
const recoveryKey = "mf-password-recovery-user";

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<DataMode>("demo");
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recoveringPassword, setRecoveringPassword] = useState(false);

  useEffect(() => {
    let active = true;
    const savedMode = localStorage.getItem("mf-data-mode");

    if (!supabase) {
      const frame = window.requestAnimationFrame(() => {
        if (!active) return;
        setModeState(savedMode === "real" ? "real" : "demo");
        setLoading(false);
      });
      return () => {
        active = false;
        window.cancelAnimationFrame(frame);
      };
    }

    let initialSessionTimer: number | undefined;
    const applySession = (nextSession: Session | null) => {
      if (!active) return;
      setSession(nextSession);
      setRecoveringPassword(Boolean(nextSession && sessionStorage.getItem(recoveryKey) === nextSession.user.id));
      if (!nextSession) {
        setModeState("demo");
        localStorage.setItem("mf-data-mode", "demo");
      } else {
        setModeState(localStorage.getItem("mf-data-mode") === "demo" ? "demo" : "real");
      }
      setLoading(false);
    };
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      window.clearTimeout(initialSessionTimer);
      if (event === "INITIAL_SESSION") {
        // The SDK can emit PASSWORD_RECOVERY just after restoring the initial session.
        initialSessionTimer = window.setTimeout(() => applySession(nextSession), 0);
        return;
      }
      if (event === "PASSWORD_RECOVERY" && nextSession) sessionStorage.setItem(recoveryKey, nextSession.user.id);
      if (event === "SIGNED_OUT") sessionStorage.removeItem(recoveryKey);
      applySession(nextSession);
    });

    return () => {
      active = false;
      window.clearTimeout(initialSessionTimer);
      data.subscription.unsubscribe();
    };
  }, []);

  const setMode = useCallback((next: DataMode) => {
    setModeState(next);
    localStorage.setItem("mf-data-mode", next);
  }, []);

  const finishPasswordRecovery = useCallback(() => {
    sessionStorage.removeItem(recoveryKey);
    setRecoveringPassword(false);
  }, []);

  return (
    <FinanceContext.Provider value={{ mode, setMode, session, user: session?.user ?? null, loading, configured: Boolean(supabase), recoveringPassword, finishPasswordRecovery }}>
      {loading ? (
        <div className="grid min-h-screen place-items-center bg-[var(--background)] px-6 text-center text-sm text-[var(--muted)]">
          Preparando tu espacio privado...
        </div>
      ) : children}
    </FinanceContext.Provider>
  );
}

export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) throw new Error("useFinance debe usarse dentro de FinanceProvider");
  return context;
}
