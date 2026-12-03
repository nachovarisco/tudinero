"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check } from "lucide-react";
import { BrandWordmark } from "@/components/brand-wordmark";
import { useFinance } from "@/lib/finance-provider";
import { financialSetupHref, hasActiveAccount } from "@/lib/financial-setup";
import {
  financialObstacles, financialPriorities, financialRoutines, loadOnboarding, loadOnboardingDraft,
  readFinancialPreferences, saveOnboarding, saveOnboardingDraft, type FinancialPreferences, type OnboardingAnswers,
} from "@/lib/onboarding";
import { supabase } from "@/lib/supabase";
import "./onboarding-responsive.css";

const questions = [
  { field: "priority", title: "¿Qué te gustaría tener más claro?", help: "Eso va a quedar en primer plano en tu resumen.", options: financialPriorities },
  { field: "obstacle", title: "¿Qué te complica llevar el control?", help: "Vamos a elegir un primer paso que te sirva.", options: financialObstacles },
  { field: "routine", title: "¿Cuándo te sería más fácil hacerlo?", help: "Elegí un momento que encaje en tu día.", options: financialRoutines },
] as const;

const lastStep = questions.length + 1;
type Destination = "/" | "/auth?register=1";

export default function OnboardingPage() {
  const { user } = useFinance();
  return <OnboardingFlow key={user?.id ?? "demo"}/>;
}

