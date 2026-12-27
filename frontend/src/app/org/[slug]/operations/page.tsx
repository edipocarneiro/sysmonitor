"use client";

import { InvestigateLink } from "@/components/investigate-link";
import { AlertTriangle, BellRing, CheckCircle2, CircleDashed, Clock3, Copy, HeartPulse, Network, Plus, RadioTower, RefreshCw, Siren, X } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReadingClock } from "@/components/live-summary";
import { QueueFilters, QueuePages, clearQueue, readQueue } from "@/components/operation-filters";
import { AppShell } from "@/components/app-shell";
import { AlertsWorkspace, AlertView } from "@/components/alerts-workspace";
import { HeartbeatDetail } from "@/components/heartbeat-detail";
import { RemoteInventorySelect } from "@/components/remote-inventory-select";
import { useOperationalRead } from "@/lib/use-operational-read";
import { apiFetch } from "@/lib/api";
import { SystemItem, TenantRole } from "@/lib/inventory";
import { TenantDashboardSummary, DashboardSummary, HeartbeatMonitor, TcpMonitor, signalCoverageLabels } from "@/lib/monitoring";
import { AlertChannel, AlertRule, Incident, IncidentDetail, Notification, alertSourceLabels } from "@/lib/operations";

type Tab = "incidents" | "tcp" | "heartbeats" | "alerts";
type PageResult<T> = { content: T[]; totalElements: number };
type Tenant = { role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };
type Coverage = DashboardSummary["organizations"][number]["signalCoverage"];

const tabLabels: Record<Tab, string> = { incidents: "Incidentes", tcp: "TCP", heartbeats: "Heartbeats", alerts: "Alertas" };

export default function OperationsPage() {
  const { slug } = useParams<{ slug: string }>();
  return <OperationsWorkspace key={slug} slug={slug}/>;
}

