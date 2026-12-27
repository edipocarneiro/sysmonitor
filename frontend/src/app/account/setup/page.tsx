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
    ensureCsrf().catch(() => setError("Could not start a secure session."));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const data = new FormData(event.currentTarget);
    if (data.get("password") !== data.get("confirmation")) { setError("The passwords do not match."); return; }
    if (!invitationToken && !recoveryToken) { setError("The activation link is incomplete."); return; }
    setBusy(true);
    try {
      if (invitationToken) await apiFetch<void>("/api/v1/auth/invitations/accept", { method: "POST", body: JSON.stringify({ token: invitationToken, name: data.get("name"), password: data.get("password") }) });
      else await apiFetch<void>("/api/v1/auth/recovery/reset", { method: "POST", body: JSON.stringify({ token: recoveryToken, password: data.get("password") }) });
      setComplete(true);
      setTimeout(() => router.replace("/login"), 2500);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to activate account."); }
    finally { setBusy(false); }
  }
  if (!tokenReady) return <main className="login-page"><section className="login-panel"><div className="loading-state"><span /> Preparing activation…</div></section></main>;
  return <main className="account-entry"><section className="entry-card"><div className="entry-brand"><span className="brand-mark" aria-hidden="true"><span/></span>Monitor</div>{complete ? <div className="setup-complete"><CheckCircle2 /><h1>Account ready</h1><p>Your password is set. Redirecting to sign-in…</p><Link className="primary-button" href="/login">Sign in now <ArrowRight /></Link></div> : <form className="login-form" onSubmit={submit}><h1>{invitation ? "Accept invitation" : "Set password"}</h1>{invitation && <label>Full name<input name="name" required minLength={2} maxLength={160} autoComplete="name" /></label>}<label>New password <small>12 to 128 characters</small><input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label><label>Confirm password<input name="confirmation" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy ? "Activating…" : <>Finish setup <ArrowRight /></>}</button><p className="login-help">This link works once and expires at the time specified by your administrator.</p></form>}</section>
  </main>;
}