function OnboardingFlow() {
  const router = useRouter();
  const { user, setMode } = useFinance();
  const [draft] = useState(() => loadOnboardingDraft(user?.id));
  const [choices, setChoices] = useState<Partial<FinancialPreferences>>(() => ({
    ...readFinancialPreferences(loadOnboarding(user?.id).preferences), ...draft?.choices,
  }));
  const [step, setStep] = useState(() => {
    const unanswered = questions.findIndex(({ field }) => !choices[field]);
    return Math.min(draft?.step ?? 0, unanswered === -1 ? lastStep : unanswered + 1);
  });
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const finishing = useRef(false);

  const question = questions[step - 1];
  const preferences = readFinancialPreferences(choices);
  const isResult = step === lastStep && preferences;
  const selectedPriority = choices.priority ? financialPriorities[choices.priority] : undefined;
  const selectedObstacle = choices.obstacle ? financialObstacles[choices.obstacle] : undefined;
  const selectedRoutine = choices.routine ? financialRoutines[choices.routine] : undefined;

  useEffect(() => {
    if (step === 0) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  function changeStep(value: number) {
    setError("");
    setDirection(value < step ? "back" : "forward");
    setStep(value);
    saveOnboardingDraft({ step: value, choices }, user?.id);
  }

  function choose(field: keyof FinancialPreferences, value: string) {
    const next = { ...choices, [field]: value };
    setChoices(next);
    saveOnboardingDraft({ step, choices: next }, user?.id);
  }

  async function finish(destination: Destination, applyPreferences = false) {
    if (finishing.current) return;
    finishing.current = true;
    setSaving(true);
    setError("");

    const localAnswers = loadOnboarding(user?.id);
    const completedAt = localAnswers.completedAt ?? new Date().toISOString();
    let answers: OnboardingAnswers = { ...localAnswers, completedAt };
    const newPreferences = applyPreferences ? preferences : undefined;

    try {
      let next: Destination | typeof financialSetupHref = destination;
      if (newPreferences) answers = { ...answers, preferences: newPreferences };
      if (user && supabase) {
        if (!(await hasActiveAccount(supabase, user.id))) next = financialSetupHref;
        if (newPreferences) {
          const { data: profile, error: profileError } = await supabase.from("profiles")
            .select("onboarding_answers").eq("id", user.id).maybeSingle();
          if (profileError) throw profileError;
          const previous = profile?.onboarding_answers as Partial<OnboardingAnswers> | undefined;
          answers = { ...localAnswers, ...previous, completedAt: previous?.completedAt ?? completedAt, preferences: newPreferences };
        }

        const { error: updateError } = await supabase.from("profiles").update({
          onboarding_completed: true,
          ...(newPreferences ? { onboarding_answers: answers } : {}),
          updated_at: new Date().toISOString(),
        }).eq("id", user.id).select("id").single();
        if (updateError) throw updateError;
      }
      saveOnboarding(answers, user?.id);
      if (newPreferences || step === 0) saveOnboardingDraft(undefined, user?.id);
      setMode(user ? "real" : "demo");
      router.push(next);
    } catch {
      finishing.current = false;
      setSaving(false);
      setError("No pudimos guardar tu configuración. Volvé a intentar.");
    }
  }

  return (
    <main className="welcome">
      <div className="welcome-container">
        <header className="welcome-header">
          <BrandWordmark/>
          {user
            ? <button className="welcome-link" type="button" disabled={saving} onClick={() => finish("/")}>Mi resumen <ArrowUpRight size={16} aria-hidden="true"/></button>
            : <Link className="welcome-link" href="/auth?register=0">Iniciar sesión <ArrowUpRight size={16} aria-hidden="true"/></Link>}
        </header>

        {step > 0 && <div className="welcome-flow-nav">
          <button className="welcome-link" type="button" disabled={saving} onClick={() => changeStep(step - 1)}><ArrowLeft size={17} aria-hidden="true"/> Volver</button>
          <div className="welcome-progress">
            <span>{isResult ? "Tu plan" : `Paso ${step} de ${questions.length}`}</span>
            <div role="progressbar" aria-label="Preguntas respondidas" aria-valuemin={0}
              aria-valuemax={questions.length} aria-valuenow={questions.length - questions.filter(({ field }) => !choices[field]).length}>
              {questions.map(({ field }, index) => <span key={field} data-active={step === index + 1} data-done={Boolean(choices[field])}/>)}
            </div>
          </div>
        </div>}

        <div className="welcome-layout" data-step={step} data-direction={direction}>
          <section key={`copy-${step}`} className="welcome-content">
            {step === 0 && <>
              <h1>Tu dinero. <em>Tu ritmo.</em></h1>
              <p>Respondé tres preguntas para armar un resumen que empiece por lo que vos querés entender.</p>
              <div className="welcome-actions">
                <button className="welcome-primary" type="button" onClick={() => changeStep(1)}>Personalizar mi resumen <ArrowRight size={20} aria-hidden="true"/></button>
                <button className="welcome-link" type="button" disabled={saving} onClick={() => finish("/")}>Explorar la app</button>
              </div>
            </>}

            {question && <>
              <h1 id="onboarding-question" ref={heading} tabIndex={-1}>{question.title}</h1>
              <p>{question.help}</p>
              <fieldset className="welcome-choices" aria-labelledby="onboarding-question">
                {Object.entries(question.options).map(([value, option]) => (
                  <label key={value} className="welcome-choice">
                    <input type="radio" name={question.field} value={value} checked={choices[question.field] === value}
                      onChange={() => choose(question.field, value)}/>
                    <span>{option.label}</span><span className="welcome-choice-mark"><Check size={17} aria-hidden="true"/></span>
                  </label>
                ))}
              </fieldset>
              <div className="welcome-actions">
                <button className="welcome-primary" type="button" disabled={!choices[question.field]} onClick={() => changeStep(step + 1)}>{step === questions.length ? "Ver mi plan" : "Continuar"} <ArrowRight size={20} aria-hidden="true"/></button>
              </div>
            </>}

            {isResult && <>
              <h1 ref={heading} tabIndex={-1}>Tu plata, <em>en foco.</em></h1>
              <dl className="welcome-plan">
                <div><dt>Al abrir la app</dt><dd>{financialPriorities[preferences.priority].summary}</dd></div>
                <div><dt>Primer paso</dt><dd>{financialObstacles[preferences.obstacle].action}</dd></div>
                <div><dt>Tu ritmo</dt><dd>{financialRoutines[preferences.routine].description}</dd></div>
              </dl>
              <div className="welcome-actions">
                <button className="welcome-primary" type="button" disabled={saving} onClick={() => finish(user ? "/" : "/auth?register=1", true)}>{saving ? "Guardando…" : user ? "Abrir mi resumen" : "Crear mi cuenta"} <ArrowRight size={20} aria-hidden="true"/></button>
                {!user && <button className="welcome-link" type="button" disabled={saving} onClick={() => finish("/", true)}>Ver mi resumen sin cuenta</button>}
              </div>
            </>}
            {error && <p className="welcome-error" role="alert">{error}</p>}
          </section>

          {step === 0 ? <div className="welcome-scene welcome-art" aria-hidden="true"><i/><i/><i/></div>
            : <aside key={step} className="welcome-scene welcome-preview" aria-label="Vista previa de tu configuración">
              {(step === 1 || isResult) && <>
                <span>Así empieza tu resumen</span>
                <strong>{selectedPriority?.metric ?? "Tu cifra principal"}</strong>
                <div className="welcome-preview-flow" aria-hidden="true"><i/><i/><i/></div>
              </>}
              {step === 2 && <>
                <span>Primer acceso recomendado</span>
                <div className="welcome-preview-action"><strong>{selectedObstacle?.action ?? "Tu primer paso"}</strong><ArrowUpRight size={24} aria-hidden="true"/></div>
              </>}
              {step === 3 && <>
                <CalendarDays size={25} aria-hidden="true"/>
                <div><span>Tu rutina de registro</span><strong>{selectedRoutine?.label ?? "Tu momento del día"}</strong></div>
              </>}
            </aside>}
        </div>
      </div>
    </main>
  );
}
