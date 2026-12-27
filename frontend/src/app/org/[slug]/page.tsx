"use client";

import { AlertTriangle, ArrowRight, Activity, Boxes, Bug, Clock3, HeartPulse, Network, RefreshCw, Server, ShieldCheck, WifiOff } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useLiveSummary, LiveControls } from "@/components/live-summary";
import { IncidentOverview } from "@/components/incident-overview";
import { AppShell } from "@/components/app-shell";
import "./organization-overview.css";
import { apiFetch } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { TenantRole } from "@/lib/inventory";
import { DashboardSummary, monitorStateLabels, SourceGroup, SourceKind, TenantDashboardSummary } from "@/lib/monitoring";

type Tenant={id:string;slug:string;displayName:string;role:TenantRole;platformEntry:boolean};
type Me={platformRole?:"PLATFORM_ADMIN"};
const emptySummary:TenantDashboardSummary={generatedAt:"",organizations:[],topIssues:[],topMonitors:[],topIncidents:[]};

export default function OrganizationPage(){
  const {slug}=useParams<{slug:string}>();
  const [tenant,setTenant]=useState<Tenant|null>(null);
  const [me,setMe]=useState<Me|null>(null);
  const live = useLiveSummary(`/api/v1/orgs/${slug}/dashboard-summary`);
  const {data: summary = emptySummary, error: summaryError, loading: summaryLoading} = live;
  const [contextLoading,setContextLoading]=useState(true);
  const [contextError,setContextError]=useState("");
  const [contextReload,setContextReload]=useState(0);

  useEffect(()=>{let active=true;Promise.resolve().then(()=>{if(!active)return;setContextLoading(true);setContextError("");return Promise.all([
    apiFetch<Tenant>(`/api/v1/orgs/${slug}`),apiFetch<Me>("/api/v1/me")
  ]).then(([organization,profile])=>{if(!active)return;setTenant(organization);setMe(profile)})
    .catch(reason=>{if(active)setContextError(message(reason,"Não foi possível carregar a organização."))})
    .finally(()=>{if(active)setContextLoading(false)})});return()=>{active=false}},[slug,contextReload]);



  const health = !summaryLoading && !summaryError ? summary.organizations.find(item => item.slug === slug) : undefined;
  const signals = health ? relevantSignals(summary, slug) : [];
  const coverage = health?.signalCoverage;
  const groups = summary.sourceGroups;
  const base = `/org/${slug}`;
  const hasOccurrences = health && (health.openIssues + health.monitorsDown + health.monitorsDegraded > 0);
  const inventory = [
    { label:"Sistemas", icon:Boxes, count:health?.systems, href:`${base}/systems` },
    { label:"Servidores", icon:Server, count:health?.servers, href:`${base}/servers` },
    ...monitorKinds.map(kind => ({
      label:sourceLabels[kind], icon:sourceIcons[kind], href:sourceHref(base, kind),
      count:health && groups ? groups.find(group => group.kind === kind)?.configured ?? 0 : undefined,
    })),
  ];
  return <AppShell platformAdmin={me?.platformRole==="PLATFORM_ADMIN"} tenantSlug={slug} counts={health}>
    {contextLoading&&<div className="loading-state" aria-live="polite"><span/>Carregando organização…</div>}
    {contextError&&<div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Contexto indisponível</strong><p>{contextError}</p></div><button className="secondary-button" type="button" onClick={()=>setContextReload(value=>value+1)}><RefreshCw/>Tentar novamente</button></div>}
    {tenant?.slug===slug&&!contextError&&!contextLoading&&<div className="org-overview">
      <header className="org-title report-top"><div><h1>{tenant.displayName}</h1></div>
        <div className="org-header-actions">{tenant.platformEntry && <span className="platform-entry" title="Entrada administrativa registrada na auditoria"><ShieldCheck/> Acesso via Plataforma</span>}
          <LiveControls live={live}/>
        </div>
      </header>
      {summaryLoading&&<div className="loading-state dashboard-summary-loading" aria-live="polite"><span/>Atualizando sinais operacionais…</div>}
      {summaryError&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>Sinais temporariamente indisponíveis</strong><p>{summaryError} O inventário continua acessível.</p></div><button className="secondary-button" type="button" onClick={live.refresh}><RefreshCw/>Recarregar sinais</button></div>}
      {!summaryLoading&&!summaryError&&!health&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>Resumo ainda sem dados</strong><p>Não recebemos um resumo operacional para esta organização. O inventário continua acessível.</p></div><button className="secondary-button" type="button" onClick={live.refresh}><RefreshCw/>Consultar novamente</button></div>}

      {health && coverage && <>
        <IncidentOverview live={live} slug={slug} signalLink="#current-signals"
          onCoverage={groups?.some(group=>group.gaps)&&<a href="#pending-sources">Ver pendências</a>}/>
        {hasOccurrences&&<section id="current-signals" className="org-activity" aria-labelledby="org-activity-title">
          <h2 id="org-activity-title">Outros sinais atuais</h2>
          <div className="org-metrics">
            {health.openIssues>0&&<Link href={`${base}/errors?status=OPEN`} data-active><Bug/><strong>{health.openIssues}</strong><span>Erros abertos</span><ArrowRight/></Link>}
            {health.monitorsDown>0&&<MonitorMetric groups={groups} base={base} field="down" value={health.monitorsDown}/>}
            {health.monitorsDegraded>0&&<MonitorMetric groups={groups} base={base} field="degraded" value={health.monitorsDegraded}/>}
          </div>
        </section>}
        <div className="attention-board" data-simple={!signals.length&&!groups?.some(group=>group.gaps)}>
        <div>
        {signals.length > 0 && <section className="org-evidence dashboard-panel">
          <header><h2>Erros e monitores em destaque</h2></header>
          <div className="signal-ledger organization-ledger">
            <div className="signal-ledger-head"><span>Recurso</span><span>Ocorrência</span><span>Último registro</span></div>
            {signals.map(signal=><Link className="signal-ledger-row" href={signal.href} key={signal.key}><span><i className={`signal-dot ${signal.tone}`}/><strong>{signal.title}</strong><small>{signal.context}</small></span><b className={`signal-chip ${signal.tone}`}>{signal.label}</b><span>{formatDate(signal.at)}<ArrowRight/></span></Link>)}
          </div>
        </section>}
        {groups?.some(group => group.gaps > 0) && <section id="pending-sources" tabIndex={-1} className="org-gaps" aria-label="Fontes com coleta pendente">
          <header><AlertTriangle/><h2>Fontes com coleta pendente</h2></header>
          {groups.filter(group => group.gaps > 0).map(group => <div key={group.kind}>
            {group.pendingSources.map(source => <Link key={source.id} href={sourceHref(base,group.kind,source.id)} className="org-gap-row">
              <span><strong>{source.name}</strong><small>{sourceLabels[group.kind]}</small></span>
              <span className="org-gap-state">{source.lastObservedAt ? "Coleta atrasada" : "Aguardando primeira leitura"}</span>
              <span className="org-gap-date">{source.lastObservedAt ? `Última leitura · ${formatDate(source.lastObservedAt)}` : "Sem leitura recebida"}</span><ArrowRight/>
            </Link>)}
            {group.gaps > group.pendingSources.length && <Link className="org-gap-more" href={sourceHref(base, group.kind)}>Abrir {sourceLabels[group.kind]} · {group.pendingSources.length} de {group.gaps} pendências exibidas <ArrowRight/></Link>}
          </div>)}
        </section>}
        </div>
        {groups && groups.length > 0 && <section className="source-breakdown">
          <h2>Coleta por fonte</h2>
          <p className="report-recent"><Clock3/>Sinal mais recente · {lastSignalLabel(coverage.latestSignalAt)}</p>
          {groups.map(group => <Link key={group.kind} href={sourceHref(base,group.kind)} data-gap={group.gaps>0}>
            <span>{sourceLabels[group.kind]}</span>
            <b>{group.enabled == null ? formatCount(group.gaps,"pendência","pendências") : group.enabled ? `${group.enabled - group.gaps} de ${group.enabled} em dia` : "Pausada"}</b>
            <ArrowRight/>
          </Link>)}
        </section>}
        </div>
      </>}
      <section className="org-inventory"><h2>Inventário</h2>
        <nav aria-label="Inventário da organização">{inventory.map(({label,href,count,icon:Icon}) =>
          <Link key={label} href={href}><Icon/><span>{label}</span>{count !== undefined && <b>{count}</b>}<ArrowRight/></Link>)}</nav>
      </section>
    </div>}
  </AppShell>;
}

