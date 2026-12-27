"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, clearCsrf } from "@/lib/api";
import { useShellSession } from "./shell-session-provider";

export function PasswordChangeForm() {
  const router = useRouter();
  const { reset } = useShellSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      await apiFetch<void>("/api/v1/auth/password/change", { method: "POST", body: JSON.stringify({ currentPassword: data.get("currentPassword"), newPassword: data.get("newPassword") }) });
      reset(); clearCsrf();
      router.replace("/login?password=changed");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar a senha.");
      setBusy(false);
    }
  }
  return <form onSubmit={submit} className="stack-form password-form">
    {error && <p role="alert" className="form-error">{error}</p>}
    <label>Senha atual<input name="currentPassword" type="password" required autoComplete="current-password"/></label>
    <div className="new-password-field"><label htmlFor="new-password">Nova senha</label><input id="new-password" name="newPassword" type="password" minLength={12} maxLength={128} required autoComplete="new-password" aria-describedby="password-hint"/><small id="password-hint">12 a 128 caracteres. Ao salvar, entre novamente nos dispositivos conectados.</small></div>
    <button className="primary-button" disabled={busy}>{busy ? "Atualizando…" : "Atualizar senha"}</button>
  </form>;
}