function OperationsWorkspace({ slug }: { slug: string }) {
  const pathname = usePathname();
  const now = useReadingClock();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = parseTab(searchParams.get("tab"));
  const alertView = parseAlertView(searchParams.get("alert"));
  const selectedIncidentId = searchParams.get("incident");
  const selectedHeartbeatId = searchParams.get("heartbeat");
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => setRevision(value => value + 1), []);
  const base = `/api/v1/orgs/${slug}`;
  const tenantRead = useOperationalRead<Tenant>(base, revision);
  const profile = useOperationalRead<Me>("/api/v1/me", revision);
  const query = readQueue(tab,searchParams);
  const page = Number(query.get("page"));
  const selectedTcpId = searchParams.get("tcp");
  const tcpRead = useOperationalRead<PageResult<TcpMonitor>>(tab==="tcp" ? `${base}/monitors/tcp?${query}` : null, revision);
  const heartbeatRead = useOperationalRead<PageResult<HeartbeatMonitor>>(tab==="heartbeats" ? `${base}/monitors/heartbeats?${query}` : null, revision);
  const queue = useOperationalRead<PageResult<Incident>>(tab==="incidents" ? `${base}/incidents?${query}` : null, revision);
  const tcpDetail = useOperationalRead<TcpMonitor>(tab==="tcp" && selectedTcpId && tcpRead.data && !tcpRead.data.content.some(row=>row.id===selectedTcpId)
    ? `${base}/monitors/tcp/${encodeURIComponent(selectedTcpId)}` : null,revision);
  const heartbeatDetail = useOperationalRead<HeartbeatMonitor>(tab==="heartbeats" && selectedHeartbeatId && heartbeatRead.data && !heartbeatRead.data.content.some(row=>row.id===selectedHeartbeatId)
    ? `${base}/monitors/heartbeats/${encodeURIComponent(selectedHeartbeatId)}` : null,revision);
  const channelRead = useOperationalRead<AlertChannel[]>(`${base}/alerts/channels`, revision);
  const ruleRead = useOperationalRead<AlertRule[]>(`${base}/alerts/rules`, revision);
  const recent = useOperationalRead<PageResult<Notification>>(`${base}/alerts/notifications?size=50`, revision);
  const health = useOperationalRead<TenantDashboardSummary>(`${base}/dashboard-summary`, revision);
  const detail = useOperationalRead<IncidentDetail>(tab === "incidents" && selectedIncidentId ? `${base}/incidents/${encodeURIComponent(selectedIncidentId)}` : null, revision);
  const tenant = tenantRead.data, me = profile.data, selected = detail.data;
  const tcp = tcpRead.data?.content ?? [], heartbeats = heartbeatRead.data?.content ?? [];
  const channels = channelRead.data ?? [], rules = ruleRead.data ?? [];
  const organizationHealth = health.data?.organizations.find(item => item.slug === slug);
  const baseCoverage = organizationHealth?.signalCoverage;
  const tcpReady = Boolean(tcpDetail.data || tcp.some(row=>row.id===selectedTcpId));
  useEffect(() => { if (tab === "tcp" && selectedTcpId && tcpReady) document.getElementById(`tcp-${selectedTcpId}`)?.focus(); }, [tab, selectedTcpId, tcpReady]);
  const [systems, setSystems] = useState<SystemItem[]>([]);
  const [closing, setClosing] = useState(false);
  const mutationPending = useRef(false);
  const manualCloseButton = useRef<HTMLButtonElement>(null);
  const timelineHeading = useRef<HTMLHeadingElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<string | null>(null);
  const refreshTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(refreshTimer.current), []);
  const detailId = selected?.incident.id;
  useEffect(() => {
    if (detailId) timelineHeading.current?.focus();
  }, [detailId]);
  useEffect(() => {
    if (!selectedIncidentId && returnTo.current) {
      (document.getElementById(`incident-row-${returnTo.current}`) ?? queueHeading.current)?.focus();
      returnTo.current = null;
    }
  }, [selectedIncidentId]);
  const [token, setToken] = useState<{ value: string; endpoint: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedSystem, setSelectedSystem] = useState("");
  const [testingChannel, setTestingChannel] = useState<string | null>(null);
  const [editingChannel, setEditingChannel] = useState<AlertChannel | null>(null);
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);

  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";
  const canAdmin = tenant?.role === "ADMIN";
  const environments = useMemo(() => systems.find(item => item.id === selectedSystem)?.environments ?? [], [systems, selectedSystem]);
  const coverage: Coverage = baseCoverage ?? { total: 0, fresh: 0, stale: 0, missing: 0, state: "NO_DATA" };
  const activeIncidents = (queue.data?.content ?? []).filter(item => item.status !== "RESOLVED");
  const selectedHeartbeat = heartbeats.find(item => item.id === selectedHeartbeatId) ?? heartbeatDetail.data;
  const openCount = organizationHealth?.openIncidents;
  const missing = health.data?.sourceGroups?.find(group=>group.kind==="HEARTBEAT")?.down;
  const down = health.data?.sourceGroups?.find(group=>group.kind==="TCP")?.down;
  const filtered = ["q","status","severity","systemId"].some(field=>query.has(field));
  const filters = <QueueFilters slug={slug} tab={tab} query={query} key={tab+query.toString()}/>;
  const pending = recent.data?.content.filter(item => item.status === "PENDING" || item.status === "RETRY").length;

  function updateView(nextTab: Tab, nextAlert?: AlertView, incidentId?: string | null) {
    setClosing(false);
    const next = new URLSearchParams(searchParams.toString());
    next.set("tab", nextTab);
    if (nextTab === "alerts") next.set("alert", nextAlert ?? alertView);
    else next.delete("alert");
    if (nextTab === "incidents" && incidentId) next.set("incident", incidentId);
    else next.delete("incident");
    if (nextTab !== "heartbeats") next.delete("heartbeat");
    if (nextTab !== "tcp") next.delete("tcp");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function selectHeartbeat(id?: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set("tab", "heartbeats");
    if (id) next.set("heartbeat", id); else next.delete("heartbeat");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  async function createTcp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(async data => {
      await apiFetch(`/api/v1/orgs/${slug}/monitors/tcp`, { method: "POST", body: JSON.stringify({ systemId: data.get("systemId"), environmentId: data.get("environmentId"), name: data.get("name"), host: data.get("host"), port: Number(data.get("port")), intervalSeconds: Number(data.get("interval")), timeoutMs: Number(data.get("timeout")), enabled: true }) });
      setNotice("Monitor TCP criado; a primeira conexão já foi agendada.");
    }, event);
  }

  async function createHeartbeat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(async data => {
      const created = await apiFetch<{ monitor: HeartbeatMonitor; token: string; endpoint: string }>(`/api/v1/orgs/${slug}/monitors/heartbeats`, { method: "POST", body: JSON.stringify({ systemId: data.get("systemId"), environmentId: data.get("environmentId"), name: data.get("name"), expectedIntervalSeconds: Number(data.get("interval")), gracePeriodSeconds: Number(data.get("grace")), enabled: true }) });
      setToken({ value: created.token, endpoint: created.endpoint });
      setNotice("Heartbeat criado. Copie o token agora; ele não será exibido novamente.");
    }, event);
  }

  async function saveChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(async data => {
      const endpoint = editingChannel
        ? `/api/v1/orgs/${slug}/alerts/channels/${editingChannel.id}`
        : `/api/v1/orgs/${slug}/alerts/channels`;
      await apiFetch(endpoint, { method: editingChannel ? "PUT" : "POST", body: JSON.stringify({
        name: data.get("name"), type: data.get("type"), destination: data.get("destination"),
        secret: data.get("secret") || null, enabled: data.get("enabled") === "on",
        callMeBotEnabled: data.get("callMeBotEnabled") === "on",
        callMeBotPhone: data.get("callMeBotPhone") || null,
        callMeBotApiKey: data.get("callMeBotApiKey") || null,
      }) });
      setEditingChannel(null);
      updateView("alerts", "channels");
      setNotice(editingChannel ? "Canal atualizado com credenciais protegidas." : "Canal salvo com credenciais protegidas.");
    }, event);
  }

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(async data => {
      const endpoint = editingRule
        ? `/api/v1/orgs/${slug}/alerts/rules/${editingRule.id}`
        : `/api/v1/orgs/${slug}/alerts/rules`;
      const muteUntil = String(data.get("muteUntil") ?? "").trim();
      await apiFetch(endpoint, { method: editingRule ? "PUT" : "POST", body: JSON.stringify({
        channelId: data.get("channelId"), name: data.get("name"), sourceType: data.get("sourceType"),
        minimumOccurrences: Number(data.get("minimum")), cooldownSeconds: Number(data.get("cooldown")),
        notifyRecovery: data.get("notifyRecovery") === "on", enabled: data.get("enabled") === "on",
        muteUntil: muteUntil ? new Date(muteUntil).toISOString() : null,
      }) });
      setEditingRule(null);
      updateView("alerts", "rules");
      setNotice(editingRule ? "Regra atualizada." : "Regra ativada com deduplicação e notificação de recuperação.");
    }, event);
  }

  async function deleteChannel(channel: AlertChannel) {
    const linkedRules = rules.filter(rule => rule.channelId === channel.id);
    if (linkedRules.length) {
      setActionError(`O canal “${channel.name}” ainda é usado por ${linkedRules.length} ${linkedRules.length === 1 ? "regra" : "regras"}. Altere ou exclua essas regras primeiro.`);
      updateView("alerts", "rules");
      return;
    }
    if (!window.confirm(`Excluir o canal “${channel.name}”? O histórico será preservado, mas as credenciais serão removidas.`)) return;
    setSaving(true); setActionError(""); setNotice("");
    try {
      await apiFetch(`/api/v1/orgs/${slug}/alerts/channels/${channel.id}`, { method: "DELETE" });
      if (editingChannel?.id === channel.id) setEditingChannel(null);
      setNotice("Canal excluído; o histórico de entregas foi preservado.");
      load();
    } catch (reason) { setActionError(message(reason, "Não foi possível excluir o canal.")); }
    finally { setSaving(false); }
  }

  async function deleteRule(rule: AlertRule) {
    if (!window.confirm(`Excluir a regra “${rule.name}”? O histórico de entregas será preservado.`)) return;
    setSaving(true); setActionError(""); setNotice("");
    try {
      await apiFetch(`/api/v1/orgs/${slug}/alerts/rules/${rule.id}`, { method: "DELETE" });
      if (editingRule?.id === rule.id) setEditingRule(null);
      setNotice("Regra excluída; o histórico de entregas foi preservado.");
      load();
    } catch (reason) { setActionError(message(reason, "Não foi possível excluir a regra.")); }
    finally { setSaving(false); }
  }

  async function testChannel(channel: AlertChannel) {
    setActionError(""); setNotice(""); setTestingChannel(channel.id);
    try {
      await apiFetch<{ deliveries: Notification[] }>(`/api/v1/orgs/${slug}/alerts/channels/${channel.id}/test`, { method: "POST" });
      load();
      updateView("alerts", "deliveries");
      setNotice(`Teste de ${channelTypeLabel(channel.type)} enfileirado. Acompanhe o resultado em Entregas.`);
      window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(load, 1800);
    } catch (reason) {
      setActionError(message(reason, "Não foi possível testar este canal."));
    } finally {
      setTestingChannel(null);
    }
  }

  async function submit(action: (data: FormData) => Promise<void>, event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    setSaving(true); setActionError(""); setNotice("");
    try { await action(new FormData(form)); form.reset(); load(); }
    catch (reason) { setActionError(message(reason, "Não foi possível salvar a configuração.")); }
    finally { setSaving(false); }
  }

  async function changeIncident(status: "ACKNOWLEDGED" | "RESOLVED", cause?: string) {
    if (!selected || mutationPending.current) return;
    mutationPending.current = true;
    setSaving(true); setActionError("");
    try {
      await apiFetch<IncidentDetail>(`/api/v1/orgs/${slug}/incidents/${selected.incident.id}/status`, { method: "PATCH", body: JSON.stringify({ status, cause: cause?.trim() || null }) });
      setClosing(false);
      setNotice(status === "ACKNOWLEDGED" ? "Incidente reconhecido." : "Incidente resolvido manualmente.");
      load();
    } catch (reason) { setActionError(message(reason, "Não foi possível atualizar o incidente.")); }
    finally { mutationPending.current = false; setSaving(false); }
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug} operationTab={tab} counts={organizationHealth}>
    <header className="page-header operations-heading"><div><h1>Centro de operações</h1></div><button className="secondary-button" onClick={load}><RefreshCw/>Atualizar</button></header>
    <div className={`operations-body ${tab === "incidents" && selectedIncidentId ? "inspecting" : ""}`}>
    {actionError && <div className="dashboard-inline-state action-error-state" role="alert"><AlertTriangle/><div><strong>A ação não foi concluída</strong><p>{actionError}</p></div><button className="text-action" type="button" onClick={() => setActionError("")}>Fechar</button></div>}
    {notice && <p className="success-message" aria-live="polite"><CheckCircle2/>{notice}</p>}
      <nav className="operations-tabs" aria-label="Áreas operacionais">{(Object.keys(tabLabels) as Tab[]).map(value => <Link key={value} className={tab === value ? "active" : ""} aria-current={tab === value ? "page" : undefined} href={viewHref(pathname, searchParams, value)}>{tabLabels[value]}</Link>)}</nav>
      {tenantRead.error && <ReadState read={tenantRead} label="Permissões da organização"/>}
      {health.data && now - Date.parse(health.data.generatedAt) > 75000 && <p className="history-caveat" role="status">Consulta desatualizada. Use Atualizar para verificar o estado atual.</p>}
      {health.error && <ReadState read={health} label="Cobertura da coleta"/>}
      {tab === "alerts" ? <aside className="dispatch-coverage" aria-label="Coleta da organização">
        <RadioTower/><strong>Coleta da organização</strong>
        <span>{!baseCoverage ? "Cobertura não informada" : coverage.total ? `${coverage.fresh} de ${coverage.total} fontes com sinal em dia` : "Nenhuma fonte configurada"}</span>
        {coverage.latestSignalAt && <small>Último sinal · {lastSignalLabel(coverage.latestSignalAt)}</small>}
      </aside> : !baseCoverage ? <p className="history-caveat" role="status">Cobertura da organização indisponível.</p> : <section className="signal-confidence operations-confidence" data-state={coverage.state.toLowerCase()} aria-label="Confiança do centro de operações">
        <div><RadioTower/><span><strong>{signalCoverageLabels[coverage.state]}</strong><small>{coverageDescription(coverage)}</small></span></div>
        <dl><div><dt>Fontes com sinal em dia</dt><dd>{coverage.fresh.toLocaleString("pt-BR")} de {coverage.total.toLocaleString("pt-BR")}</dd></div><div><dt>Último sinal</dt><dd>{lastSignalLabel(coverage.latestSignalAt)}</dd></div></dl>
      </section>}
      {tab === "incidents" && <section className="operations-pulse" aria-label="Indicadores operacionais">
        <PulseMetric icon={<Siren/>} value={openCount} label="incidentes ativos" tone={openCount ? "danger" : "neutral"}/>
        <PulseMetric icon={<Network/>} value={down} label="portas indisponíveis" tone={down ? "danger" : "neutral"}/>
        <PulseMetric icon={<HeartPulse/>} value={missing} label="heartbeats ausentes" tone={missing ? "danger" : "neutral"}/>
        <PulseMetric icon={<BellRing/>} value={pending} label="envios pendentes entre os últimos 50" tone={pending ? "warning" : "neutral"}/>
      </section>}


      {tab === "incidents" && <section className={`operations-split incident-workspace ${selectedIncidentId ? "has-detail" : "single"}`}>
        <div className="operations-list">
          <div className="section-heading"><h2 ref={queueHeading} tabIndex={-1}>Incidentes em aberto</h2></div>
          <details className="queue-disclosure" open={filtered || undefined}>
            <summary>{filtered ? "Filtros aplicados" : "Pesquisar e filtrar incidentes"}</summary>
            {filters}
          </details>
          {!queue.data ? <ReadState read={queue} label="Fila de incidentes"/> : activeIncidents.length === 0
            ? filtered || page ? <Empty text="Nenhum incidente nesta página. Revise os filtros ou volte à página anterior."/> : <IncidentEmpty coverage={baseCoverage} openCount={openCount ?? 0}/>
            : activeIncidents.map(item => <button type="button" id={`incident-row-${item.id}`} className={`operation-row ${item.severity.toLowerCase()}`} key={item.id}
                aria-pressed={item.id === selectedIncidentId} onClick={() => updateView("incidents", undefined, item.id)}>
                <span><strong>{item.title}</strong><small>{alertSourceLabels[item.sourceType]} · {format(item.startedAt)}</small></span>
                <span className="incident-row-state"><b>{severityLabel(item.severity)}</b><small>{incidentStatusLabel(item.status)}</small></span>
              </button>)}
          <QueuePages total={queue.data?.totalElements} page={page}/>
        </div>
        {selectedIncidentId && <aside className="incident-timeline" aria-label="Linha do tempo do incidente">
          <button className="icon-button incident-close" type="button" aria-label="Fechar linha do tempo" onClick={() => { returnTo.current = selectedIncidentId; updateView("incidents", undefined, null); }}><X/></button>
          {!selected ? <ReadState read={detail} label="Linha do tempo"/> : <>
            <div><span className={`status-pill ${selected.incident.severity.toLowerCase()}`}>{severityLabel(selected.incident.severity)}</span>
              <h2 ref={timelineHeading} tabIndex={-1}>{selected.incident.title}</h2>
              <p>{incidentStatusLabel(selected.incident.status)} · Desde {format(selected.incident.startedAt)}</p>
              <InvestigateLink slug={slug} focus={selected.incident.sourceId} at={selected.incident.startedAt} systemId={selected.incident.systemId} text="Investigar início"/>
              {selected.incident.cause && <p>Causa registrada · {selected.incident.cause}</p>}
            </div>
            {canEdit && selected.incident.status !== "RESOLVED" && (closing
              ? <form className="closure-form stack-form" onSubmit={event => { event.preventDefault(); void changeIncident("RESOLVED", String(new FormData(event.currentTarget).get("cause") ?? "")); }}>
                  <h3>Encerrar “{selected.incident.title}”?</h3><p>O incidente será encerrado e os canais configurados poderão enviar um aviso.</p>
                  <label>Causa (opcional)<textarea name="cause" maxLength={1000} autoFocus/></label>
                  <div className="timeline-actions"><button type="button" className="secondary-button" disabled={saving} onClick={() => { setClosing(false); requestAnimationFrame(() => manualCloseButton.current?.focus()); }}>Cancelar</button><button className="primary-button" disabled={saving}>Confirmar encerramento</button></div>
                </form>
              : <div className="timeline-actions">{selected.incident.status === "OPEN" && <button className="primary-button" disabled={saving} onClick={() => void changeIncident("ACKNOWLEDGED")}>Reconhecer</button>}<button className="secondary-button" ref={manualCloseButton} disabled={saving} onClick={() => setClosing(true)}>Encerrar manualmente</button></div>)}
            <ol>{selected.timeline.map(event => <li key={event.id}><Clock3/><span>
              <strong>{timelineTypeLabel(event.type)}</strong>
              <small>{format(event.occurredAt)}</small>
              <p>{event.message}</p>
              {event.evidenceEventId && (
                <Link href={`/org/${encodeURIComponent(slug)}/events?${new URLSearchParams({
                  event: event.evidenceEventId,
                  environment: selected.incident.sourceId,
                  source: "security.login.failures",
                })}`}>Ver contas, IPs e tentativas da janela</Link>
              )}
            </span></li>)}</ol>
          </>}
        </aside>}
      </section>}

      {tab === "tcp" && <section className="operations-split"><div className="operations-list"><div className="section-heading"><div><h2>Portas e serviços TCP</h2><p>Três falhas confirmam indisponibilidade; duas conexões confirmam recuperação.</p></div></div>{filters}
          {(tcpDetail.loading || tcpDetail.error) && <ReadState read={tcpDetail} label="Monitor selecionado"/>}
          {tcpDetail.data && <div className="operation-row focused-resource" id={`tcp-${tcpDetail.data.id}`} tabIndex={-1}>
            <Network/><span><strong>{tcpDetail.data.name}</strong><small>Fora desta página · {tcpDetail.data.host}:{tcpDetail.data.port} · {tcpResultLabel(tcpDetail.data.lastResult)}</small></span>
            <b>{tcpDetail.data.enabled ? monitorStateLabel(tcpDetail.data.state) : "Pausado"}</b>
          </div>}
          {!tcpRead.data ? <ReadState read={tcpRead} label="Monitores TCP"/> : tcp.length === 0 ? <Empty text={page || query.has("state") ? "Nenhum resultado nesta página." : "Nenhum monitor TCP configurado."}/> : tcp.map(item => <div id={`tcp-${item.id}`} tabIndex={-1} className={`operation-row ${item.id === selectedTcpId ? "focused-resource" : ""}`} key={item.id}><Network/><span><strong>{item.name}</strong><small>{item.host}:{item.port} · {tcpResultLabel(item.lastResult)}</small><InvestigateLink slug={slug} systemId={item.systemId} focus={item.id}/></span><b>{item.enabled ? monitorStateLabel(item.state) : "Pausado"}</b></div>)}<QueuePages total={tcpRead.data?.totalElements} page={page}/></div>{canEdit && <ConfigForm title="Novo monitor TCP" icon={<Network/>} onSubmit={createTcp} saving={saving}><ScopeFields slug={slug} systems={systems} selectedSystem={selectedSystem} onSystemSelected={(id, item) => { if (item) setSystems(current => [...current.filter(system => system.id !== item.id), item]); setSelectedSystem(id); }} environments={environments}/><label>Nome<input name="name" required maxLength={160}/></label><div className="form-grid two-columns"><label>Host público<input name="host" required placeholder="db.example.test"/></label><label>Porta<input name="port" type="number" min="1" max="65535" required/></label><label>Intervalo (s)<input name="interval" type="number" min="30" defaultValue="60" required/></label><label>Timeout (ms)<input name="timeout" type="number" min="100" max="10000" defaultValue="5000" required/></label></div></ConfigForm>}</section>}

      {tab === "heartbeats" && <section className={`operations-split ${!canEdit && !selectedHeartbeat ? "single" : ""}`}><div className="operations-list"><div className="section-heading"><div><h2>Sinais de heartbeat</h2><p>Último sinal e intervalo esperado por rotina.</p></div>{selectedHeartbeat && canEdit && <button type="button" className="secondary-button" onClick={() => selectHeartbeat()}>Novo heartbeat</button>}</div>{token && <div className="one-time-token"><strong>Token exibido uma única vez</strong><code>{token.value}</code><button className="secondary-button" onClick={() => void navigator.clipboard.writeText(`curl -X POST -H "X-Heartbeat-Token: ${token.value}" "${window.location.origin}${token.endpoint}"`)}><Copy/>Copiar comando seguro</button></div>}{filters}{(heartbeatDetail.loading || heartbeatDetail.error) && <ReadState read={heartbeatDetail} label="Heartbeat selecionado"/>}{!heartbeatRead.data ? <ReadState read={heartbeatRead} label="Heartbeats"/> : heartbeats.length === 0 ? <Empty text={page || query.has("state") ? "Nenhum resultado nesta página." : "Nenhum heartbeat configurado."}/> : heartbeats.map(item => <button type="button" className={`operation-row selectable ${selectedHeartbeat?.id === item.id ? "active" : ""}`} aria-pressed={selectedHeartbeat?.id === item.id} key={item.id} onClick={() => selectHeartbeat(item.id)}><HeartPulse/><span><strong>{item.name}</strong><small>token •••{item.tokenHint} · último sinal {item.lastReceivedAt ? format(item.lastReceivedAt) : "nunca recebido"}</small></span><b>{item.enabled ? heartbeatStateLabel(item.state) : "Pausado"}</b></button>)}<QueuePages total={heartbeatRead.data?.totalElements} page={page}/></div>{selectedHeartbeat ? <div><InvestigateLink slug={slug} systemId={selectedHeartbeat.systemId} focus={selectedHeartbeat.id}/><HeartbeatDetail slug={slug} monitor={selectedHeartbeat} onClose={() => selectHeartbeat()}/></div> : canEdit ? <ConfigForm title="Novo heartbeat" icon={<HeartPulse/>} onSubmit={createHeartbeat} saving={saving}><ScopeFields slug={slug} systems={systems} selectedSystem={selectedSystem} onSystemSelected={(id, item) => { if (item) setSystems(current => [...current.filter(system => system.id !== item.id), item]); setSelectedSystem(id); }} environments={environments}/><label>Nome<input name="name" required maxLength={160}/></label><div className="form-grid two-columns"><label>Intervalo esperado (s)<input name="interval" type="number" min="60" defaultValue="86400" required/></label><label>Tolerância (s)<input name="grace" type="number" min="0" defaultValue="1800" required/></label></div></ConfigForm> : null}</section>}

      {tab === "alerts" && (
        <AlertsWorkspace
          slug={slug}
          view={alertView}
          setView={view => { setEditingChannel(null); setEditingRule(null); updateView("alerts", view); }}
          channels={channels}
          rules={rules}
          counts={{ channels: channelRead.data?.length, rules: ruleRead.data?.length, deliveries: recent.data?.totalElements }}
          revision={revision}
          sectionState={alertView === "channels" && !channelRead.data ? <ReadState read={channelRead} label="Canais"/> : alertView === "rules" && !ruleRead.data ? <ReadState read={ruleRead} label="Regras"/> : null}
          channelsReady={Boolean(channelRead.data)}
          canAdmin={canAdmin}
          saving={saving}
          testingChannel={testingChannel}
          editingChannel={editingChannel}
          editingRule={editingRule}
          editChannel={setEditingChannel}
          editRule={setEditingRule}
          cancelChannelEdit={() => setEditingChannel(null)}
          cancelRuleEdit={() => setEditingRule(null)}
          saveChannel={saveChannel}
          saveRule={saveRule}
          deleteChannel={deleteChannel}
          deleteRule={deleteRule}
          testChannel={testChannel}
        />
      )}
    </div>
  </AppShell>;
}

