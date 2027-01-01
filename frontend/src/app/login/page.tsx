"use client";

import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ensureCsrf } from "@/lib/api";
import { useShellSession } from "@/components/shell-session-provider";

export default function LoginPage() {
  return <Suspense><LoginForm/></Suspense>;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const investigation = params.get("investigation");
  const securityOrg = params.get("securityOrg");
  const changed = params.get("password") === "changed";
  const { reset } = useShellSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { reset(); ensureCsrf().catch(() => setError("Unable to connect to service.")); }, [reset]);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await apiFetch("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      const destination = new URLSearchParams();
      if (investigation) destination.set("investigation", investigation);
      else if (securityOrg && securityOrg.length <= 80) destination.set("securityOrg", securityOrg);
      router.replace(destination.size ? "/dashboard?" + destination : "/dashboard");
      router.refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Sign-in failed."); }
    finally { setBusy(false); }
  }
  return (
    <main className="account-entry"><section className="entry-card">
      <div className="entry-brand"><span className="brand-mark" aria-hidden="true"><span/></span>Monitor</div>
        <form className="login-form" onSubmit={submit}>
          <h1>Sign in to your account</h1>
          {changed && <p className="success-message" role="status">Password changed. Sign in with your new password.</p>}
          <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <div className="password-label"><label htmlFor="login-password">Password</label><span className="password-field"><input id="login-password" type={visible ? "text" : "password"} autoComplete="current-password" required maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /><button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "Hide password" : "Show password"}>{visible ? <EyeOff /> : <Eye />}</button></span></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button" disabled={busy}>{busy ? "Signing in…" : <>Sign in <ArrowRight size={18} /></>}</button>
          <p className="login-help">Contact your administrator to recover access.</p>
        </form>
      </section>
    </main>
  );
}
