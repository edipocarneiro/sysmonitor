"use client";

import { ArrowLeft, ArrowRight, Check, Server } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";
import { monitoringMethodLabels, ServerItem, ServerMonitoringMethod, ServerType, serverTypeLabels } from "@/lib/inventory";

type Draft = { name: string; hostname: string; ipAddress: string; serverType: ServerType; operatingSystem: string; operatingSystemVersion: string; provider: string; region: string; timezone: string; purpose: string; tags: string; monitoringMethod: ServerMonitoringMethod };
const initialDraft: Draft = { name: "", hostname: "", ipAddress: "", serverType: "VPS", operatingSystem: "", operatingSystemVersion: "", provider: "", region: "", timezone: "America/Sao_Paulo", purpose: "", tags: "", monitoringMethod: "MANUAL" };

export default function NewServerPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState(initialDraft);
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<"name" | "hostname" | "ipAddress" | null>(null);
  const [saving, setSaving] = useState(false);
  function update<K extends keyof Draft>(field: K, value: Draft[K]) { setDraft(current => ({ ...current, [field]: value })); }
  function nextStep() {
    setError(""); setInvalidField(null);
    if (!draft.name.trim()) { reportFieldError("name", "Please enter the server display name."); return; }
    if (draft.hostname && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(draft.hostname)) { reportFieldError("hostname", "Hostname contains invalid characters."); return; }
    if (draft.ipAddress && !/^[0-9A-Fa-f:.]{2,64}$/.test(draft.ipAddress)) { reportFieldError("ipAddress", "Please enter a valid IPv4 or IPv6 address."); return; }
    setStep(current => Math.min(3, current + 1));
  }
  function reportFieldError(field: "name" | "hostname" | "ipAddress", value: string) {
    setInvalidField(field); setError(value);
    requestAnimationFrame(() => document.getElementById(`server-${field}`)?.focus());
  }
  async function createServer(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const created = await apiFetch<ServerItem>(`/api/v1/orgs/${slug}/servers`, { method: "POST", body: JSON.stringify({ ...draft, tags: draft.tags.split(",").map(tag => tag.trim()).filter(Boolean), status: "ACTIVE" }) });
      router.push(`/org/${slug}/servers/${created.id}?created=1`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create server."); setSaving(false); }
  }
  return <AppShell tenantSlug={slug}>
    <Link className="back-link" href={`/org/${slug}/servers`}><ArrowLeft size={16} /> Back to servers</Link>
    <header className="page-header compact-page-header"><div><h1>New Server</h1></div></header>
    <ol className="wizard-steps" aria-label="Setup steps">{["Details", "Operation", "Review"].map((label, index) => <li className={step === index + 1 ? "active" : step > index + 1 ? "complete" : ""} aria-current={step === index + 1 ? "step" : undefined} key={label}><span>{step > index + 1 ? <Check /> : index + 1}</span>{label}</li>)}</ol>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="guided-form" onSubmit={createServer}>
      {step === 1 && <section className="form-section"><div className="form-section-heading"><Server /><div><h2>Details</h2></div></div><div className="form-grid two-columns">
        <Field label="Display name" required error={invalidField === "name" ? error : undefined} errorId="server-name-error"><input id="server-name" aria-invalid={invalidField === "name"} aria-describedby={invalidField === "name" ? "server-name-error" : undefined} value={draft.name} onChange={event => update("name", event.target.value)} maxLength={160} autoFocus placeholder="VPS Production 01" /></Field>
        <Field label="Type"><select value={draft.serverType} onChange={event => update("serverType", event.target.value as ServerType)}>{Object.entries(serverTypeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
        <Field label="Hostname" error={invalidField === "hostname" ? error : undefined} errorId="server-hostname-error"><input id="server-hostname" aria-invalid={invalidField === "hostname"} aria-describedby={invalidField === "hostname" ? "server-hostname-error" : undefined} value={draft.hostname} onChange={event => update("hostname", event.target.value)} maxLength={255} placeholder="prod-api-01" /></Field>
        <Field label="IP address" help="IPv4 or IPv6." error={invalidField === "ipAddress" ? error : undefined} errorId="server-ipAddress-error"><input id="server-ipAddress" aria-invalid={invalidField === "ipAddress"} aria-describedby={invalidField === "ipAddress" ? "server-ipAddress-error" : undefined} value={draft.ipAddress} onChange={event => update("ipAddress", event.target.value)} maxLength={64} placeholder="10.0.0.10" /></Field>
        <Field label="Operating system"><input value={draft.operatingSystem} onChange={event => update("operatingSystem", event.target.value)} maxLength={160} placeholder="Ubuntu Server" /></Field>
        <Field label="System version"><input value={draft.operatingSystemVersion} onChange={event => update("operatingSystemVersion", event.target.value)} maxLength={80} placeholder="24.04 LTS" /></Field>
      </div></section>}
      {step === 2 && <section className="form-section"><div className="form-section-heading"><Server /><div><h2>Operational context</h2></div></div><div className="form-grid two-columns">
        <Field label="Provider or datacenter"><input value={draft.provider} onChange={event => update("provider", event.target.value)} maxLength={120} placeholder="Hetzner" /></Field>
        <Field label="Region"><input value={draft.region} onChange={event => update("region", event.target.value)} maxLength={120} placeholder="fsn1" /></Field>
        <Field label="Time zone" help="IANA ID used by the server."><input value={draft.timezone} onChange={event => update("timezone", event.target.value)} maxLength={80} placeholder="America/Sao_Paulo" /></Field>
        <Field label="Monitoring method" help="Choose Agent to receive telemetry, or Manual to keep only the record."><select value={draft.monitoringMethod} onChange={event => update("monitoringMethod", event.target.value as ServerMonitoringMethod)}>{Object.entries(monitoringMethodLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
        <Field label="Purpose" wide><textarea value={draft.purpose} onChange={event => update("purpose", event.target.value)} maxLength={500} rows={3} placeholder="Hosts public services of the Production environment." /></Field>
        <Field label="Tags" help="Separate tags with commas." wide><input value={draft.tags} onChange={event => update("tags", event.target.value)} /></Field>
      </div></section>}
      {step === 3 && <section className="form-section review-section"><div className="form-section-heading"><Check /><div><h2>Review before registering</h2></div></div><dl className="review-list"><Review label="Server" value={draft.name} /><Review label="Type" value={serverTypeLabels[draft.serverType]} /><Review label="Hostname" value={draft.hostname || "Not specified"} /><Review label="IP" value={draft.ipAddress || "Not specified"} /><Review label="Operating system" value={[draft.operatingSystem, draft.operatingSystemVersion].filter(Boolean).join(" ") || "Not specified"} /><Review label="Monitoring" value={monitoringMethodLabels[draft.monitoringMethod]} /></dl></section>}
      <div className="wizard-actions">{step > 1 ? <button className="secondary-button" type="button" onClick={() => setStep(current => current - 1)}>Back</button> : <Link className="secondary-button" href={`/org/${slug}/servers`}>Cancel</Link>}{step < 3 ? <button className="primary-button" type="button" onClick={nextStep}>Continue <ArrowRight size={16} /></button> : <button className="primary-button" disabled={saving}>{saving ? "Registering…" : "Register Server"}</button>}</div>
    </form>
  </AppShell>;
}

function Field({ label, help, required, wide, error, errorId, children }: { label: string; help?: string; required?: boolean; wide?: boolean; error?: string; errorId?: string; children: React.ReactNode }) { return <label className={wide ? "wide-field" : ""}><span>{label}{required && <b aria-hidden="true"> *</b>}</span>{children}{error ? <small className="field-error" id={errorId}>{error}</small> : help && <small>{help}</small>}</label>; }
function Review({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
