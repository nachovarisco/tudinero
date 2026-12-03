"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { BrandWordmark } from "@/components/brand-wordmark";
import { useFinance } from "@/lib/finance-provider";
import { useModules } from "@/lib/module-provider";
import { newUserModules, type ModuleId } from "@/lib/modules";
import {
  financialObstacles, financialPriorities, financialRoutines, loadOnboarding, loadOnboardingDraft,
  readFinancialGoal, readFinancialPreferences, saveOnboarding, saveOnboardingDraft,
  type FinancialPreferences, type OnboardingAnswers,
} from "@/lib/onboarding";
import { supabase } from "@/lib/supabase";
import "./onboarding-responsive.css";

const goalOptions = Object.keys(financialPriorities) as FinancialPreferences["priority"][];
const thingsToOrganize: { key: ModuleId | "essentials" | "financialGoals"; label: string }[] = [
  { key: "essentials", label: "Mis gastos e ingresos" }, { key: "commitments", label: "Mis pagos mensuales" },
  { key: "goals", label: "Mis ahorros" }, { key: "investments", label: "Mis inversiones" },
  { key: "debts", label: "Mis tarjetas y deudas" }, { key: "financialGoals", label: "Mis objetivos financieros" },
];

export default function OnboardingPage() {
  return <Suspense><OnboardingEntry/></Suspense>;
}

function OnboardingEntry() {
  const { user } = useFinance();
  const personalizing = useSearchParams().get("personalizar") === "1";
  return <GoalScreen key={`${user?.id ?? "demo"}:${personalizing}`} personalizing={personalizing}/>;
}

