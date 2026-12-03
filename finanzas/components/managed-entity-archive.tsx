"use client";

import { useState } from "react";
import { ManagementDialog } from "@/components/management-menu";
import { supabase } from "@/lib/supabase";

export function ManagedEntityArchive({ id, owner, name, kind, active, onClose, onSaved }: {
  id: string; owner: string; name: string; kind: "account" | "portfolio"; active: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const noun = kind === "account" ? "cuenta" : "portfolio";
  const verb = active ? "Archivar" : "Reactivar";

  async function save() {
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await supabase.from(kind === "account" ? "accounts" : "investment_portfolios")
        .update({ is_active: !active }).eq("id", id).eq("user_id", owner).select("id").maybeSingle();
      if (error || !data) {
        setError(error?.code === "PGRST204" ? "Falta aplicar la migración de gestión." : "No pudimos cambiar el estado. Volvé a intentar.");
        return;
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title={`${verb} ${noun}`} onClose={onClose} busy={busy}>
    <p className="management-copy">{name}</p>
    <p className="management-copy">{active
      ? kind === "account" ? "Sale de los nuevos registros y del saldo disponible. El saldo sigue en el patrimonio y el historial queda guardado."
        : "Sale de los nuevos registros. Sus posiciones y operaciones siguen en Inversiones y conservan su peso en el patrimonio."
      : "Vuelve a aparecer entre las opciones de los nuevos registros."}</p>
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="management-footer">
      <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button>
      <button type="button" className="register-button" onClick={save} disabled={busy}>{busy ? "Guardando…" : verb}</button>
    </div>
  </ManagementDialog>;
}
