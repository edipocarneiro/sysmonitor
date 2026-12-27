"use client";

import { AlertTriangle, ChevronDown, ChevronRight, CircleDashed, Globe2, HeartPulse, Network, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { HeartbeatDetail } from "@/components/heartbeat-detail";
import { apiFetch } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { EnvironmentItem } from "@/lib/inventory";
import { HeartbeatMonitor, HttpMonitor, TcpMonitor } from "@/lib/monitoring";

type PageResult<T> = { content: T[]; totalElements: number };
type SourceFilter = "all" | "http" | "tcp" | "heartbeat";

export function SystemOperationalSources({ slug, systemId, environments }: { slug: string; systemId: string; environments: EnvironmentItem[] }) {
  const [http, setHttp] = useState<HttpMonitor[]>([]);
  const [tcp, setTcp] = useState<TcpMonitor[]>([]);
  const [heartbeats, setHeartbeats] = useState<HeartbeatMonitor[]>([]);
  const [filter, setFilter] = useState<SourceFilter>("all");
  const [selectedHeartbeatId, setSelectedHeartbeatId] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setErrors([]);
    const query = `systemId=${encodeURIComponent(systemId)}&size=100&page=0`;
    const results = await Promise.allSettled([
      apiFetch<{ content: HttpMonitor[] }>(`/api/v1/orgs/${slug}/monitors/http?${query}`),
      apiFetch<PageResult<TcpMonitor>>(`/api/v1/orgs/${slug}/monitors/tcp?${query}`),
      apiFetch<PageResult<HeartbeatMonitor>>(`/api/v1/orgs/${slug}/monitors/heartbeats?${query}`),
    ]);
    const nextErrors: string[] = [];
    const [httpResult, tcpResult, heartbeatResult] = results;
    if (httpResult.status === "fulfilled") setHttp(httpResult.value.content); else { setHttp([]); nextErrors.push("HTTP"); }
    if (tcpResult.status === "fulfilled") setTcp(tcpResult.value.content); else { setTcp([]); nextErrors.push("TCP"); }
    if (heartbeatResult.status === "fulfilled") setHeartbeats(heartbeatResult.value.content); else { setHeartbeats([]); nextErrors.push("heartbeats"); }
    setErrors(nextErrors); setLoading(false);
  }, [slug, systemId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const selectedHeartbeat = useMemo(() => heartbeats.find(item => item.id === selectedHeartbeatId), [heartbeats, selectedHeartbeatId]);
  const environmentNames = useMemo(() => new Map(environments.map(item => [item.id, item.name])), [environments]);
  const visibleHttp = filter === "all" || filter === "http" ? http : [];
  const visibleTcp = filter === "all" || filter === "tcp" ? tcp : [];
  const visibleHeartbeats = filter === "all" || filter === "heartbeat" ? heartbeats : [];
  const visibleCount = visibleHttp.length + visibleTcp.length + visibleHeartbeats.length;
  const total = http.length + tcp.length + heartbeats.length;
  const inventory = [
    http.length && `${http.length} HTTP`,
    tcp.length && `${tcp.length} TCP`,
    heartbeats.length && formatCount(heartbeats.length, "heartbeat", "heartbeats"),
  ].filter(Boolean).join(" · ");
  const sourceSummary = loading ? "Consultando fontes…" : errors.length
    ? [inventory, "Consulta parcial"].filter(Boolean).join(" · ")
    : inventory || "Nenhuma fonte configurada";

  return <section className="system-sources" aria-labelledby="system-sources-title">
    <header className="system-sources-heading">
      <div className="system-sources-title"><span><HeartPulse/></span><div><h2 id="system-sources-title">Fontes de monitoramento</h2><p>{sourceSummary}</p></div></div>
      <button type="button" className="system-disclosure-toggle" aria-expanded={expanded} aria-controls="system-sources-body" onClick={() => { setExpanded(value => !value); if (expanded) setSelectedHeartbeatId(undefined); }}>{expanded ? "Ocultar fontes" : "Ver fontes"}<ChevronDown/></button>
    </header>

    {expanded && <div className="system-sources-body" id="system-sources-body">
      <div className="system-sources-toolbar">
        {!loading && total > 0 ? <nav className="system-source-filters" aria-label="Tipos de fonte">{(["all", "http", "tcp", "heartbeat"] as SourceFilter[]).map(value => <button type="button" key={value} className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => { setFilter(value); if (value !== "all" && value !== "heartbeat") setSelectedHeartbeatId(undefined); }}>{sourceFilterLabel(value)}<span>{sourceCount(value, http, tcp, heartbeats)}</span></button>)}</nav> : <span/>}
        <div><Link href={`/org/${slug}/monitors?systemId=${systemId}`}>Administrar monitores</Link><button type="button" className="icon-button" onClick={() => void load()} disabled={loading} aria-label="Atualizar fontes de monitoramento"><RefreshCw className={loading ? "spin" : ""}/></button></div>
      </div>

      {loading && <div className="system-sources-state"><RefreshCw className="spin"/><span>Consultando fontes deste sistema…</span></div>}
      {!loading && errors.length > 0 && <div className="system-sources-warning" role="status"><AlertTriangle/><span><strong>Consulta parcial</strong>Não foi possível carregar {joinLabels(errors)}. As demais fontes continuam disponíveis.</span><button type="button" className="text-action" onClick={() => void load()}>Tentar novamente</button></div>}
      {!loading && total === 0 && errors.length === 0 && <div className="system-sources-state empty"><CircleDashed/><span><strong>Nenhuma fonte configurada</strong>Cadastre um monitor HTTP, TCP ou heartbeat para acompanhar este sistema.</span></div>}
      {!loading && total > 0 && visibleCount === 0 && <div className="system-sources-state empty"><CircleDashed/><span><strong>Nenhuma fonte deste tipo</strong>Escolha outro filtro para consultar as fontes configuradas.</span></div>}

      {!loading && visibleCount > 0 && <div className={`system-sources-workspace ${selectedHeartbeat ? "with-detail" : ""}`}>
        <div className="system-source-directory">
          {visibleHttp.map(item => <SourceRow key={`http-${item.id}`} icon={<Globe2/>} kind="HTTP" name={item.name} environment={environmentNames.get(item.environmentId)} target={item.url} detail={httpDetail(item)} state={item.enabled ? monitorStateLabel(item.state) : "Pausado"} tone={item.enabled ? monitorTone(item.state) : "paused"}/>) }
          {visibleTcp.map(item => <SourceRow key={`tcp-${item.id}`} icon={<Network/>} kind="TCP" name={item.name} environment={environmentNames.get(item.environmentId)} target={`${item.host}:${item.port}`} detail={tcpDetail(item)} state={item.enabled ? monitorStateLabel(item.state) : "Pausado"} tone={item.enabled ? monitorTone(item.state) : "paused"}/>) }
          {visibleHeartbeats.map(item => <button type="button" key={`heartbeat-${item.id}`} className={`system-source-row heartbeat ${selectedHeartbeat?.id === item.id ? "active" : ""}`} aria-pressed={selectedHeartbeat?.id === item.id} onClick={() => setSelectedHeartbeatId(item.id)}><span className="system-source-icon"><HeartPulse/></span><span className="system-source-identity"><small>Heartbeat · {environmentNames.get(item.environmentId) || "Ambiente não identificado"}</small><strong>{item.name}</strong><span>Último sinal {item.lastReceivedAt ? formatDate(item.lastReceivedAt) : "ainda não recebido"} · esperado a cada {formatDuration(item.expectedIntervalSeconds)}</span></span><span className={`system-source-state ${item.enabled ? item.state.toLowerCase() : "paused"}`}>{item.enabled ? heartbeatStateLabel(item.state) : "Pausado"}</span><span className="system-source-open">Ver histórico<ChevronRight/></span></button>)}
        </div>
        {selectedHeartbeat && <HeartbeatDetail slug={slug} monitor={selectedHeartbeat} environmentName={environmentNames.get(selectedHeartbeat.environmentId)} onClose={() => setSelectedHeartbeatId(undefined)}/>}
      </div>}
    </div>}
  </section>;
}

