"use client";

import Link from "next/link";
import { useState } from "react";
import { useModules } from "@/lib/module-provider";
import { optionalModules, type ModuleId, type ModulePreferences } from "@/lib/modules";

const upcoming = (Object.keys(optionalModules) as ModuleId[]).filter(key => key !== "investments");

export default function SettingsPage() {
  const { modules, ready, failed, retry } = useModules();
  return <section className="mx-auto max-w-xl">
    <h1 className="page-title">Personalizá tu Fluo</h1>
    {ready ? <ModuleForm key={JSON.stringify(modules)} saved={modules}/>
      : failed ? <div className="mt-4"><p className="error-message" role="alert">No pudimos cargar tus preferencias.</p>
        <button className="secondary-button mt-3" type="button" onClick={retry}>Reintentar</button></div>
        : <p className="mt-4 text-sm text-[var(--muted)]" role="status">Cargando tus preferencias…</p>}
    <Link href="/cuentas" className="text-link mt-5 min-h-11">Administrar mis cuentas</Link>
  </section>;
}

function ModuleForm({ saved }: { saved: ModulePreferences }) {
  const { save } = useModules();
  const [choices, setChoices] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = JSON.stringify(choices) !== JSON.stringify(saved);

  function toggle(key: keyof ModulePreferences) {
    setChoices(current => ({ ...current, [key]: !current[key] }));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed) return;
    setBusy(true);
    setError("");
    try {
      await save(choices);
    } catch {
      setError("No pudimos guardar tus preferencias. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="module-form mt-5" onSubmit={submit}>
    <fieldset disabled={busy}>
      <label className="module-option">
        <span><strong>Inversiones</strong><small>{optionalModules.investments.description} Si lo ocultás, tus datos se guardan.</small></span>
        <input role="switch" type="checkbox" checked={choices.investments} onChange={() => toggle("investments")}/>
      </label>
      <label className="module-option">
        <span><strong>Incluir inversiones en patrimonio</strong><small>Suma el costo registrado en cada moneda, incluso con el módulo oculto. Afecta solo el resumen.</small></span>
        <input role="switch" type="checkbox" checked={choices.includeInvestments} onChange={() => toggle("includeInvestments")}/>
      </label>
      <details className="module-upcoming">
        <summary>Preferencias para herramientas futuras</summary>
        <p>Estas opciones se guardan para cuando las herramientas estén disponibles.</p>
        {upcoming.map(key => <label className="module-option" key={key}>
          <span><strong>{optionalModules[key].label}</strong><small>{optionalModules[key].description}</small></span>
          <input role="switch" type="checkbox" checked={choices[key]} onChange={() => toggle(key)}/>
        </label>)}
      </details>
    </fieldset>
    {error && <p className="error-message mt-3" role="alert">{error}</p>}
    <button className="register-button mt-4" disabled={busy || !changed} type="submit">{busy ? "Guardando…" : "Guardar preferencias"}</button>
  </form>;
}
