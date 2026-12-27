"use client";

import { InvestigateLink } from "@/components/investigate-link";
import { Activity, ArrowLeft, Check, Cpu, HardDrive, IdCard, MemoryStick, Pencil, RefreshCw, Save, Server, Trash2, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ChartInspector } from "@/components/chart-inspector";
import { inventorySuffix } from "@/lib/inventory-query";
import { serverObservation, serviceExceptions } from "@/lib/server-observation";
import { useOperationalRead } from "@/lib/use-operational-read";
import type { Incident } from "@/lib/operations";
import { AppShell } from "@/components/app-shell";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { apiFetch } from "@/lib/api";
import { monitoringMethodLabels, optional, parseTags, ServerItem, serverStatusLabels, serverTypeLabels, TenantRole } from "@/lib/inventory";

type Tenant = { role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };
type MetricPeriod = "24h" | "7d" | "30d";
type MetricPoint = { timestamp: string; cpuUsagePercent?: number; memoryUsagePercent?: number; diskUsagePercent?: number; loadAverage1m?: number; uptimeSeconds: number; sampleCount: number };
type MetricHistory = { period: MetricPeriod; from: string; to: string; bucketSeconds: number; points: MetricPoint[] };

export default function ServerDetailPage() {
  const { slug, serverId } = useParams<{ slug: string; serverId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const confirmAction = useConfirmDialog();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [server, setServer] = useState<ServerItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(search.get("created") ? "Servidor cadastrado. Complete ou revise os dados operacionais abaixo." : "");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([apiFetch<Tenant>(`/api/v1/orgs/${slug}`), apiFetch<Me>("/api/v1/me"), apiFetch<ServerItem>(`/api/v1/orgs/${slug}/servers/${serverId}`)])
      .then(([organization, profile, value]) => { if (active) { setTenant(organization); setMe(profile); setServer(value); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Servidor não encontrado."); });
    return () => { active = false; };
  }, [slug, serverId]);
  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";
  const canArchive = tenant?.role === "ADMIN";
  const refreshPending = Boolean(server?.telemetryRefreshRequestedAt &&
    (!server.telemetryCollectedAt || new Date(server.telemetryRefreshRequestedAt) > new Date(server.telemetryCollectedAt)));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!server) return; setSaving(true); setError(""); setNotice("");
    const data = new FormData(event.currentTarget);
    try {
      const updated = await apiFetch<ServerItem>(`/api/v1/orgs/${slug}/servers/${serverId}`, { method: "PUT", body: JSON.stringify({
        name: data.get("name"), hostname: optional(data.get("hostname")), ipAddress: optional(data.get("ipAddress")),
        serverType: data.get("serverType"), operatingSystem: optional(data.get("operatingSystem")),
        operatingSystemVersion: optional(data.get("operatingSystemVersion")), provider: optional(data.get("provider")),
        region: optional(data.get("region")), timezone: optional(data.get("timezone")), purpose: optional(data.get("purpose")),
        monitoringMethod: data.get("monitoringMethod"), tags: parseTags(data.get("tags")), status: data.get("status"),
      }) });
      setServer(updated); setEditing(false); setNotice("Dados do servidor atualizados.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível atualizar o servidor."); }
    finally { setSaving(false); }
  }

  async function requestRefresh() {
    if (!server) return;
    setRefreshing(true); setError(""); setNotice("");
    try {
      const updated = await apiFetch<ServerItem>(`/api/v1/orgs/${slug}/servers/${serverId}/telemetry/refresh`, { method: "POST" });
      setServer(updated); setNotice("Atualização solicitada. O agente verificará a solicitação em até um minuto.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível solicitar a atualização."); }
    finally { setRefreshing(false); }
  }
  async function archiveServer() {
    if (!server || !await confirmAction({ title: "Remover servidor do inventário?", description: `${server.name} deixará o inventário ativo. Telemetria e histórico permanecem preservados para auditoria.`, confirmLabel: "Remover servidor", tone: "danger" })) return;
    setError(""); setNotice("");
    try { await apiFetch<void>(`/api/v1/orgs/${slug}/servers/${serverId}`, { method: "DELETE" }); router.push(`/org/${slug}/servers`); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível remover o servidor."); }
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <Link className="back-link" href={`/org/${slug}/servers${inventorySuffix(search)}`}><ArrowLeft size={16} /> Voltar para servidores</Link>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="success-message" aria-live="polite"><Check size={16} /> {notice}</p>}
    {!server && !error && <div className="loading-state"><span /> Carregando servidor…</div>}
    {server && <>
      <header className="page-header detail-page-header server-heading"><h1>{server.name}</h1>
        {!editing&&<InvestigateLink slug={slug} serverId={server.id} focus={server.id}/>}
        {editing && <button className="secondary-button" onClick={() => setEditing(false)}>Cancelar edição</button>}
      </header>
      {!editing && <ServerCondition server={server} slug={slug}/>}
      {editing ? <form className="guided-form" onSubmit={save}><section className="form-section"><div className="form-section-heading"><Server /><div><h2>Dados do servidor</h2><p>O agente atualiza hostname, IP e versão a cada coleta.</p></div></div><div className="form-grid two-columns">
        <Field label="Nome de exibição"><input name="name" required maxLength={160} defaultValue={server.name} /></Field>
        <Field label="Tipo"><select name="serverType" defaultValue={server.serverType}>{Object.entries(serverTypeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
        <Field label="Hostname"><input name="hostname" maxLength={255} pattern="[A-Za-z0-9][A-Za-z0-9._-]*" defaultValue={server.hostname ?? ""} /></Field>
        <Field label="Endereço IP" help="IPv4 ou IPv6 atual."><input name="ipAddress" maxLength={64} pattern="[0-9A-Fa-f:.]{2,64}" defaultValue={server.ipAddress ?? ""} /></Field>
        <Field label="Sistema operacional"><input name="operatingSystem" maxLength={160} defaultValue={server.operatingSystem ?? ""} /></Field>
        <Field label="Versão"><input name="operatingSystemVersion" maxLength={80} defaultValue={server.operatingSystemVersion ?? ""} /></Field>
        <Field label="Provedor ou datacenter"><input name="provider" maxLength={120} defaultValue={server.provider ?? ""} /></Field>
        <Field label="Região"><input name="region" maxLength={120} defaultValue={server.region ?? ""} /></Field>
        <Field label="Fuso horário" help="Identificador IANA usado pela máquina."><input name="timezone" maxLength={80} defaultValue={server.timezone ?? ""} /></Field>
        <Field label="Método de monitoramento" help="Selecione como este servidor envia suas métricas."><select name="monitoringMethod" defaultValue={server.monitoringMethod}>{Object.entries(monitoringMethodLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
        <Field label="Situação" help="Desativar impede novos vínculos operacionais."><select name="status" defaultValue={server.status}><option value="ACTIVE">Ativo</option><option value="DISABLED">Desativado</option></select></Field>
        <Field label="Tags" help="Separe por vírgulas."><input name="tags" defaultValue={server.tags.join(", ")} /></Field>
        <Field label="Finalidade" wide><textarea name="purpose" maxLength={500} rows={3} defaultValue={server.purpose ?? ""} /></Field>
      </div></section><div className="wizard-actions"><button className="primary-button" disabled={saving}><Save size={16} /> {saving ? "Salvando…" : "Salvar alterações"}</button></div></form> : <div className="server-detail-workspace">
        <div className="server-operational-panel">{server.telemetryCollectedAt ? <Telemetry slug={slug} server={server} canRefresh={canEdit} refreshing={refreshing} refreshPending={refreshPending} onRefresh={requestRefresh} /> :
          <section className="phase-notice"><Cpu /><div><strong>{server.agentId ? "Aguardando primeira coleta" : "Agente ainda não configurado"}</strong><p>{server.agentId ? "O agente enviará os dados ao iniciar o serviço." : "Instale o agente para acompanhar recursos e serviços deste servidor."}</p></div></section>}</div>
        <Identification server={server}>
          {canEdit && <button className="secondary-button" onClick={() => { setEditing(true); window.scrollTo({top:0}); }}><Pencil size={16}/>Editar servidor</button>}
          {canArchive && <details className="resource-actions"><summary>Mais ações</summary><button className="danger-button" onClick={archiveServer}><Trash2 size={16}/> Remover do inventário</button></details>}
        </Identification>
      </div>}
    </>}
  </AppShell>;
}

function Field({ label, help, wide, children }: { label: string; help?: string; wide?: boolean; children: React.ReactNode }) { return <label className={wide ? "wide-field" : ""}><span>{label}</span>{children}{help && <small>{help}</small>}</label>; }
function Meta({ label, value }: { label: string; value?: string }) { return <div><dt>{label}</dt><dd>{value || "Não informado"}</dd></div>; }

function ServerCondition({ server, slug }: { server: ServerItem; slug: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(()=>tick(value=>value+1),60000);
    return () => window.clearInterval(id);
  }, []);
  const sample = serverObservation(server), failures = serviceExceptions(server);
  const disks = (server.disks ?? []).filter(disk => disk.totalInodes != null && disk.totalInodes > 0 && disk.freeInodes != null)
    .sort((a,b) => a.freeInodes! / a.totalInodes! - b.freeInodes! / b.totalInodes!);
  const incidentRead = useOperationalRead<{ content: Incident[]; totalElements: number }>(`/api/v1/orgs/${slug}/servers/${server.id}/active-incidents`);
  return <section className="server-condition" aria-label="Condição do servidor">
    <div className="sample-heading" data-tone={sample.tone}><Activity/><strong>{sample.label}</strong><small>{sample.detail}</small></div>
    {failures.map(service => <a className="service-exception" key={service.name} href={`#service-${encodeURIComponent(service.name)}`}>
      <strong>{service.name}</strong><span>{service.label}</span><span>Ver serviço ↓</span></a>)}
    {!!incidentRead.data?.content.length && <div className="server-incidents"><b>Incidentes nos ambientes deste servidor</b>{incidentRead.data.content.map(item =>
      <Link key={item.id} href={`/org/${slug}/operations?tab=incidents&incident=${item.id}`}>{item.title} →</Link>)}
        {incidentRead.data.totalElements > incidentRead.data.content.length && <Link href={`/org/${slug}/operations?tab=incidents`}>Ver fila completa</Link>}</div>}
    {incidentRead.error && <button className="text-action" onClick={incidentRead.retry}>Incidentes indisponíveis · Tentar novamente</button>}
    {disks[0] && <div className="inode-reading"><HardDrive/><span>Inodes livres em <b>{disks[0].mountPoint}</b></span>
      <strong>{formatPercent(100 * disks[0].freeInodes! / disks[0].totalInodes!)}</strong><small>{disks[0].freeInodes!.toLocaleString("pt-BR")} livres de {disks[0].totalInodes!.toLocaleString("pt-BR")}</small></div>}
  </section>;
}

function Identification({ server, children }: { server: ServerItem; children: React.ReactNode }) {
  return <aside id="server-identification" className="server-identification" aria-label="Identificação do servidor"><div className="server-panel-heading"><IdCard /><div><h2>Identificação</h2></div></div><dl><Meta label="Cadastro" value={serverStatusLabels[server.status]}/><Meta label="Finalidade" value={server.purpose}/><Meta label="Tipo" value={serverTypeLabels[server.serverType]}/><Meta label="Monitoramento" value={monitoringMethodLabels[server.monitoringMethod]}/><Meta label="Hostname" value={server.hostname} /><Meta label="Endereço IP" value={server.ipAddress} /><Meta label="Sistema operacional" value={[server.operatingSystem, server.operatingSystemVersion].filter(Boolean).join(" ")} /><div className="identity-pair"><dt>Provedor</dt><dd>{server.provider || "Não informado"}</dd><dt>Região</dt><dd>{server.region || "Não informado"}</dd></div><Meta label="Fuso horário" value={server.timezone} /></dl><div className="header-actions">{children}</div></aside>;
}

function Telemetry({ slug, server, canRefresh, refreshing, refreshPending, onRefresh }: { slug: string; server: ServerItem; canRefresh: boolean; refreshing: boolean; refreshPending: boolean; onRefresh: () => void }) {
  const memoryUsed = usagePercent(server.memoryTotalBytes, server.memoryAvailableBytes);
  const diskUsed = usagePercent(server.diskTotalBytes, server.diskAvailableBytes);
  const [period, setPeriod] = useState<MetricPeriod>("7d");
  const [history, setHistory] = useState<MetricHistory | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    apiFetch<MetricHistory>(`/api/v1/orgs/${slug}/servers/${server.id}/metrics?period=${period}`)
      .then(value => { if (active) setHistory(value); })
      .catch(reason => { if (active) setHistoryError(reason instanceof Error ? reason.message : "Não foi possível carregar o histórico."); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [slug, server.id, period, historyAttempt]);
  function selectPeriod(value: MetricPeriod) {
    if (value === period) return;
    setHistory(null); setHistoryError(""); setHistoryLoading(true); setPeriod(value);
  }
  function retryHistory() {
    setHistory(null); setHistoryError(""); setHistoryLoading(true);
    setHistoryAttempt(value => value + 1);
  }
  return <section id="server-resources" className="telemetry-section">
    <div className="section-heading telemetry-heading"><div className="telemetry-title"><Activity /><div><h2>Recursos na última coleta</h2></div></div>{canRefresh && <button className="secondary-button" onClick={onRefresh} disabled={refreshing || refreshPending}><RefreshCw size={16} className={refreshing ? "spin" : ""} /> {refreshPending ? "Atualização solicitada" : refreshing ? "Solicitando…" : "Atualizar agora"}</button>}</div>
    <div className="telemetry-strip" aria-label="Métricas atuais do servidor">
      <TelemetryMetric icon={Activity} label="CPU em uso" value={formatPercent(server.cpuUsagePercent)} detail={`Carga 1 min: ${formatNumber(server.loadAverage1m)}`} percent={server.cpuUsagePercent} />
      <TelemetryMetric icon={MemoryStick} label="Memória em uso" value={formatPercent(memoryUsed)} detail={`${formatBytes(server.memoryAvailableBytes)} livres de ${formatBytes(server.memoryTotalBytes)}`} percent={memoryUsed} />
      <TelemetryMetric icon={HardDrive} label="Disco em uso (/)" value={formatPercent(diskUsed)} detail={`${formatBytes(server.diskAvailableBytes)} livres de ${formatBytes(server.diskTotalBytes)}`} percent={diskUsed} />
      <TelemetryMetric icon={Cpu} label="Tempo ligado" value={formatDuration(server.uptimeSeconds)} detail={`Carga 5/15 min: ${formatNumber(server.loadAverage5m)} / ${formatNumber(server.loadAverage15m)}`} />
    </div>
    <nav className="server-section-nav" aria-label="Seções do servidor"><a href="#server-history">Histórico</a><a href="#server-details">Discos e serviços</a><a href="#server-identification">Identificação</a></nav>
    <section id="server-history" className="metric-history" aria-labelledby="metric-history-title">
      <div className="metric-history-heading"><div><TrendingUp /><span><h3 id="metric-history-title">Evolução dos recursos</h3>{history && !historyLoading && !historyError && <p>{formatDate(history.from)} – {formatDate(history.to)}</p>}</span></div><div className="metric-period-control" role="group" aria-label="Período do histórico">{(["24h", "7d", "30d"] as MetricPeriod[]).map(value => <button type="button" key={value} className={period === value ? "active" : ""} aria-pressed={period === value} onClick={() => selectPeriod(value)}>{periodLabel(value)}</button>)}</div></div>
      {historyLoading && <div className="metric-history-state" aria-live="polite"><div className="loading-state"><span /> Carregando evolução…</div></div>}
      {!historyLoading && historyError && <div className="metric-history-state error" role="alert"><strong>Histórico indisponível</strong><p>{historyError}</p><button type="button" className="secondary-button" onClick={retryHistory}>Tentar novamente</button></div>}
      {!historyLoading && !historyError && history && history.points.length === 0 && <div className="metric-history-state"><strong>Ainda não há histórico neste período</strong><p>Selecione outro período ou aguarde a próxima coleta.</p></div>}
      {!historyLoading && !historyError && history && history.points.length > 0 && <MetricHistoryChart history={history} />}
    </section>
    <div id="server-details" className="telemetry-details">
      <div><h3>Discos</h3>{server.disks.length ? <div className="telemetry-list">{server.disks.map(disk => <div className="telemetry-row" key={`${disk.mountPoint}-${disk.filesystem}`}><span><strong>{disk.mountPoint}</strong><small>{disk.filesystem}</small>{disk.totalInodes != null && disk.freeInodes != null && disk.totalInodes > 0 && <small>Inodes livres · {formatPercent(100 * disk.freeInodes / disk.totalInodes)} ({disk.freeInodes.toLocaleString("pt-BR")})</small>}</span><span><strong>{formatBytes(disk.availableBytes)} livres</strong><small>de {formatBytes(disk.totalBytes)}</small></span></div>)}</div> : <p className="list-placeholder">Nenhum disco informado.</p>}</div>
      <div><h3>Serviços acompanhados</h3>{server.services.length ? <div className="telemetry-list">{server.services.map(service => <div className="telemetry-row" id={`service-${service.name}`} tabIndex={-1} key={service.name}><span><strong>{service.name}</strong></span><span className={`service-state service-${service.status}`}><i />{serviceStatus(service.status)}</span></div>)}</div> : <p className="list-placeholder">Nenhum serviço configurado no agente.</p>}</div>
    </div>
    <p className="telemetry-footnote">Agente {server.agentVersion || "sem versão"} · recebido pelo Monitor em {formatDate(server.telemetryReceivedAt || server.lastSeenAt || server.telemetryCollectedAt!)}</p>
  </section>;
}

function MetricHistoryChart({ history }: { history: MetricHistory }) {
  const latest = history.points.at(-1)!;
  const samples = history.points.reduce((total, point) => total + point.sampleCount, 0);
  const reboots = history.points.slice(1).reduce((total, point, index) => total + (point.uptimeSeconds < history.points[index].uptimeSeconds ? 1 : 0), 0);
  const series = [
    { key: "cpuUsagePercent" as const, label: "CPU", className: "cpu", value: latest.cpuUsagePercent },
    { key: "memoryUsagePercent" as const, label: "Memória", className: "memory", value: latest.memoryUsagePercent },
    { key: "diskUsagePercent" as const, label: "Disco", className: "disk", value: latest.diskUsagePercent },
  ];
  return <div className="metric-history-plot">
    <div className="metric-chart-legend" aria-label="Últimos valores do período">{series.map(item => <span key={item.key} className={item.className}><i />{item.label}<strong>{formatPercent(item.value)}</strong></span>)}</div>
    <ChartInspector key={history.period} from={history.from} to={history.to} seconds={history.bucketSeconds} columns={series.map(item => item.label)} sampleLabel="Amostras"
      rows={history.points.map(point => ({ timestamp: point.timestamp, samples: point.sampleCount, values: series.map(item => formatPercent(point[item.key])) }))}>
      {({ position, selectPoint }) => <div className="metric-chart-frame">
        <div className="metric-chart-y" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
        <svg onPointerDown={selectPoint} viewBox="0 0 760 190" preserveAspectRatio="none" role="img" aria-labelledby="metric-chart-title metric-chart-description">
          <title id="metric-chart-title">Histórico percentual de CPU, memória e disco</title>
          <desc id="metric-chart-description">{samples} coletas agregadas entre {formatDate(history.from)} e {formatDate(history.to)}.</desc>
          <g className="metric-chart-grid" aria-hidden="true"><line x1="0" x2="760" y1="10" y2="10" /><line x1="0" x2="760" y1="95" y2="95" /><line x1="0" x2="760" y1="180" y2="180" /></g>
          {series.map(item => <g key={item.key}>
            {metricSegments(history, item.key).map((segment, index) => {
              const last = segment[segment.length - 1];
              return <g key={index}><path className={`metric-chart-line ${item.className}`} d={segment.map(([x,y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ")} vectorEffect="non-scaling-stroke"/>
                <circle className={`metric-chart-point ${item.className}`} cx={last[0]} cy={last[1]} r="3.5"/></g>;
            })}
          </g>)}
          <line className="chart-hair" x1={position*760} x2={position*760} y1={8} y2={180}/>
        </svg>
        <div className="metric-chart-x" aria-hidden="true"><span>{formatChartDate(history.from, history.period)}</span><span>{formatChartDate(history.to, history.period)}</span></div>
      </div>}
    </ChartInspector>
    <dl className="metric-history-facts"><div><dt>Coletas no período</dt><dd>{samples}</dd></div><div><dt>Carga mais recente</dt><dd>{formatNumber(latest.loadAverage1m)}</dd></div><div><dt>Reinicializações detectadas</dt><dd>{reboots}</dd></div></dl>
  </div>;
}

function metricSegments(history: MetricHistory, key: "cpuUsagePercent" | "memoryUsagePercent" | "diskUsagePercent") {
  const start = Date.parse(history.from);
  const span = Math.max(1, Date.parse(history.to) - start);
  const segments: number[][][] = [];
  let segment: number[][] = [];
  let previous = -Infinity;
  for (const point of history.points) {
    const value = point[key];
    const time = Date.parse(point.timestamp);
    if (value == null || time - previous > history.bucketSeconds * 1500) segment = [];
    previous = time;
    if (value == null) continue;
    if (!segment.length) segments.push(segment);
    segment.push([Math.max(0, Math.min(1, (time - start) / span)) * 760, metricY(value)]);
  }
  return segments;
}
function metricY(value: number) { return 180 - (Math.min(100, Math.max(0, value)) / 100) * 170; }

function TelemetryMetric({ icon: Icon, label, value, detail, percent }: { icon: typeof Activity; label: string; value: string; detail: string; percent?: number }) { return <div className="telemetry-metric"><span><Icon size={17} />{label}</span><strong>{value}</strong><small>{detail}</small>{percent != null && <div className="metric-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} /></div>}</div>; }
function usagePercent(total?: number, available?: number) { return total && available != null ? ((total - available) / total) * 100 : undefined; }
function formatBytes(value?: number) { if (value == null) return "—"; const units = ["B", "KB", "MB", "GB", "TB"]; let result = value; let unit = 0; while (result >= 1024 && unit < units.length - 1) { result /= 1024; unit++; } return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: unit > 2 ? 1 : 0 }).format(result)} ${units[unit]}`; }
function formatPercent(value?: number) { return value == null ? "—" : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)}%`; }
function formatNumber(value?: number) { return value == null ? "—" : new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
function formatDuration(value?: number) { if (value == null) return "—"; const days = Math.floor(value / 86400); const hours = Math.floor((value % 86400) / 3600); return days ? `${days}d ${hours}h` : `${hours}h ${Math.floor((value % 3600) / 60)}min`; }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function formatChartDate(value: string, period: MetricPeriod) { return new Intl.DateTimeFormat("pt-BR", period === "24h" ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short" }).format(new Date(value)); }
function periodLabel(value: MetricPeriod) { return ({ "24h": "24 horas", "7d": "7 dias", "30d": "30 dias" } as const)[value]; }
function serviceStatus(value: ServerItem["services"][number]["status"]) { return ({ active: "Em execução", inactive: "Parado", failed: "Falhou", activating: "Iniciando", deactivating: "Parando", unknown: "Desconhecido", "not-found": "Não encontrado" } as const)[value]; }