function SourceRow({ icon, kind, name, environment, target, detail, state, tone }: { icon: React.ReactNode; kind: string; name: string; environment?: string; target: string; detail: string; state: string; tone: string }) { return <article className="system-source-row"><span className="system-source-icon">{icon}</span><span className="system-source-identity"><small>{kind} · {environment || "Ambiente não identificado"}</small><strong>{name}</strong><span>{target}</span></span><span className={`system-source-state ${tone}`}>{state}</span><span className="system-source-detail">{detail}</span></article>; }
function sourceFilterLabel(value: SourceFilter) { return ({ all: "Todas", http: "HTTP", tcp: "TCP", heartbeat: "Heartbeats" })[value]; }
function sourceCount(value: SourceFilter, http: HttpMonitor[], tcp: TcpMonitor[], heartbeats: HeartbeatMonitor[]) { if (value === "http") return http.length; if (value === "tcp") return tcp.length; if (value === "heartbeat") return heartbeats.length; return http.length + tcp.length + heartbeats.length; }
function monitorStateLabel(value: HttpMonitor["state"]) { return ({ UP: "Disponível", DEGRADED: "Em confirmação", DOWN: "Indisponível", UNKNOWN: "Sem leitura" })[value]; }
function heartbeatStateLabel(value: HeartbeatMonitor["state"]) { return ({ OK: "Em dia", LATE: "Atrasado", MISSING: "Ausente", UNKNOWN: "Sem leitura" })[value]; }
function monitorTone(value: HttpMonitor["state"]) { return ({ UP: "ok", DEGRADED: "late", DOWN: "missing", UNKNOWN: "unknown" })[value]; }
function httpDetail(item: HttpMonitor) { if (!item.lastCheckedAt) return "Aguardando primeira leitura"; const response = [item.lastHttpStatus ? `HTTP ${item.lastHttpStatus}` : undefined, item.lastResponseTimeMs != null ? `${item.lastResponseTimeMs} ms` : undefined].filter(Boolean).join(" · "); return `${response || "Leitura concluída"} · ${formatDate(item.lastCheckedAt)}`; }
function tcpDetail(item: TcpMonitor) { if (!item.lastCheckedAt) return "Aguardando primeira conexão"; const response = [tcpResultLabel(item.lastResult), item.lastResponseTimeMs != null ? `${item.lastResponseTimeMs} ms` : undefined].filter(Boolean).join(" · "); return `${response} · ${formatDate(item.lastCheckedAt)}`; }
function tcpResultLabel(value?: string) { return ({ CONNECTED: "Conexão aceita", REFUSED: "Conexão recusada", TIMEOUT: "Tempo esgotado", DNS_ERROR: "Falha de DNS" } as Record<string, string>)[value ?? ""] ?? "Leitura concluída"; }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function formatDuration(seconds: number) { if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400} ${seconds === 86400 ? "dia" : "dias"}`; if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600} h`; if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`; return `${seconds} s`; }
function joinLabels(values: string[]) { if (values.length === 1) return values[0]; return `${values.slice(0, -1).join(", ")} e ${values.at(-1)}`; }