function ReadState({ read, label }: { read: { error?: string; retry: () => void }; label: string }) {
  return read.error ? <div className="read-state" role="alert"><strong>{label} indisponível</strong><span>{read.error}</span><button type="button" className="secondary-button" onClick={read.retry}>Tentar novamente</button></div>
    : <p className="list-placeholder" role="status">Carregando {label.toLocaleLowerCase("pt-BR")}…</p>;
}

function PulseMetric({ icon, value, label, tone }: { icon: React.ReactNode; value?: number; label: string; tone: "neutral" | "warning" | "danger" }) { return <div className={`operations-pulse-item ${tone}`}>{icon}<span><strong>{value ?? "—"}</strong>{label}</span></div>; }
function ConfigForm({ title, icon, onSubmit, onReset, saving, children }: { title: string; icon: React.ReactNode; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onReset?: () => void; saving: boolean; children: React.ReactNode }) { return <form className="guided-form operation-config" onSubmit={onSubmit} onReset={onReset}><div className="form-section-heading">{icon}<div><h2>{title}</h2></div></div>{children}<button className="primary-button" disabled={saving} type="submit"><Plus/>{saving ? "Salvando…" : "Salvar"}</button></form>; }

function ScopeFields({ slug, systems, selectedSystem, onSystemSelected, environments }: { slug: string; systems: SystemItem[]; selectedSystem: string; onSystemSelected: (id: string, item?: SystemItem) => void; environments: SystemItem["environments"] }) { return <div className="form-grid two-columns"><RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="Sistema" name="systemId" value={selectedSystem} required initialOptions={systems} onSelect={onSystemSelected}/><label>Ambiente<select name="environmentId" required><option value="">Selecione</option>{environments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>; }
function Empty({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "warning" | "positive" }) { const Icon = tone === "positive" ? CheckCircle2 : tone === "warning" ? AlertTriangle : CircleDashed; return <div className={`operation-empty ${tone}`}><Icon/><p>{text}</p></div>; }
function IncidentEmpty({ coverage, openCount }: { coverage?: Coverage; openCount: number }) { if (openCount > 0) return <Empty tone="warning" text="O resumo e a fila divergem. Atualize a consulta para confirmar os incidentes ativos."/>; if (!coverage) return <Empty text="Nenhum incidente na lista. Cobertura indisponível."/>; if (coverage.total === 0) return <Empty text="Sem fontes configuradas para detectar incidentes."/>; if (coverage.state !== "CURRENT") return <Empty tone="warning" text="Nenhum incidente confirmado. Há fontes sem sinal atual."/>; return <Empty tone="positive" text="Nenhuma falha confirmada nas fontes atuais."/>; }

function parseTab(value: string | null): Tab { return value === "tcp" || value === "heartbeats" || value === "alerts" ? value : "incidents"; }
function parseAlertView(value: string | null): AlertView { return value === "rules" || value === "deliveries" ? value : "channels"; }
function viewHref(pathname: string, searchParams: ReturnType<typeof useSearchParams>, tab: Tab, alert?: AlertView) { const next = new URLSearchParams(searchParams.toString()); if (parseTab(next.get("tab")) !== tab) clearQueue(next); next.set("tab", tab); next.delete("incident"); if (tab !== "tcp") next.delete("tcp"); if (tab !== "heartbeats") next.delete("heartbeat"); if (tab === "alerts") next.set("alert", alert ?? parseAlertView(next.get("alert"))); else next.delete("alert"); return `${pathname}?${next.toString()}`; }
function coverageDescription(coverage: Coverage) { if (coverage.total === 0) return "Nenhuma fonte automática configurada."; if (coverage.state === "CURRENT") return "As fontes habilitadas estão em dia."; if (coverage.state === "PARTIAL") return `${coverage.stale + coverage.missing} ${coverage.stale + coverage.missing === 1 ? "fonte precisa" : "fontes precisam"} de atenção.`; if (coverage.state === "STALE") return "Há histórico, mas nenhuma leitura está dentro da janela esperada."; return "As fontes estão configuradas, mas ainda não enviaram leitura."; }
function lastSignalLabel(value?: string) { if (!value) return "Ainda não recebido"; const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000)); if (minutes < 1) return "Agora"; if (minutes < 60) return `Há ${minutes} min`; const hours = Math.floor(minutes / 60); if (hours < 24) return `Há ${hours} h`; return format(value); }
function format(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function channelTypeLabel(value: AlertChannel["type"]) { return ({ EMAIL: "e-mail", WEBHOOK: "webhook", TELEGRAM: "Telegram e redundâncias" })[value]; }
function incidentStatusLabel(value: Incident["status"]) { return ({ OPEN: "Aberto", ACKNOWLEDGED: "Reconhecido", RESOLVED: "Resolvido" })[value]; }
function severityLabel(value: Incident["severity"]) { return ({ WARNING: "Atenção", ERROR: "Erro", CRITICAL: "Crítico" })[value]; }
function timelineTypeLabel(value: string) { return ({ OPENED: "Incidente aberto", ACKNOWLEDGED: "Incidente reconhecido", RESOLVED: "Encerramento manual", RECOVERED: "Recuperação detectada pelo monitor", ALERT_ENQUEUED: "Alerta enfileirado", ALERT_DELIVERED: "Alerta entregue" } as Record<string, string>)[value] ?? value.replaceAll("_", " ").toLocaleLowerCase("pt-BR"); }
function monitorStateLabel(value: TcpMonitor["state"]) { return ({ UP: "Disponível", DEGRADED: "Em confirmação", DOWN: "Indisponível", UNKNOWN: "Sem leitura" })[value]; }
function heartbeatStateLabel(value: HeartbeatMonitor["state"]) { return ({ OK: "Em dia", LATE: "Atrasado", MISSING: "Ausente", UNKNOWN: "Sem leitura" })[value]; }
function tcpResultLabel(value?: string) { return ({ CONNECTED: "conexão aceita", REFUSED: "conexão recusada", TIMEOUT: "tempo esgotado", DNS_ERROR: "falha de DNS" } as Record<string, string>)[value ?? ""] ?? "aguardando leitura"; }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
