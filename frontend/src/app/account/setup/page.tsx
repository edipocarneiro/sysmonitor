"use client";

import { ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { apiFetch, ensureCsrf } from "@/lib/api";

export default function AccountSetupPage() {
  const router = useRouter();
  const [invitationToken, setInvitationToken] = useState<string | null>(null);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const invitation = Boolean(invitationToken);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    queueMicrotask(() => {
      const values = new URLSearchParams(window.location.hash.slice(1));
      setInvitationToken(values.get("invitationToken"));
      setRecoveryToken(values.get("recoveryToken"));
      setTokenReady(true);
      window.history.replaceState(null, "", window.location.pathname);
    });
    ensureCsrf().catch(() => setError("Não foi possível iniciar uma sessão segura."));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const data = new FormData(event.currentTarget);
    if (data.get("password") !== data.get("confirmation")) { setError("A confirmação não corresponde à nova senha."); return; }
    if (!invitationToken && !recoveryToken) { setError("O link de ativação está incompleto."); return; }
    setBusy(true);
    try {
      if (invitationToken) await apiFetch<void>("/api/v1/auth/invitations/accept", { method: "POST", body: JSON.stringify({ token: invitationToken, name: data.get("name"), password: data.get("password") }) });
      else await apiFetch<void>("/api/v1/auth/recovery/reset", { method: "POST", body: JSON.stringify({ token: recoveryToken, password: data.get("password") }) });
      setComplete(true);
      setTimeout(() => router.replace("/login"), 2500);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível ativar a conta."); }
    finally { setBusy(false); }
  }
  if (!tokenReady) return <main className="login-page"><section className="login-panel"><div className="loading-state"><span /> Preparando ativação…</div></section></main>;
  return <main className="account-entry"><section className="entry-card"><div className="entry-brand"><span className="brand-mark" aria-hidden="true"><span/></span>Monitor</div>{complete ? <div className="setup-complete"><CheckCircle2 /><h1>Conta pronta</h1><p>Sua senha foi definida. Você será direcionado para o login.</p><Link className="primary-button" href="/login">Entrar agora <ArrowRight /></Link></div> : <form className="login-form" onSubmit={submit}><h1>{invitation ? "Aceitar convite" : "Definir senha"}</h1>{invitation && <label>Nome completo<input name="name" required minLength={2} maxLength={160} autoComplete="name" /></label>}<label>Nova senha <small>12 a 128 caracteres</small><input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label><label>Confirmar senha<input name="confirmation" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy ? "Ativando…" : <>Concluir acesso <ArrowRight /></>}</button><p className="login-help">O link é de uso único e expira no horário informado pelo administrador.</p></form>}</section>
  </main>;
}