const monitorKinds = ["HTTP","TCP","HEARTBEAT"] as const;
const sourceLabels = { HTTP:"Monitores HTTP", TCP:"Monitores TCP", HEARTBEAT:"Heartbeats", AGENT:"Agente de servidor" };
const sourceIcons = { HTTP:HeartPulse, TCP:Network, HEARTBEAT:Activity };

function sourceHref(base:string, kind:SourceKind, id?:string) {
  switch (kind) {
    case "HTTP": return `${base}/monitors${id ? `?monitorId=${id}` : ""}`;
    case "TCP": return `${base}/operations?tab=tcp${id ? `&tcp=${encodeURIComponent(id)}` : ""}`;
    case "HEARTBEAT": return `${base}/operations?tab=heartbeats${id ? `&heartbeat=${id}` : ""}`;
    case "AGENT": return `${base}/servers${id ? `/${id}` : ""}`;
  }
}
function MonitorMetric({groups,base,field,value}:{groups?:SourceGroup[];base:string;field:"down"|"degraded";value:number}) {
  const down = field === "down";
  const Icon = down ? WifiOff : Clock3;
  const affected = groups?.filter(group=>group[field]>0) ?? [];
  return <div className="org-monitor-metric" data-active={value > 0}>
    <Icon/><strong>{value}</strong><span>{down ? "Monitores indisponíveis" : "Monitores em confirmação"}</span>
    {affected.length > 0 && <div className="org-type-links">{affected.map(group =>
      <Link key={group.kind} href={group.kind === "HTTP" ? `${base}/monitors?state=${down ? "DOWN" : "DEGRADED"}` : sourceHref(base,group.kind) + "&state=" + (group.kind === "HEARTBEAT" ? down ? "MISSING" : "LATE" : down ? "DOWN" : "DEGRADED")}>
        {group[field]} {group.kind === "HEARTBEAT" ? "heartbeat" : group.kind}<ArrowRight/>
      </Link>)}</div>}
  </div>;
}

