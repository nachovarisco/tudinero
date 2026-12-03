"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ellipsis, X, type LucideIcon } from "lucide-react";

type Anchor = { left: number; top?: number; bottom?: number };

export function ManagementDialog({ title, onClose, busy, anchor, children }: {
  title: string; onClose: () => void; busy?: boolean; anchor?: Anchor; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    return () => { if (panel.open) panel.close(); };
  }, []);

  const coordinates = anchor ? {
    "--management-left": `${anchor.left}px`,
    "--management-top": anchor.top === undefined ? "auto" : `${anchor.top}px`,
    "--management-bottom": anchor.bottom === undefined ? "auto" : `${anchor.bottom}px`,
  } as CSSProperties : undefined;

  return createPortal(<dialog ref={dialog} className={`management-dialog${anchor ? " management-dialog-menu" : ""}`}
    style={coordinates} aria-labelledby={titleId} onCancel={event => {
      event.preventDefault();
      if (!busy) onClose();
    }} onClick={event => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}>
    <div className="management-panel">
      <div className="management-heading">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label="Cerrar" disabled={busy} onClick={onClose}><X size={17} aria-hidden="true"/></button>
      </div>
      {children}
    </div>
  </dialog>, document.body);
}

export type ManagementAction = { label: string; icon: LucideIcon; select: () => void; destructive?: boolean };

export function ManagementMenu({ label, actions }: { label: string; actions: ManagementAction[] }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  return <>
    <button type="button" className="icon-button management-trigger" aria-label={`Opciones de ${label}`}
      aria-haspopup="dialog" aria-expanded={Boolean(anchor)} onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const left = Math.max(12, Math.min(rect.right - 258, window.innerWidth - 270));
        const below = window.innerHeight - rect.bottom >= 66 + actions.length * 46;
        setAnchor(below ? { left, top: rect.bottom + 6 } : { left, bottom: window.innerHeight - rect.top + 6 });
      }}><Ellipsis size={21} aria-hidden="true"/></button>
    {anchor && <ManagementDialog title={label} anchor={anchor} onClose={() => setAnchor(null)}>
      <div className="management-actions">
        {actions.map(({ label, icon: Icon, select, destructive }) => <button key={label} type="button"
          className={destructive ? "management-action management-action-danger" : "management-action"} onClick={() => {
            setAnchor(null);
            select();
          }}><Icon size={18} aria-hidden="true"/>{label}</button>)}
      </div>
    </ManagementDialog>}
  </>;
}
