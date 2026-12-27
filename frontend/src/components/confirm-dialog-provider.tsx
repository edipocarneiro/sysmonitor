"use client";

import { AlertTriangle } from "lucide-react";
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

type Confirmation = {
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: "danger" | "warning";
};

type PendingConfirmation = Confirmation & { resolve: (accepted: boolean) => void };
const ConfirmDialogContext = createContext<((confirmation: Confirmation) => Promise<boolean>) | null>(null);

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pendingRef = useRef<PendingConfirmation | null>(null);

  const confirm = useCallback((confirmation: Confirmation) => new Promise<boolean>(resolve => {
    pendingRef.current?.resolve(false);
    const request = { ...confirmation, resolve };
    pendingRef.current = request;
    setPending(request);
  }), []);

  const finish = useCallback((accepted: boolean) => {
    const request = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (dialogRef.current?.open) dialogRef.current.close();
    request?.resolve(accepted);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (pending && dialog && !dialog.open) dialog.showModal();
  }, [pending]);

  useEffect(() => () => pendingRef.current?.resolve(false), []);

  return <ConfirmDialogContext.Provider value={confirm}>
    {children}
    <dialog ref={dialogRef} className={`confirm-dialog ${pending?.tone ?? "warning"}`} aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description" onCancel={event => { event.preventDefault(); finish(false); }}>
      {pending && <div className="confirm-dialog-content">
        <span className="confirm-dialog-icon" aria-hidden="true"><AlertTriangle /></span>
        <div><h2 id="confirm-dialog-title">{pending.title}</h2><p id="confirm-dialog-description">{pending.description}</p></div>
        <div className="confirm-dialog-actions">
          <button className="secondary-button" type="button" autoFocus onClick={() => finish(false)}>Cancelar</button>
          <button className={pending.tone === "danger" ? "danger-button" : "primary-button"} type="button" onClick={() => finish(true)}>{pending.confirmLabel ?? "Confirmar"}</button>
        </div>
      </div>}
    </dialog>
  </ConfirmDialogContext.Provider>;
}

export function useConfirmDialog() {
  const value = useContext(ConfirmDialogContext);
  if (!value) throw new Error("useConfirmDialog deve ser usado dentro de ConfirmDialogProvider");
  return value;
}