function GoalScreen({ personalizing }: { personalizing: boolean }) {
  const router = useRouter();
  const { user, setMode } = useFinance();
  const { save: saveModules } = useModules();
  const userId = user?.id;
  const [local] = useState(() => loadOnboarding(userId));
  const [topics, setTopics] = useState(() => new Set(thingsToOrganize.filter(({ key }) =>
    key === "essentials" || (key === "financialGoals" ? local.modules?.goals : local.modules?.[key])).map(({ key }) => key)));
  const [investmentChoice, setInvestmentChoice] = useState<"yes" | "no" | "later" | undefined>(() => local.modules?.investments ? "yes" : undefined);
  const [draft, setDraft] = useState<Partial<FinancialPreferences>>(() => personalizing ? loadOnboardingDraft(userId)?.choices ?? {} : {});
  const [profile, setProfile] = useState<{ answers?: Partial<OnboardingAnswers>; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    if (!personalizing || !userId || !supabase) return;
    const controller = new AbortController();
    supabase.from("profiles").select("onboarding_answers").eq("id", userId).abortSignal(controller.signal)
      .maybeSingle().then(({ data, error }) => {
        if (!controller.signal.aborted) setProfile({
          answers: data?.onboarding_answers as Partial<OnboardingAnswers> | undefined,
          failed: Boolean(error),
        });
      });
    return () => controller.abort();
  }, [personalizing, userId, attempt]);

  const savedPreferences = readFinancialPreferences(profile?.answers?.preferences ?? local.preferences);
  const goal = draft.priority ?? readFinancialGoal(profile?.answers?.goal) ?? readFinancialGoal(local.goal) ?? savedPreferences?.priority;
  const obstacle = draft.obstacle ?? savedPreferences?.obstacle;
  const routine = draft.routine ?? savedPreferences?.routine;
  const loading = personalizing && Boolean(userId && supabase && !profile);

  function choose<K extends keyof FinancialPreferences>(field: K, value: FinancialPreferences[K]) {
    const choices = { ...draft, [field]: value };
    setDraft(choices);
    if (personalizing) saveOnboardingDraft({ step: 1, choices }, userId);
  }

  async function proceed(destination: "/" | "/auth?register=1") {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const answers = {
        ...local, ...profile?.answers, goal,
        completedAt: profile?.answers?.completedAt ?? local.completedAt ?? new Date().toISOString(),
      };
      if (!personalizing && !userId) {
        const investments = topics.has("investments") && investmentChoice === "yes";
        answers.modules = {
          ...newUserModules, ...local.modules,
          commitments: topics.has("commitments"), goals: topics.has("goals") || topics.has("financialGoals"),
          debts: topics.has("debts"),
          investments, includeInvestments: investments,
        };
      }
      if (personalizing) {
        if (obstacle || routine) {
          answers.preferences = { priority: goal ?? "accounts", obstacle: obstacle ?? "forgetting", routine: routine ?? "immediate" };
        }
        if (userId && supabase) {
          const { error: saveError } = await supabase.from("profiles").update({
            onboarding_answers: answers, onboarding_completed: true, updated_at: new Date().toISOString(),
          }).eq("id", userId).select("id").single();
          if (saveError) throw saveError;
        }
      }
      if (goal || personalizing || answers.modules || destination === "/") saveOnboarding(answers, userId);
      if (!personalizing && !userId && answers.modules) await saveModules(answers.modules);
      if (personalizing) saveOnboardingDraft(undefined, userId);
      if (!userId && destination === "/") setMode("demo");
      router.push(destination);
    } catch {
      inFlight.current = false;
      setSaving(false);
      setError("No pudimos guardar tu objetivo. Volvé a intentar.");
    }
  }

  return <main className="welcome">
    <div className="welcome-container">
      <header className="welcome-header">
        <BrandWordmark/>
        {personalizing || userId
          ? <Link className="welcome-link" href="/">Mi resumen</Link>
          : <Link className="welcome-link" href="/auth?register=0">Iniciar sesión</Link>}
      </header>

      <section className="welcome-content">
        <h1>¿Qué querés lograr con Fluo?</h1>
        <p>Elegí un objetivo. Anotar tus gastos te ayuda a ver cómo vas.</p>

        {loading ? <p role="status">Cargando tu objetivo…</p> : profile?.failed ? <>
          <p role="alert">No pudimos cargar tu objetivo.</p>
          <button type="button" className="welcome-link" onClick={() => { setProfile(undefined); setAttempt(value => value + 1); }}>Reintentar</button>
        </> : <>
          {(personalizing || !userId) && <>
            <div className="welcome-goals" role="group" aria-label="Tu objetivo">
              {goalOptions.map((option) => <button key={option} type="button" aria-pressed={goal === option} disabled={saving}
                onClick={() => choose("priority", option)}>
                {financialPriorities[option].goal}<Check size={17} aria-hidden="true"/>
              </button>)}
            </div>
            <p className="welcome-habit" aria-live="polite">{goal ? financialPriorities[goal].habit : "Podés elegirlo más adelante."}</p>
          </>}

          {personalizing && <details className="welcome-routine">
            <summary>Ajustar mi rutina <ChevronDown size={16} aria-hidden="true"/></summary>
            <fieldset disabled={saving}>
              <legend>¿Qué te cuesta más?</legend>
              <div className="welcome-options">{(Object.keys(financialObstacles) as FinancialPreferences["obstacle"][]).map(option =>
                <button key={option} type="button" aria-pressed={obstacle === option} onClick={() => choose("obstacle", option)}>{financialObstacles[option].label}</button>)}</div>
            </fieldset>
            <fieldset disabled={saving}>
              <legend>¿Cuándo preferís anotar?</legend>
              <div className="welcome-options">{(Object.keys(financialRoutines) as FinancialPreferences["routine"][]).map(option =>
                <button key={option} type="button" aria-pressed={routine === option} onClick={() => choose("routine", option)}>{financialRoutines[option].label}</button>)}</div>
            </fieldset>
          </details>}

          {!personalizing && !userId && <details className="welcome-routine">
            <summary>¿Qué te gustaría organizar con Fluo? <ChevronDown size={16} aria-hidden="true"/></summary>
            <div className="welcome-options mb-3" role="group" aria-label="Qué te gustaría organizar">
              {thingsToOrganize.map(({ key, label }) => <button key={key} type="button" aria-pressed={topics.has(key)} disabled={saving}
                onClick={() => setTopics(current => {
                  const next = new Set(current);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })}>{label}</button>)}
            </div>
            {topics.has("investments") && <fieldset disabled={saving}>
              <legend>¿Querés llevar un registro de tus inversiones en Fluo?</legend>
              <div className="welcome-options">
                {([{ id: "yes", label: "Sí" }, { id: "no", label: "Prefiero por separado" }, { id: "later", label: "Más adelante" }] as const)
                  .map(({ id, label }) => <button key={id} type="button" aria-pressed={investmentChoice === id} onClick={() => setInvestmentChoice(id)}>{label}</button>)}
              </div>
            </fieldset>}
          </details>}

          <div className="welcome-actions">
            {personalizing
              ? <button type="button" className="welcome-primary" disabled={saving} onClick={() => proceed("/")}>Guardar objetivo <ArrowRight size={19} aria-hidden="true"/></button>
              : userId ? <Link href="/" className="welcome-primary">Ir a mi resumen <ArrowRight size={19} aria-hidden="true"/></Link>
                : <>
                  <button type="button" className="welcome-primary" disabled={saving} onClick={() => proceed("/auth?register=1")}>Crear mi usuario <ArrowRight size={19} aria-hidden="true"/></button>
                  <button type="button" className="welcome-link" disabled={saving} onClick={() => proceed("/")}>Probar con datos de ejemplo</button>
                </>}
          </div>
          {error && <p className="welcome-error" role="alert">{error}</p>}
        </>}
      </section>
    </div>
  </main>;
}
