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
  const [notice, setNotice] = useState(search.get("created") ? "Sistema criado com o ambiente de Produção." : "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Tenant>(`/api/v1/orgs/${slug}`), apiFetch<Me>("/api/v1/me"),
      apiFetch<SystemItem>(`/api/v1/orgs/${slug}/systems/${systemId}`),
      apiFetch<Page<ServerItem>>(`/api/v1/orgs/${slug}/servers?size=20&page=0`),
    ]).then(([organization, profile, value, serverPage]) => {
      if (active) { setTenant(organization); setMe(profile); setSystem(value); setServers(serverPage.content); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Sistema não encontrado."); });
    return () => { active = false; };
  }, [slug, systemId]);

  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";
  const canArchive = tenant?.role === "ADMIN";
  const canManageKeys = tenant?.role === "ADMIN" || me?.platformRole === "PLATFORM_ADMIN";
  function clearMessages() { setError(""); setNotice(""); }
  function showError(reason: unknown) { setError(reason instanceof Error ? reason.message : "Não foi possível concluir a operação."); }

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
      setSystem(updated); setEditingSystem(false); setNotice("Dados do sistema atualizados.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function createEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!system) return; clearMessages(); setSaving(true);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const created = await apiFetch<EnvironmentItem>(`/api/v1/orgs/${slug}/systems/${systemId}/environments`, { method: "POST", body: JSON.stringify(environmentPayload(data, false)) });
      setSystem({ ...system, environments: [...system.environments, created] }); setShowEnvironmentForm(false); form.reset(); setNotice("Ambiente adicionado.");
    } catch (reason) { showError(reason); } finally { setSaving(false); }
  }

  async function updateEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!system || !selectedEnvironment) return; clearMessages(); setSaving(true);
    const data = new FormData(event.currentTarget);
    try {
      const updated = await apiFetch<EnvironmentItem>(`/api/v1/orgs/${slug}/systems/${systemId}/environments/${selectedEnvironment.id}`, { method: "PUT", body: JSON.stringify(environmentPayload(data, true)) });
      setSelectedEnvironment(updated); setSystem({ ...system, environments: system.environments.map(value => value.id === updated.id ? updated : value) }); setNotice("Ambiente atualizado.");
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
      form.reset(); setNotice("Servidor vinculado ao ambiente.");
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
    if (!selectedEnvironment || !await confirmAction({ title: "Regenerar chave de integração?", description: `A chave ${key.name} deixará de funcionar imediatamente e o novo segredo será exibido uma única vez.`, confirmLabel: "Regenerar chave", tone: "warning" })) return;
    clearMessages();
    try { const issued = await apiFetch<{ key: ApiKey; secret: string }>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/keys/${key.id}/regenerate`, { method: "POST" }); setKeys(current => current.map(value => value.id === key.id ? issued.key : value)); setIssuedSecret(issued.secret); setCopied(false); }
    catch (reason) { showError(reason); }
  }
  async function revokeKey(key: ApiKey) {
    if (!selectedEnvironment || !await confirmAction({ title: "Revogar chave de integração?", description: `A chave ${key.name} deixará de autenticar novos envios. O histórico associado será preservado.`, confirmLabel: "Revogar chave", tone: "danger" })) return;
    clearMessages();
    try { await apiFetch<void>(`/api/v1/orgs/${slug}/environments/${selectedEnvironment.id}/keys/${key.id}`, { method: "DELETE" }); setKeys(current => current.map(value => value.id === key.id ? { ...value, revokedAt: new Date().toISOString() } : value)); }
    catch (reason) { showError(reason); }
  }
  async function copySecret() { try { await navigator.clipboard.writeText(issuedSecret); setCopied(true); } catch { setError("Não foi possível copiar automaticamente. Selecione o valor e copie manualmente."); } }
  async function archiveSystem() {
    if (!system || !await confirmAction({ title: "Remover sistema do inventário?", description: `${system.name} deixará o inventário ativo. Ambientes e histórico permanecem preservados para auditoria.`, confirmLabel: "Remover sistema", tone: "danger" })) return;
    clearMessages();
    try { await apiFetch<void>(`/api/v1/orgs/${slug}/systems/${systemId}`, { method: "DELETE" }); router.push(`/org/${slug}/systems`); }
    catch (reason) { showError(reason); }
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <Link className="back-link" href={`/org/${slug}/systems${inventorySuffix(search)}`}><ArrowLeft size={16} /> Voltar para sistemas</Link>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="success-message" aria-live="polite"><Check size={16} /> {notice}</p>}
    {!system && !error && <div className="loading-state"><span /> Carregando sistema…</div>}
    {system && <>
      <header className="page-header detail-page-header system-detail-header"><div className="system-detail-identity"><div className="system-detail-title"><h1>{system.name}</h1><span className={`system-inventory-state ${system.status.toLowerCase()}`}>{system.status === "ACTIVE" ? "Cadastro ativo" : "Cadastro arquivado"}</span><span className={`system-criticality ${system.criticality.toLowerCase()}`}>Criticidade {criticalityLabels[system.criticality].toLocaleLowerCase("pt-BR")}</span></div><p>{kindLabels[system.kind]} · {environmentCount(system.environments.length)}{system.ownerTeam ? ` · ${system.ownerTeam}` : ""}</p></div><div className="header-actions">{!editingSystem&&<InvestigateLink slug={slug} systemId={system.id}/>}{tab === "overview" && canEdit && <button className="secondary-button" onClick={() => setEditingSystem(value => !value)}>{editingSystem ? "Cancelar edição" : <><Pencil size={16}/> Editar sistema</>}</button>}{tab === "overview" && canArchive && <details className="system-action-menu"><summary><MoreHorizontal size={18}/> Mais ações</summary><div><button type="button" onClick={archiveSystem}><Trash2 size={16}/> Remover do inventário</button></div></details>}</div></header>
      <nav className="detail-tabs" aria-label="Detalhes do sistema"><button className={tab === "overview" ? "active" : ""} aria-current={tab === "overview" ? "page" : undefined} onClick={() => setTab("overview")}>Visão geral</button><button className={tab === "environments" ? "active" : ""} aria-current={tab === "environments" ? "page" : undefined} onClick={() => setTab("environments")}>Ambientes</button><button className={tab === "integration" ? "active" : ""} aria-current={tab === "integration" ? "page" : undefined} onClick={() => selectedEnvironment ? selectEnvironment(selectedEnvironment, "integration") : setTab("integration")}>Integrações e chaves</button></nav>

      {tab === "overview" && (editingSystem ? <SystemEditForm system={system} saving={saving} onSubmit={updateSystem} /> : <SystemOverview system={system} slug={slug} systemId={systemId} />)}

      {tab === "environments" && <>
        <div className="section-heading"><div><h2>Ambientes</h2><p>O vínculo com servidor é opcional.</p></div>{canEdit && <button className="secondary-button" onClick={() => setShowEnvironmentForm(value => !value)}><Plus size={16} /> Adicionar ambiente</button>}</div>
        {showEnvironmentForm && <EnvironmentCreateForm saving={saving} onSubmit={createEnvironment} />}
        <div className="environment-directory">{system.environments.map(environment => <button className={selectedEnvironment?.id === environment.id ? "environment-entry active" : "environment-entry"} onClick={() => selectEnvironment(environment)} key={environment.id}><span><strong>{environment.name}</strong><small>{environmentLabels[environment.type]}{environment.baseUrl ? ` · ${environment.baseUrl}` : ""}</small></span><span>{environment.enabled ? "Ativo" : "Desabilitado"}</span><strong>Configurar</strong></button>)}</div>
        {!selectedEnvironment && <div className="selection-empty"><Link2 /><p>Selecione um ambiente para editar seus vínculos.</p></div>}
        {selectedEnvironment && <div className="environment-workspace"><EnvironmentEditForm environment={selectedEnvironment} saving={saving} canEdit={Boolean(canEdit)} onSubmit={updateEnvironment} /><InfrastructurePanel slug={slug} environment={selectedEnvironment} servers={servers} deployments={deployments} canEdit={Boolean(canEdit)} saving={saving} onSubmit={deployServer} /></div>}
      </>}

      {tab === "integration" && <>
        <div className="section-heading"><div><h2>Integrações e chaves</h2><p>Escolha um ambiente antes de emitir ou administrar credenciais.</p></div></div>
        <div className="environment-picker" role="list">{system.environments.map(environment => <button className={selectedEnvironment?.id === environment.id ? "active" : ""} onClick={() => selectEnvironment(environment, "integration")} key={environment.id}><span><strong>{environment.name}</strong><small>{environmentLabels[environment.type]}</small></span><KeyRound /></button>)}</div>
        {!selectedEnvironment && <div className="selection-empty"><KeyRound /><p>Selecione o ambiente que receberá a integração.</p></div>}
        {selectedEnvironment && !canManageKeys && <p className="form-error">Somente administradores podem consultar ou gerar chaves.</p>}
        {selectedEnvironment && canManageKeys && <KeyPanel environment={selectedEnvironment} keys={keys} issuedSecret={issuedSecret} copied={copied} saving={saving} onIssue={issueKey} onCopy={copySecret} onRegenerate={regenerateKey} onRevoke={revokeKey} />}
      </>}
    </>}
  </AppShell>;
}

function environmentPayload(data: FormData, includeEnabled: boolean) { return { name: data.get("name"), type: data.get("type"), ...(includeEnabled ? { enabled: data.get("enabled") === "on" } : {}), baseUrl: optional(data.get("baseUrl")), region: optional(data.get("region")), timezone: optional(data.get("timezone")), expectedAvailability: data.get("expectedAvailability") ? Number(data.get("expectedAvailability")) : undefined, notes: optional(data.get("notes")) }; }
function SystemOverview({ system, slug, systemId }: { system: SystemItem; slug: string; systemId: string }) { return <><SystemOperationalOverview slug={slug} systemId={systemId}/><SystemOperationalSources slug={slug} systemId={systemId} environments={system.environments}/><details className="system-profile-disclosure"><summary><span><strong>Informações do sistema</strong><small>Responsabilidade, tecnologia e referências</small></span><span className="system-profile-summary">{kindLabels[system.kind]} · {criticalityLabels[system.criticality]} · {environmentCount(system.environments.length)}</span><ChevronDown/></summary><div className="system-profile-content"><dl className="metadata-grid"><Meta label="Descrição" value={system.description} /><Meta label="Equipe responsável" value={system.ownerTeam} /><Meta label="Runtime" value={system.runtime} /><Meta label="Portas" value={formatServicePorts(system.servicePorts)} /><Meta label="Identificador" value={`/${system.slug}`} /><Meta label="Repositório" value={system.repositoryUrl} link /><Meta label="URL do serviço" value={system.serviceUrl} link /><Meta label="Tags" value={system.tags.join(", ")} /></dl></div></details></>; }
function SystemEditForm({ system, saving, onSubmit }: { system: SystemItem; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="guided-form" onSubmit={onSubmit}><section className="form-section"><div className="form-grid two-columns"><Field label="Nome"><input name="name" required maxLength={160} defaultValue={system.name} /></Field><Field label="Tipo"><select name="kind" defaultValue={system.kind}>{Object.entries(kindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="Criticidade" help="Impacto operacional de uma indisponibilidade."><select name="criticality" defaultValue={system.criticality}>{Object.entries(criticalityLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="Equipe responsável" help="Equipe, pessoa ou área que mantém o sistema."><input name="ownerTeam" maxLength={160} defaultValue={system.ownerTeam ?? ""} /></Field><Field label="Runtime" help="Tecnologia e versão principal."><input name="runtime" maxLength={160} defaultValue={system.runtime ?? ""} /></Field><Field label="Repositório" help="URL do código-fonte."><input name="repositoryUrl" type="url" maxLength={500} defaultValue={system.repositoryUrl ?? ""} /></Field><Field label="URL do serviço" help="Endereço principal da aplicação."><input name="serviceUrl" type="url" maxLength={500} defaultValue={system.serviceUrl ?? ""} /></Field><Field label="Tags" help="Separe por vírgulas."><input name="tags" defaultValue={system.tags.join(", ")} /></Field><Field label="Descrição" wide><textarea name="description" maxLength={1000} rows={4} defaultValue={system.description ?? ""} /></Field></div></section><div className="wizard-actions"><button className="primary-button" disabled={saving}><Save size={16} /> {saving ? "Salvando…" : "Salvar alterações"}</button></div></form>; }
function EnvironmentCreateForm({ saving, onSubmit }: { saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="form-section compact-creation" onSubmit={onSubmit}><div className="form-grid two-columns"><Field label="Nome" help="Nome livre. Exemplo: Homologação."><input name="name" required maxLength={120} /></Field><EnvironmentTypeField /><EnvironmentMetadataFields /></div><div className="wizard-actions"><button className="primary-button" disabled={saving}>{saving ? "Adicionando…" : "Adicionar ambiente"}</button></div></form>; }
function EnvironmentEditForm({ environment, saving, canEdit, onSubmit }: { environment: EnvironmentItem; saving: boolean; canEdit: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <form className="form-section" onSubmit={onSubmit}><div className="form-section-heading"><Link2 /><div><h2>Configuração do ambiente</h2></div></div><div className="form-grid two-columns"><Field label="Nome"><input name="name" required maxLength={120} defaultValue={environment.name} disabled={!canEdit} /></Field><EnvironmentTypeField value={environment.type} disabled={!canEdit} /><EnvironmentMetadataFields environment={environment} disabled={!canEdit} /><label className="checkbox-field wide-field"><input type="checkbox" name="enabled" defaultChecked={environment.enabled} disabled={!canEdit} /> Ambiente habilitado para integrações e vínculos</label></div>{canEdit && <div className="wizard-actions"><button className="secondary-button" disabled={saving}><Save size={16} /> Salvar ambiente</button></div>}</form>; }
function InfrastructurePanel({ slug, servers, deployments, canEdit, saving, onSubmit }: { slug: string; environment: EnvironmentItem; servers: ServerItem[]; deployments: Deployment[]; canEdit: boolean; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { const [selectedServer, setSelectedServer] = useState(""); return <section className="form-section"><div className="form-section-heading"><Server /><div><h2>Infraestrutura</h2><p>Um servidor pode ser marcado como principal.</p></div></div><div className="deployment-list">{deployments.map(value => <div className="deployment-detail" key={value.id}><span><strong>{value.serverName}</strong><small>{[value.protocol, value.port, value.processName].filter(Boolean).join(" · ") || "Sem detalhes de execução"}</small></span>{value.primary && <span className="status-label active">Principal</span>}</div>)}{!deployments.length && <p className="list-placeholder">Nenhum servidor vinculado.</p>}</div>{canEdit && servers.length > 0 && <form className="subform" onSubmit={onSubmit}><div className="form-grid two-columns"><RemoteInventorySelect<ServerItem> slug={slug} resource="servers" label="Servidor" name="serverId" value={selectedServer} required initialOptions={servers.filter(value => value.status === "ACTIVE")} onSelect={setSelectedServer}/><Field label="Protocolo" help="Protocolo usado pelo processo, se aplicável."><select name="protocol" defaultValue=""><option value="">Não informado</option><option>HTTP</option><option>HTTPS</option><option>TCP</option><option>OTHER</option></select></Field><Field label="Porta" help="Porta de escuta entre 1 e 65535."><input name="port" type="number" min="1" max="65535" /></Field><Field label="Processo ou serviço" help="Exemplo: orders-api.service."><input name="processName" maxLength={160} /></Field><Field label="Caminho base" help="Prefixo da aplicação. Exemplo: /api."><input name="contextPath" maxLength={255} /></Field><Field label="Health check conhecido" help="Caminho de referência. A verificação é configurada em Monitores HTTP."><input name="healthPath" maxLength={500} placeholder="/actuator/health" /></Field><Field label="Observações" wide><textarea name="notes" rows={3} maxLength={1000} /></Field><label className="checkbox-field wide-field"><input type="checkbox" name="primary" defaultChecked={!deployments.length} /> Servidor principal deste ambiente</label></div><button className="secondary-button" disabled={saving}>Vincular servidor</button></form>}{canEdit && !servers.length && <p className="phase-hint">Nenhum servidor disponível. Cadastre um servidor no inventário ou mantenha este ambiente sem vínculo.</p>}</section>; }
function KeyPanel({ environment, keys, issuedSecret, copied, saving, onIssue, onCopy, onRegenerate, onRevoke }: { environment: EnvironmentItem; keys: ApiKey[]; issuedSecret: string; copied: boolean; saving: boolean; onIssue: (event: FormEvent<HTMLFormElement>) => void; onCopy: () => void; onRegenerate: (key: ApiKey) => void; onRevoke: (key: ApiKey) => void }) { return <section className="key-panel"><div className="section-heading"><div><h2>Chaves de {environment.name}</h2><p>O segredo completo aparece somente na criação ou regeneração.</p></div></div>{issuedSecret && <div className="secret-once"><div><strong>Copie agora</strong><p>Este valor não poderá ser consultado novamente.</p></div><code>{issuedSecret}</code><button type="button" className="secondary-button" onClick={onCopy}>{copied ? <Check /> : <Clipboard />}{copied ? "Copiada" : "Copiar"}</button></div>}<form className="form-section subform" onSubmit={onIssue}><div className="form-grid two-columns"><Field label="Nome da chave" help="Identifique o cliente que usará a credencial."><input name="name" required maxLength={120} placeholder="API de Pedidos · Produção" /></Field><Field label="Responsável"><input name="responsible" maxLength={160} placeholder="Equipe Commerce" /></Field><Field label="Finalidade" wide><textarea name="purpose" maxLength={500} rows={3} /></Field><Field label="Expiração" help="Opcional. Prefira uma data de rotação conhecida."><input name="expiresAt" type="datetime-local" /></Field><label className="permission-field"><span>Permissão</span><span><input type="checkbox" checked readOnly /> <strong>Enviar eventos</strong></span><small>Permite enviar eventos operacionais para este ambiente.</small></label></div><button className="primary-button" disabled={saving}><KeyRound size={16} /> {saving ? "Gerando…" : "Gerar chave"}</button></form><div className="key-list">{keys.map(key => <div className="key-row" key={key.id}><span><strong>{key.name}</strong><small>{key.purpose || "Sem finalidade descrita"} · <code>{key.prefix}…</code></small></span><span className={key.revokedAt ? "status-label suspended" : "status-label active"}>{key.revokedAt ? "Revogada" : "Ativa"}</span><button type="button" className="icon-button" disabled={Boolean(key.revokedAt)} onClick={() => onRegenerate(key)} aria-label={`Regenerar chave ${key.name}`}><RotateCw /></button><button type="button" className="icon-button danger" disabled={Boolean(key.revokedAt)} onClick={() => onRevoke(key)} aria-label={`Revogar chave ${key.name}`}><Trash2 /></button></div>)}</div></section>; }
function EnvironmentTypeField({ value = "STAGING", disabled }: { value?: EnvironmentItem["type"]; disabled?: boolean }) { return <Field label="Tipo"><select name="type" defaultValue={value} disabled={disabled}>{Object.entries(environmentLabels).map(([option, label]) => <option value={option} key={option}>{label}</option>)}</select></Field>; }
function EnvironmentMetadataFields({ environment, disabled }: { environment?: EnvironmentItem; disabled?: boolean }) { return <><Field label="URL base"><input name="baseUrl" type="url" maxLength={500} defaultValue={environment?.baseUrl ?? ""} disabled={disabled} /></Field><Field label="Região"><input name="region" maxLength={120} defaultValue={environment?.region ?? ""} disabled={disabled} /></Field><Field label="Fuso horário" help="Identificador IANA usado na operação."><input name="timezone" maxLength={80} defaultValue={environment?.timezone ?? "America/Sao_Paulo"} disabled={disabled} /></Field><Field label="Disponibilidade esperada (%)" help="Meta informativa; não é telemetria real."><input name="expectedAvailability" type="number" min="0" max="100" step="0.01" defaultValue={environment?.expectedAvailability ?? ""} disabled={disabled} /></Field><Field label="Observações" wide><textarea name="notes" maxLength={1000} rows={3} defaultValue={environment?.notes ?? ""} disabled={disabled} /></Field></>; }
function Field({ label, help, wide, children }: { label: string; help?: string; wide?: boolean; children: React.ReactNode }) { return <label className={wide ? "wide-field" : ""}><span>{label}</span>{children}{help && <small>{help}</small>}</label>; }
function Meta({ label, value, link }: { label: string; value?: string; link?: boolean }) { return <div><dt>{label}</dt><dd>{value ? link ? <a href={value} target="_blank" rel="noreferrer">{value}</a> : value : "Não informado"}</dd></div>; }
function environmentCount(value: number) { return `${value} ${value === 1 ? "ambiente" : "ambientes"}`; }