function relevantSignals(summary:DashboardSummary,slug:string){return [
  ...summary.topIssues.map(item=>({key:`issue-${item.id}`,priority:0,at:item.lastSeen,href:`/org/${slug}/errors?status=OPEN&issueId=${item.id}`,title:item.title,context:`${item.systemName} · ${item.environmentName}`,label:`${formatCount(item.retainedOccurrences,"evento retido","eventos retidos")}`,tone:"down"})),
  ...summary.topMonitors.map(item=>({key:`monitor-${item.id}`,priority:item.state==="DOWN"?0:1,at:item.lastCheckedAt??"",href:`/org/${slug}/monitors?state=${item.state}&monitorId=${item.id}`,title:item.name,context:`${item.systemName} · ${item.environmentName}`,label:monitorStateLabels[item.state],tone:item.state.toLowerCase()})),
].sort((left,right)=>left.priority-right.priority||signalTime(right.at)-signalTime(left.at)).slice(0,5)}
function formatDate(value:string){return value?new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short"}).format(new Date(value)):"Sem leitura"}
function lastSignalLabel(value?:string){if(!value)return"Ainda não recebido";const minutes=Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/60000));if(minutes<1)return"Agora";if(minutes<60)return`Há ${minutes} min`;const hours=Math.floor(minutes/60);if(hours<24)return`Há ${hours} h`;return new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short"}).format(new Date(value))}
function signalTime(value:string){const parsed=Date.parse(value);return Number.isNaN(parsed)?0:parsed}
function message(reason:unknown,fallback:string){return reason instanceof Error?reason.message:fallback}
