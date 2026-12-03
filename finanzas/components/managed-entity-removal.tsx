"use client";

import { useEffect, useState } from "react";
import { ManagementDialog } from "@/components/management-menu";
import { supabase } from "@/lib/supabase";

export function ManagedEntityRemoval({ id, name, kind, onClose, onRemoved, onArchive }: {
  id: string; name: string; kind: "account" | "portfolio"; onClose: () => void;
  onRemoved: () => void; onArchive?: () => void;
}) {
  const [status, setStatus] = useState<"checking" | "empty" | "blocked" | "unavailable">("checking");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const title = kind === "account" ? "Eliminar cuenta" : "Eliminar portfolio";

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const controller = new AbortController();
    client.rpc("managed_entity_removal_blocker", { p_kind: kind, p_id: id }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      if (error || data === "missing") {
        setStatus("unavailable");
        setMessage(error?.code === "PGRST202"
          ? "Falta aplicar la migración de gestión de cuentas y portfolios."
          : "No pudimos verificar el registro. Volvé a intentar.");
      } else if (data) {
        setStatus("blocked");
        setMessage(data === "balance" ? "La cuenta tiene saldo. Al archivarla, el saldo sigue formando parte del patrimonio."
          : data === "movements" ? "La cuenta tiene movimientos asociados. Archivar conserva el saldo y el historial."
            : kind === "account" ? "La cuenta está vinculada a operaciones de inversión. Archivar conserva sus referencias."
              : "El portfolio tiene posiciones u operaciones. Archivar conserva sus registros y su valor en el patrimonio.");
      } else {
        setStatus("empty");
      }
    });
    return () => controller.abort();
  }, [id, kind]);

  async function remove() {
    if (!supabase || busy || status !== "empty") return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("delete_empty_managed_entity", { p_kind: kind, p_id: id });
      if (!error) { onRemoved(); return; }
      setStatus(error.code === "23514" || error.code === "23503" ? "blocked" : "unavailable");
      setMessage(error.code === "23514" || error.code === "23503"
        ? "El registro ahora tiene saldo o historial. Podés archivarlo."
        : "No pudimos eliminar el registro. Volvé a abrir las opciones para verificarlo.");
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title={title} onClose={onClose} busy={busy}>
    <p className="management-copy">{name}</p>
    {status === "checking" && <p className="management-copy" role="status">Verificando el historial…</p>}
    {status === "empty" && <p className="management-copy">Está vacío y se puede eliminar de forma permanente.</p>}
    {message && <p className="management-copy" role="status">{message}</p>}
    <div className="management-footer">
      <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{status === "empty" ? "Cancelar" : "Cerrar"}</button>
      {status === "empty" && <button type="button" className="register-button" onClick={remove} disabled={busy}>{busy ? "Eliminando…" : title}</button>}
      {status === "blocked" && onArchive && <button type="button" className="register-button" onClick={onArchive}>Archivar</button>}
    </div>
  </ManagementDialog>;
}
