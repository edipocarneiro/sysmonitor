"use client";

import { InvestigateLink } from "@/components/investigate-link";
import { ArrowLeft, Check, ChevronDown, Clipboard, KeyRound, Link2, MoreHorizontal, Pencil, Plus, RotateCw, Save, Server, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { inventorySuffix } from "@/lib/inventory-query";
import { AppShell } from "@/components/app-shell";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { SystemOperationalOverview } from "@/components/system-operational-overview";
import { SystemOperationalSources } from "@/components/system-operational-sources";
import { RemoteInventorySelect } from "@/components/remote-inventory-select";
import { apiFetch } from "@/lib/api";
import {
  criticalityLabels, DeploymentProtocol, EnvironmentItem, environmentLabels, formatServicePorts, kindLabels,
  optional, Page, parseTags, ServerItem, SystemItem, TenantRole,
} from "@/lib/inventory";

type Tenant = { role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };
type Tab = "overview" | "environments" | "integration";
type Deployment = { id: string; environmentId: string; serverId: string; serverName: string; primary: boolean; port?: number; protocol?: DeploymentProtocol; processName?: string; contextPath?: string; healthPath?: string; notes?: string };
type ApiKey = { id: string; name: string; prefix: string; scopes: string[]; purpose?: string; responsible?: string; expiresAt?: string; lastUsedAt?: string; revokedAt?: string; createdAt: string };

export default function SystemDetailPage() {
  const { slug, systemId } = useParams<{ slug: string; systemId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const confirmAction = useConfirmDialog();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [system, setSystem] = useState<SystemItem | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [editingSystem, setEditingSystem] = useState(false);
  const [showEnvironmentForm, setShowEnvironmentForm] = useState(false);
  const [selectedEnvironment, setSelectedEnvironment] = useState<EnvironmentItem | null>(null);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [issuedSecret, setIssuedSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(search.get("created") ? "System created with the Production environment." : "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Tenant>(`/api/v1/orgs/${slug}`), apiFetch<Me>("/api/v1/me"),
      apiFetch<SystemItem>(`/api/v1/orgs/${slug}/systems/${systemId}`),
      apiFetch<Page<ServerItem>>(`/api/v1/orgs/${slug}/servers?size=20&page=0`),
    ]).then(([organization, profile, value, serverPage]) => {
      if (active) { setTenant(organization); setMe(profile); setSystem(value); setServers(serverPage.content); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "System not found."); });
    return () => { active = false; };
  }, [slug, systemId]);

  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";
  const canArchive = tenant?.role === "ADMIN";
  const canManageKeys = tenant?.role === "ADMIN" || me?.platformRole === "PLATFORM_ADMIN";
  function clearMessages() { setError(""); setNotice(""); }
  function showError(reason: unknown) { setError(reason instanceof Error ? reason.message : "Could not complete the operation."); }

  async function selectEnvironment(environment: EnvironmentItem, targetTab: Tab = "environments") {
    clearMessages(); setSelectedEnvironment(environment); setTab(targetTab); setIssuedSecret("");
    try {
      const currentDeployments = await apiFetch<Deployment[]>(`/api/v1/orgs/${slug}/environments/${environment.id}/deployments`);
      setDeployments(currentDeployments);
      if (targetTab === "integration" && canManageKeys) {
        const page = await apiFetch<Page<ApiKey>>(`/api/v1/orgs/${slug}/environments/${environment.id}/keys?size=100`);
        setKeys(page.content);
      } else setKeys([]);
    } catch (reason) { showError(reason); }
  }

  async function updateSystem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!system) return; clearMessages(); setSaving(true);
    const data = new FormData(event.currentTarget);
    try {
      const updated = await apiFetch<SystemItem>(`/api/v1/orgs/${slug}/systems/${systemId}`, { method: "PUT", body: JSON.stringify({
        name: data.get("name"), description: optional(data.get("description")), criticality: data.get("criticality"),
        kind: data.get("kind"), ownerTeam: optional(data.get("ownerTeam")), repositoryUrl: optional(data.get("repositoryUrl")),
        serviceUrl: optional(data.get("serviceUrl")), runtime: optional(data.get("runtime")), tags: parseTags(data.get("tags")),
      }) });
      setSystem(updated); setEditingSystem(false); setNotice("System data updated.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function createEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!system) return; clearMessages(); setSaving(true);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const created = await apiFetch<EnvironmentItem>(`/api/v1/orgs/${slug}/systems/${systemId}/environments`, { method: "POST", body: JSON.stringify(environmentPayload(data, false)) });
      setSystem({ ...system, environments: [...system.environments, created] }); setShowEnvironmentForm(false); form.reset(); setNotice("Environment added.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function updateEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!system || !selectedEnvironment) return; clearMessages(); setSaving(true);
    const data = new FormData(event.currentTarget);
    try {
      const updated = await apiFetch<EnvironmentItem>(`/api/v1/orgs/${slug}/systems/${systemId}/environments/${selectedEnvironment.id}`, { method: "PUT", body: JSON.stringify(environmentPayload(data, true)) });
      setSelectedEnvironment(updated); setSystem({ ...system, environments: system.environments.map(value => value.id === updated.id ? updated : value) }); setNotice("Environment updated.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function deployServer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedEnvironment) return; clearMessages(); setSaving(true);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const deployment = await apiFetch<Deployment>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/deployments`, { method: "POST", body: JSON.stringify({
        serverId: data.get("serverId"), primary: data.get("primary") === "on", port: data.get("port") ? Number(data.get("port")) : undefined,
        protocol: optional(data.get("protocol")), processName: optional(data.get("processName")), contextPath: optional(data.get("contextPath")),
        healthPath: optional(data.get("healthPath")), notes: optional(data.get("notes")),
      }) });
      setDeployments(current => [...current.filter(value => value.id !== deployment.id).map(value => deployment.primary ? { ...value, primary: false } : value), deployment]);
      form.reset(); setNotice("Server linked to the environment.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function issueKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedEnvironment) return; clearMessages(); setSaving(true);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const expires = optional(data.get("expiresAt"));
      const issued = await apiFetch<{ key: ApiKey; secret: string }>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/keys`, { method: "POST", body: JSON.stringify({
        name: data.get("name"), purpose: optional(data.get("purpose")), responsible: optional(data.get("responsible")),
        scopes: ["EVENTS_WRITE"], expiresAt: expires ? new Date(expires).toISOString() : undefined,
      }) });
      setKeys(current => [issued.key, ...current]); setIssuedSecret(issued.secret); setCopied(false); form.reset();
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function regenerateKey(key: ApiKey) {
    if (!selectedEnvironment || !await confirmAction({ title: "Regenerate integration key?", description: `The key ${key.name} will cease to function immediately and the new secret will be displayed only once.`, confirmLabel: "Regenerate Key", tone: "warning" })) return;
    clearMessages();
    try { const issued = await apiFetch<{ key: ApiKey; secret: string }>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/keys/${key.id}/regenerate`, { method: "POST" }); setKeys(current => current.map(value => value.id === key.id ? issued.key : value)); setIssuedSecret(issued.secret); setCopied(false); }
    catch (reason) { showError(reason); }
  }
  async function revokeKey(key: ApiKey) {
    if (!selectedEnvironment || !await confirmAction({ title: "Revoke integration key?", description: `The key ${key.name} will no longer authenticate new uploads. The associated history will be preserved.`, confirmLabel: "Revoke key", tone: "danger" })) return;
    clearMessages();
    try { await apiFetch<void>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/keys/${key.id}`, { method: "DELETE" }); setKeys(current => current.map(value => value.id === key.id ? { ...value, revokedAt: new Date().toISOString() } : value)); }
    catch (reason) { showError(reason); }
  }
  async function copySecret() { try { await navigator.clipboard.writeText(issuedSecret); setCopied(true); } catch { setError("Could not copy automatically. Select the value and copy it manually."); } }
  async function archiveSystem() {
    if (!system || !await confirmAction({ title: "Remove system from inventory?", description: `${system.name} will leave the inventory active. Environments and history remain preserved for auditing.`, confirmLabel: "Remove System", tone: "danger" })) return;
    clearMessages();
    try { await apiFetch<void>(`/api/v1/orgs/${slug}/systems/${systemId}`, { method: "DELETE" }); router.push(`/org/${slug}/systems`); }
    catch (reason) { showError(reason); }
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <Link className="back-link" href={`/org/${slug}/systems${inventorySuffix(search)}`}><ArrowLeft size={16} /> Back to systems</Link>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="success-message" aria-live="polite"><Check size={16} /> {notice}</p>}
    {!system && !error && <div className="loading-state"><span /> Loading system…</div>}
    {system && <>
      <header className="page-header detail-page-header system-detail-header"><div className="system-detail-identity"><div className="system-detail-title"><h1>{system.name}</h1><span className={`system-inventory-state ${system.status.toLowerCase()}`}>{system.status === "ACTIVE" ? "Active registration" : "Archived"}</span><span className={`system-criticality ${system.criticality.toLowerCase()}`}>Criticality {criticalityLabels[system.criticality].toLocaleLowerCase("en-US")}</span></div><p>{kindLabels[system.kind]} · {environmentCount(system.environments.length)}{system.ownerTeam ? ` · ${system.ownerTeam}` : ""}</p></div><div className="header-actions">{!editingSystem&&<InvestigateLink slug={slug} systemId={system.id}/>}{tab === "overview" && canEdit && <button className="secondary-button" onClick={() => setEditingSystem(value => !value)}>{editingSystem ? "Cancel editing" : <><Pencil size={16}/> Edit System</>}</button>}{tab === "overview" && canArchive && <details className="system-action-menu"><summary><MoreHorizontal size={18}/> More actions</summary><div><button type="button" onClick={archiveSystem}><Trash2 size={16}/> Remove from inventory</button></div></details>}</div></header>
      <nav className="detail-tabs" aria-label="System Details"><button className={tab === "overview" ? "active" : ""} aria-current={tab === "overview" ? "page" : undefined} onClick={() => setTab("overview")}>Overview</button><button className={tab === "environments" ? "active" : ""} aria-current={tab === "environments" ? "page" : undefined} onClick={() => setTab("environments")}>Environments</button><button className={tab === "integration" ? "active" : ""} aria-current={tab === "integration" ? "page" : undefined} onClick={() => selectedEnvironment ? selectEnvironment(selectedEnvironment, "integration") : setTab("integration")}>Integrations and keys</button></nav>

      {tab === "overview" && (editingSystem ? <SystemEditForm system={system} saving={saving} onSubmit={updateSystem} /> : <SystemOverview system={system} slug={slug} systemId={systemId} />)}

      {tab === "environments" && <>
        <div className="section-heading"><div><h2>Environments</h2><p>The server connection is optional.</p></div>{canEdit && <button className="secondary-button" onClick={() => setShowEnvironmentForm(value => !value)}><Plus size={16} /> Add Environment</button>}</div>
        {showEnvironmentForm && <EnvironmentCreateForm saving={saving} onSubmit={createEnvironment} />}
        <div className="environment-directory">{system.environments.map(environment => <button className={selectedEnvironment?.id === environment.id ? "environment-entry active" : "environment-entry"} onClick={() => selectEnvironment(environment)} key={environment.id}><span><strong>{environment.name}</strong><small>{environmentLabels[environment.type]}{environment.baseUrl ? ` · ${environment.baseUrl}` : ""}</small></span><span>{environment.enabled ? "Active" : "Disabled"}</span><strong>Configure</strong></button>)}</div>
        {!selectedEnvironment && <div className="selection-empty"><Link2 /><p>Select an environment to edit its links.</p></div>}
        {selectedEnvironment && <div className="environment-workspace"><EnvironmentEditForm environment={selectedEnvironment} saving={saving} canEdit={Boolean(canEdit)} onSubmit={updateEnvironment} /><InfrastructurePanel slug={slug} environment={selectedEnvironment} servers={servers} deployments={deployments} canEdit={Boolean(canEdit)} saving={saving} onSubmit={deployServer} /></div>}
      </>}

      {tab === "integration" && <>
        <div className="section-heading"><div><h2>Integrations and keys</h2><p>Choose an environment before issuing or administering credentials.</p></div></div>
        <div className="environment-picker" role="list">{system.environments.map(environment => <button className={selectedEnvironment?.id === environment.id ? "active" : ""} onClick={() => selectEnvironment(environment, "integration")} key={environment.id}><span><strong>{environment.name}</strong><small>{environmentLabels[environment.type]}</small></span><KeyRound /></button>)}</div>
        {!selectedEnvironment && <div className="selection-empty"><KeyRound /><p>Select the environment that will receive the integration.</p></div>}
        {selectedEnvironment && !canManageKeys && <p className="form-error">Only administrators can view or generate keys.</p>}
        {selectedEnvironment && canManageKeys && <KeyPanel environment={selectedEnvironment} keys={keys} issuedSecret={issuedSecret} copied={copied} saving={saving} onIssue={issueKey} onCopy={copySecret} onRegenerate={regenerateKey} onRevoke={revokeKey} />}
      </>}
    </>}
  </AppShell>;
}

function environmentPayload(data: FormData, includeEnabled: boolean) { return { name: data.get("name"), type: data.get("type"), ...(includeEnabled ? { enabled: data.get("enabled") === "on" } : {}), baseUrl: optional(data.get("baseUrl")), region: optional(data.get("region")), timezone: optional(data.get("timezone")), expectedAvailability: data.get("expectedAvailability") ? Number(data.get("expectedAvailability")) : undefined, notes: optional(data.get("notes")) }; }
function SystemOverview({ system, slug, systemId }: { system: SystemItem; slug: string; systemId: string }) { return <><SystemOperationalOverview slug={slug} systemId={systemId}/><SystemOperationalSources slug={slug} systemId={systemId} environments={system.environments}/><details className="system-profile-disclosure"><summary><span><strong>System information</strong><small>Responsibility, technology and references</small></span><span className="system-profile-summary">{kindLabels[system.kind]} · {criticalityLabels[system.criticality]} · {environmentCount(system.environments.length)}</span><ChevronDown/></summary><div className="system-profile-content"><dl className="metadata-grid"><Meta label="Description" value={system.description} /><Meta label="Responsible team" value={system.ownerTeam} /><Meta label="Runtime" value={system.runtime} /><Meta label="Ports" value={formatServicePorts(system.servicePorts)} /><Meta label="Identifier" value={`/${system.slug}`} /><Meta label="Repository" value={system.repositoryUrl} link /><Meta label="Service URL" value={system.serviceUrl} link /><Meta label="Tags" value={system.tags.join(", ")} /></dl></div></details></>; }
function SystemEditForm({ system, saving, onSubmit }: { system: SystemItem; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="guided-form" onSubmit={onSubmit}><section className="form-section"><div className="form-grid two-columns"><Field label="Name"><input name="name" required maxLength={160} defaultValue={system.name} /></Field><Field label="Type"><select name="kind" defaultValue={system.kind}>{Object.entries(kindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="Criticality" help="Operational impact of unavailability."><select name="criticality" defaultValue={system.criticality}>{Object.entries(criticalityLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="Responsible team" help="Team, person or area that maintains the system."><input name="ownerTeam" maxLength={160} defaultValue={system.ownerTeam ?? ""} /></Field><Field label="Runtime" help="Technology and main version."><input name="runtime" maxLength={160} defaultValue={system.runtime ?? ""} /></Field><Field label="Repository" help="Source URL."><input name="repositoryUrl" type="url" maxLength={500} defaultValue={system.repositoryUrl ?? ""} /></Field><Field label="Service URL" help="Main address of the application."><input name="serviceUrl" type="url" maxLength={500} defaultValue={system.serviceUrl ?? ""} /></Field><Field label="Tags" help="Separate by commas."><input name="tags" defaultValue={system.tags.join(", ")} /></Field><Field label="Description" wide><textarea name="description" maxLength={1000} rows={4} defaultValue={system.description ?? ""} /></Field></div></section><div className="wizard-actions"><button className="primary-button" disabled={saving}><Save size={16} /> {saving ? "Saving…" : "Save Changes"}</button></div></form>; }
function EnvironmentCreateForm({ saving, onSubmit }: { saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="form-section compact-creation" onSubmit={onSubmit}><div className="form-grid two-columns"><Field label="Name" help="Choose a name such as Staging."><input name="name" required maxLength={120} /></Field><EnvironmentTypeField /><EnvironmentMetadataFields /></div><div className="wizard-actions"><button className="primary-button" disabled={saving}>{saving ? "Adding…" : "Add Environment"}</button></div></form>; }
function EnvironmentEditForm({ environment, saving, canEdit, onSubmit }: { environment: EnvironmentItem; saving: boolean; canEdit: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="form-section" onSubmit={onSubmit}><div className="form-section-heading"><Link2 /><div><h2>Environment settings</h2></div></div><div className="form-grid two-columns"><Field label="Name"><input name="name" required maxLength={120} defaultValue={environment.name} disabled={!canEdit} /></Field><EnvironmentTypeField value={environment.type} disabled={!canEdit} /><EnvironmentMetadataFields environment={environment} disabled={!canEdit} /><label className="checkbox-field wide-field"><input type="checkbox" name="enabled" defaultChecked={environment.enabled} disabled={!canEdit} /> Enabled environment for integrations and links</label></div>{canEdit && <div className="wizard-actions"><button className="secondary-button" disabled={saving}><Save size={16} /> Save Environment</button></div>}</form>; }
function InfrastructurePanel({ slug, servers, deployments, canEdit, saving, onSubmit }: { slug: string; environment: EnvironmentItem; servers: ServerItem[]; deployments: Deployment[]; canEdit: boolean; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { const [selectedServer, setSelectedServer] = useState(""); return <section className="form-section"><div className="form-section-heading"><Server /><div><h2>Infrastructure</h2><p>A server can be marked as main.</p></div></div><div className="deployment-list">{deployments.map(value => <div className="deployment-detail" key={value.id}><span><strong>{value.serverName}</strong><small>{[value.protocol, value.port, value.processName].filter(Boolean).join(" · ") || "No execution details"}</small></span>{value.primary && <span className="status-label active">Primary</span>}</div>)}{!deployments.length && <p className="list-placeholder">No linked server.</p>}</div>{canEdit && servers.length > 0 && <form className="subform" onSubmit={onSubmit}><div className="form-grid two-columns"><RemoteInventorySelect<ServerItem> slug={slug} resource="servers" label="Server" name="serverId" value={selectedServer} required initialOptions={servers.filter(value => value.status === "ACTIVE")} onSelect={setSelectedServer}/><Field label="Protocol" help="Protocol used by the process, if applicable."><select name="protocol" defaultValue=""><option value="">Not specified</option><option>HTTP</option><option>HTTPS</option><option>TCP</option><option>OTHER</option></select></Field><Field label="Port" help="Listening port from 1 to 65535."><input name="port" type="number" min="1" max="65535" /></Field><Field label="Process or service" help="Example: orders-api.service."><input name="processName" maxLength={160} /></Field><Field label="Base Path" help="Application prefix. Example: /api."><input name="contextPath" maxLength={255} /></Field><Field label="Health check URL" help="Reference path. Verification is configured in HTTP Monitors."><input name="healthPath" maxLength={500} placeholder="/actuator/health" /></Field><Field label="Remarks" wide><textarea name="notes" rows={3} maxLength={1000} /></Field><label className="checkbox-field wide-field"><input type="checkbox" name="primary" defaultChecked={!deployments.length} /> Main server of this environment</label></div><button className="secondary-button" disabled={saving}>Link Server</button></form>}{canEdit && !servers.length && <p className="phase-hint">No server available. Register a server in the inventory or keep this environment unbound.</p>}</section>; }
function KeyPanel({ environment, keys, issuedSecret, copied, saving, onIssue, onCopy, onRegenerate, onRevoke }: { environment: EnvironmentItem; keys: ApiKey[]; issuedSecret: string; copied: boolean; saving: boolean; onIssue: (event: FormEvent<HTMLFormElement>) => void; onCopy: () => void; onRegenerate: (key: ApiKey) => void; onRevoke: (key: ApiKey) => void }) { return <section className="key-panel"><div className="section-heading"><div><h2>Keys of {environment.name}</h2><p>The complete secret appears only in creation or regeneration.</p></div></div>{issuedSecret && <div className="secret-once"><div><strong>Copy now</strong><p>This value will only be shown once.</p></div><code>{issuedSecret}</code><button type="button" className="secondary-button" onClick={onCopy}>{copied ? <Check /> : <Clipboard />}{copied ? "Copied" : "Copy"}</button></div>}<form className="form-section subform" onSubmit={onIssue}><div className="form-grid two-columns"><Field label="Key name" help="Identify the client who will use the credentials."><input name="name" required maxLength={120} placeholder="Order API · Production" /></Field><Field label="Owner"><input name="responsible" maxLength={160} placeholder="Commerce Team" /></Field><Field label="Purpose" wide><textarea name="purpose" maxLength={500} rows={3} /></Field><Field label="Expiration" help="Optional. Prefer a known rotation date."><input name="expiresAt" type="datetime-local" /></Field><label className="permission-field"><span>Permission</span><span><input type="checkbox" checked readOnly /> <strong>Send events</strong></span><small>Allows you to send operational events to this environment.</small></label></div><button className="primary-button" disabled={saving}><KeyRound size={16} /> {saving ? "Generating…" : "Generate Key"}</button></form><div className="key-list">{keys.map(key => <div className="key-row" key={key.id}><span><strong>{key.name}</strong><small>{key.purpose || "No purpose specified"} · <code>{key.prefix}…</code></small></span><span className={key.revokedAt ? "status-label suspended" : "status-label active"}>{key.revokedAt ? "Revoked" : "Active"}</span><button type="button" className="icon-button" disabled={Boolean(key.revokedAt)} onClick={() => onRegenerate(key)} aria-label={`Regenerate Key ${key.name}`}><RotateCw /></button><button type="button" className="icon-button danger" disabled={Boolean(key.revokedAt)} onClick={() => onRevoke(key)} aria-label={`Revoke key ${key.name}`}><Trash2 /></button></div>)}</div></section>; }
function EnvironmentTypeField({ value = "STAGING", disabled }: { value?: EnvironmentItem["type"]; disabled?: boolean }) { return <Field label="Type"><select name="type" defaultValue={value} disabled={disabled}>{Object.entries(environmentLabels).map(([option, label]) => <option value={option} key={option}>{label}</option>)}</select></Field>; }
function EnvironmentMetadataFields({ environment, disabled }: { environment?: EnvironmentItem; disabled?: boolean }) { return <><Field label="Base URL"><input name="baseUrl" type="url" maxLength={500} defaultValue={environment?.baseUrl ?? ""} disabled={disabled} /></Field><Field label="Region"><input name="region" maxLength={120} defaultValue={environment?.region ?? ""} disabled={disabled} /></Field><Field label="Time zone" help="IANA ID used in the operation."><input name="timezone" maxLength={80} defaultValue={environment?.timezone ?? "America/Sao_Paulo"} disabled={disabled} /></Field><Field label="Expected availability (%)" help="Target only. Actual availability comes from monitoring."><input name="expectedAvailability" type="number" min="0" max="100" step="0.01" defaultValue={environment?.expectedAvailability ?? ""} disabled={disabled} /></Field><Field label="Remarks" wide><textarea name="notes" maxLength={1000} rows={3} defaultValue={environment?.notes ?? ""} disabled={disabled} /></Field></>; }
function Field({ label, help, wide, children }: { label: string; help?: string; wide?: boolean; children: React.ReactNode }) { return <label className={wide ? "wide-field" : ""}><span>{label}</span>{children}{help && <small>{help}</small>}</label>; }
function Meta({ label, value, link }: { label: string; value?: string; link?: boolean }) { return <div><dt>{label}</dt><dd>{value ? link ? <a href={value} target="_blank" rel="noreferrer">{value}</a> : value : "Not specified"}</dd></div>; }
function environmentCount(value: number) { return `${value} ${value === 1 ? "environment" : "environments"}`; }
