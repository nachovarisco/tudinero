"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useFinance } from "./finance-provider";
import { hasModulePreferences, readModules, type ModulePreferences } from "./modules";
import { loadOnboarding, saveOnboarding } from "./onboarding";
import { supabase } from "./supabase";

const ModuleContext = createContext<{
  modules: ModulePreferences;
  ready: boolean;
  failed: boolean;
  save: (next: ModulePreferences) => Promise<void>;
  retry: () => void;
} | null>(null);

export function ModuleProvider({ children }: { children: ReactNode }) {
  const { mode, user } = useFinance();
  const owner = mode === "real" ? user?.id : undefined;
  const metadata = owner ? user?.user_metadata?.onboarding_answers?.modules : undefined;
  return <ModuleSession key={owner ?? "demo"} owner={owner} metadata={metadata}>{children}</ModuleSession>;
}

function ModuleSession({ children, owner, metadata }: { children: ReactNode; owner?: string; metadata: unknown }) {
  const [modules, setModules] = useState(() => readModules(loadOnboarding(owner).modules ?? metadata));
  const [ready, setReady] = useState(!owner);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!owner || !supabase) return;
    const controller = new AbortController();
    const client = supabase;
    client.from("profiles").select("onboarding_answers,module_preferences").eq("id", owner).abortSignal(controller.signal)
      .maybeSingle().then(async (result) => {
        const { data, error } = result.error?.code === "42703" || result.error?.code === "PGRST204"
          ? await client.from("profiles").select("onboarding_answers").eq("id", owner).abortSignal(controller.signal).maybeSingle()
          : result;
        if (controller.signal.aborted) return;
        const saved = data && "module_preferences" in data && data.module_preferences != null
          ? data.module_preferences : data?.onboarding_answers?.modules;
        if (hasModulePreferences(saved)) setModules(readModules(saved));
        setFailed(Boolean(error));
        setReady(!error);
      });
    return () => controller.abort();
  }, [owner, attempt]);

  async function save(next: ModulePreferences) {
    if (owner && supabase) {
      const { error } = await supabase.from("profiles").update({ module_preferences: next }).eq("id", owner).select("id").single();
      if (error) throw error;
    }
    try { saveOnboarding({ ...loadOnboarding(owner), modules: next }, owner); } catch (error) {
      if (!owner) throw error;
    }
    setModules(next);
  }

  function retry() {
    setFailed(false);
    setReady(false);
    setAttempt(value => value + 1);
  }

  return <ModuleContext.Provider value={{ modules, ready, failed, save, retry }}>{children}</ModuleContext.Provider>;
}

export function useModules() {
  const context = useContext(ModuleContext);
  if (!context) throw new Error("Las preferencias requieren ModuleProvider");
  return context;
}
