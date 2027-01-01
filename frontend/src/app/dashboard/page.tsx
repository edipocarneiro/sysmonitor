"use client";

import { AlertTriangle, ArrowRight, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useLiveSummary, LiveControls } from "@/components/live-summary";
import { authorizedInvestigation } from "@/lib/investigation";
import { IncidentOverview } from "@/components/incident-overview";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { DashboardSummary, monitorStateLabels } from "@/lib/monitoring";

import "./consolidated.css";

type Me = { id:string; name:string; email:string; platformRole?:"PLATFORM_ADMIN"; passwordChangeRequired:boolean };
type Organization = { id:string; slug:string; displayName:string; role:"ADMIN"|"OPERATOR"|"VIEWER" };
type OrganizationHealth = DashboardSummary["organizations"][number];
type Focus = "organizations"|"failing"|"errors"|"monitors"|"incidents"|"coverage";

const emptySummary:DashboardSummary={generatedAt:"",organizations:[],topIssues:[],topMonitors:[],topIncidents:[]};

export default function DashboardPage(){
  return <Suspense fallback={<div className="loading-state" aria-live="polite"><span/>Loading fleet overview…</div>}><DashboardContent/></Suspense>;
}

function DashboardContent() {
  const router=useRouter();
  const searchParams=useSearchParams();
  const returnTarget = searchParams.get("investigation");
  const securityOrg = searchParams.get("securityOrg");
  const [me,setMe]=useState<Me|null>(null);
  const [organizations,setOrganizations]=useState<Organization[]>([]);
  const live = useLiveSummary("/api/v1/me/dashboard-summary");
  const {data: summary = emptySummary, error: summaryError, loading: summaryLoading} = live;
  const [contextLoading,setContextLoading]=useState(true);
  const [contextError,setContextError]=useState("");
  const [contextReload,setContextReload]=useState(0);

  useEffect(()=>{let active=true;Promise.resolve().then(()=>{if(!active)return;setContextLoading(true);setContextError("");return Promise.all([
    apiFetch<Me>("/api/v1/me"),apiFetch<Organization[]>("/api/v1/me/organizations")
  ]).then(([profile,orgs])=>{if(!active)return;setMe(profile);setOrganizations(orgs);
    const investigation = authorizedInvestigation(returnTarget, orgs);
    if (profile.passwordChangeRequired) router.replace("/account/password");
    else if (investigation) router.replace(investigation);
    else if (securityOrg && orgs.some(org => org.slug === securityOrg)) {
      router.replace(`/org/${encodeURIComponent(securityOrg)}/security`);
    }
    else if(orgs.length===1)router.replace(`/org/${orgs[0].slug}`);else if(orgs.length===0&&profile.platformRole==="PLATFORM_ADMIN")router.replace("/platform")})
    .catch(reason=>{if(!active)return;if(reason instanceof Error&&/autentica|Unauthorized/i.test(reason.message))router.replace("/login");else setContextError(message(reason,"Could not load your organizations."))})
    .finally(()=>{if(active)setContextLoading(false)})});return()=>{active=false}},[router,contextReload,returnTarget,securityOrg]);



  const selectedFocus=parseFocus(searchParams.get("focus"));
  const ready = !summaryLoading && !summaryError;
  const focus:Focus = ready ? selectedFocus ?? "organizations" : "organizations";
  const healthById = useMemo(() => new Map(summary.organizations.map(item => [item.id, item])), [summary]);
  const rows = organizations.map(organization => ({ organization, health: ready ? healthById.get(organization.id) : undefined }));
  const filteredOrganizations = rows.filter(({ health }) => matchesFocus(focus, health))
    .sort((a, b) => priority(a.health) - priority(b.health) || a.organization.displayName.localeCompare(b.organization.displayName, "en-US"));
  const failing = rows.filter(({ health }) => matchesFocus("failing", health)).length;
  const incomplete = rows.filter(({ health }) => matchesFocus("coverage", health)).length;
  const gaps = rows.filter(({ health }) => health && health.signalCoverage.fresh < health.signalCoverage.total);
  const totals = summary.organizations.reduce((sum, org) => ({
    incidents: sum.incidents + org.openIncidents, errors: sum.errors + org.openIssues,
    monitors: sum.monitors + org.monitorsDown, degraded: sum.degraded + org.monitorsDegraded,
  }), { incidents: 0, errors: 0, monitors: 0, degraded: 0 });
  const signals = relevantSignals(summary);

  function selectFocus(next:Focus){const parameters=new URLSearchParams(searchParams.toString());if(next==="organizations")parameters.delete("focus");else parameters.set("focus",next);const query=parameters.toString();router.replace(query?`/dashboard?${query}`:"/dashboard",{scroll:false})}

  return <AppShell platformAdmin={me?.platformRole==="PLATFORM_ADMIN"}>
    <div className="consolidated-view">
    <header className="overview-heading report-top"><div><h1>Fleet overview</h1>
      <p>{contextLoading || contextError ? "Organization monitoring" : `Monitoring ${formatCount(organizations.length, "organization", "organizations")}`}</p></div>
      {!contextLoading && !contextError && <div className="overview-refresh">
        <LiveControls live={live}/>
      </div>}
    </header>
    {me?.passwordChangeRequired&&<section className="security-notice"><ShieldCheck/><div><strong>Password change required</strong><p>Change the initial password to continue setup.</p></div><Link href="/account/password">Change now</Link></section>}
    {contextError&&<div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Organizations unavailable</strong><p>{contextError}</p></div><button className="secondary-button" type="button" onClick={()=>setContextReload(value=>value+1)}><RefreshCw/>Try again</button></div>}
    {contextLoading&&<div className="loading-state" aria-live="polite"><span/>Loading your organizations…</div>}

    {!contextLoading&&!contextError&&<>
      {summaryLoading&&<div className="loading-state dashboard-summary-loading" aria-live="polite"><span/>Updating operational status…</div>}
      {summaryError&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>Summary temporarily unavailable</strong><p>{summaryError} You can still enter any organization below.</p></div><button className="secondary-button" type="button" onClick={live.refresh}><RefreshCw/>Reload summary</button></div>}
      {ready && organizations.length>0 && <IncidentOverview live={live} signalLink="#organization-health-list"
        onCoverage={gaps.length>0&&<a href="#organization-health-list" onClick={()=>selectFocus("coverage")}>View issues</a>}/>}
      <section className="overview-directory" id="organization-health-list" aria-labelledby="organization-health-title">
        <header><h2 id="organization-health-title">Organizations</h2>
          {ready && <div className="directory-filters" role="group" aria-label="Filter organizations">
            {([["organizations", "All", rows.length], ["failing", "Needs attention", failing], ["coverage", "Coverage gaps", incomplete]] as const).map(([key, label, count]) =>
              <button key={key} type="button" aria-pressed={focus===key} onClick={()=>selectFocus(key)}>{label}<b>{count}</b></button>)}
          </div>}
        </header>
        {ready&&<div className="report-directory-controls">
          {([["incidents","Active incidents",totals.incidents],["errors","Open issues",totals.errors],["monitors","Monitors down",totals.monitors]] as const).map(([key,label,value])=>
            <button key={key} type="button" aria-pressed={focus===key} onClick={()=>selectFocus(focus===key?"organizations":key)}>{label} <b>{value}</b></button>)}
          {totals.degraded>0&&<span>{formatCount(totals.degraded, "monitor", "monitors")} pending confirmation</span>}
        </div>}
        {["incidents","errors","monitors"].includes(focus) && <div className="directory-selection" role="status">{focusDescription(focus)} <button type="button" className="text-action" onClick={()=>selectFocus("organizations")}>Clear Filter</button></div>}
        <div className="directory-columns" aria-hidden="true"><span>Organization</span><span>Coverage</span><span>Open problems</span><span>Last signal</span></div>
        <ul className="directory-list">
          {filteredOrganizations.map(({organization,health}) => <li key={organization.id}><Link className="directory-row" href={`/org/${organization.slug}`}>
            <span className="directory-identity"><span className="org-monogram">{organization.displayName.slice(0,2).toUpperCase()}</span>
              <span><strong>{organization.displayName}</strong><small>{[roleLabel(organization.role), health && formatCount(health.systems,"system","systems"), health && formatCount(health.servers,"server","servers")].filter(Boolean).join(" · ")}</small></span></span>
            <span className="directory-facts"><span className="fact-label">Coverage</span>
              <b className={health && health.signalCoverage.fresh < health.signalCoverage.total ? "lagging" : ""}>{collectionLabel(health)}</b>
              {health && (health.signalCoverage.stale > 0 || health.signalCoverage.missing > 0) && <small>{[health.signalCoverage.stale && formatCount(health.signalCoverage.stale,"delayed","delayed"), health.signalCoverage.missing && `${health.signalCoverage.missing} no reading`].filter(Boolean).join(" · ")}</small>}
            </span>
            <span className="directory-facts"><span className="fact-label">Open problems</span><b className={health && matchesFocus("failing", health) ? "has-events" : ""}>{occurrenceLabel(health)}</b></span>
            <span className="directory-time"><Clock3/><span><span className="fact-label">Last signal </span><b>{health ? lastSignalLabel(health.signalCoverage.latestSignalAt) : "Unavailable"}</b></span></span>
            <ArrowRight className="directory-arrow"/>
          </Link></li>)}
          {!filteredOrganizations.length&&<li className="dashboard-panel-empty"><ShieldCheck/><strong>{organizations.length?"No organizations match this filter":"No linked organizations"}</strong><p>{organizations.length?"Choose a different filter to see more organizations.":"Ask an administrator to link this account to an organization."}</p>{organizations.length>0&&<button className="text-action" type="button" onClick={()=>selectFocus("organizations")}>Show all</button>}</li>}
        </ul>
      </section>

      {ready && signals.length > 0 && <section className="dashboard-panel attention-panel consolidated-signals">
        <div className="dashboard-panel-heading"><h2>Errors and monitors that require attention</h2></div>
        <div className="signal-ledger">
          <div className="signal-ledger-head"><span>Resource</span><span>Signal</span><span>Organization</span></div>
          {signals.map(signal=><Link className="signal-ledger-row" href={signal.href} key={signal.key}><span><i className={`signal-dot ${signal.tone}`}/><strong>{signal.title}</strong><small>{signal.context}</small></span><b className={`signal-chip ${signal.tone}`}>{signal.label}</b><span>{signal.organization}<ArrowRight/></span></Link>)}
        </div>
      </section>}
    </>}
    </div>
  </AppShell>;
}

function relevantSignals(summary:DashboardSummary){
  const slugByOrganization=new Map(summary.organizations.map(item=>[item.id,item.slug]));
  return [
    ...summary.topIssues.map(item=>({key:`issue-${item.id}`,priority:0,at:item.lastSeen,href:`/org/${slugByOrganization.get(item.organizationId)}/errors?status=OPEN&issueId=${item.id}`,title:item.title,context:`${item.systemName} · ${item.environmentName}`,label:`${item.retainedOccurrences.toLocaleString("en-US")} with retained event`,tone:"down",organization:item.organizationName})),
    ...summary.topMonitors.map(item=>({key:`monitor-${item.id}`,priority:item.state==="DOWN"?0:1,at:item.lastCheckedAt??"",href:`/org/${slugByOrganization.get(item.organizationId)}/monitors?state=${item.state}&monitorId=${item.id}`,title:item.name,context:`${item.systemName} · ${item.environmentName}`,label:monitorStateLabels[item.state],tone:item.state.toLowerCase(),organization:item.organizationName})),
  ].filter(item=>!item.href.includes("/undefined/")).sort((left,right)=>left.priority-right.priority||signalTime(right.at)-signalTime(left.at)).slice(0,5);
}

function matchesFocus(focus:Focus, health?:OrganizationHealth) {
  if (focus === "organizations") return true;
  if (focus === "coverage") return !health || health.signalCoverage.total === 0 || health.signalCoverage.fresh < health.signalCoverage.total;
  if (!health) return false;
  switch (focus) {
    case "incidents": return health.openIncidents > 0;
    case "errors": return health.openIssues > 0;
    case "monitors": return health.monitorsDown > 0;
    case "failing": return health.openIssues + health.openIncidents + health.monitorsDown + health.monitorsDegraded > 0;
  }
}
function priority(health?:OrganizationHealth) {
  if (health && (health.openIncidents || health.monitorsDown || health.openIssues)) return 0;
  if (health?.monitorsDegraded) return 1;
  return matchesFocus("coverage", health) ? 2 : 3;
}
function parseFocus(value:string|null):Focus|null {
  switch (value) {
    case "incidents": case "errors": case "monitors": case "failing": case "coverage": case "organizations": return value;
    default: return null;
  }
}
function focusDescription(focus:Focus) {
  if (focus === "errors") return "Organizations with open issues";
  if (focus === "incidents") return "Organizations with active incidents";
  return "Organizations with unavailable monitors";
}
function collectionLabel(health?:OrganizationHealth) {
  if (!health) return "Summary not available";
  const {fresh,total} = health.signalCoverage;
  if (!total) return "No sources configured";
  if (fresh === total) return formatCount(total, "source reporting", "sources reporting");
  return `${fresh} of ${formatCount(total, "source reporting", "sources reporting")}`;
}
function occurrenceLabel(health?:OrganizationHealth) {
  if (!health) return "Summary not available";
  const {openIncidents, openIssues, monitorsDown, monitorsDegraded} = health;
  return [
    openIncidents && formatCount(openIncidents,"active incident","active incidents"),
    openIssues && formatCount(openIssues,"open issue","open issues"),
    monitorsDown && formatCount(monitorsDown,"monitor down","monitors down"),
    monitorsDegraded && formatCount(monitorsDegraded,"monitor pending confirmation","monitors pending confirmation"),
  ].filter(Boolean).join(" · ") || "No open problems";
}
function roleLabel(role:Organization["role"]){return {ADMIN:"Admin",OPERATOR:"Operator",VIEWER:"Viewer"}[role]}
function lastSignalLabel(value?:string){if(!value)return"No readings";const minutes=Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/60000));if(minutes<1)return"Now";if(minutes<60)return`Last ${minutes} min`;const hours=Math.floor(minutes/60);if(hours<24)return`Last ${hours} h`;return`${new Intl.DateTimeFormat("en-US",{dateStyle:"short",timeStyle:"short"}).format(new Date(value))}`}
function signalTime(value:string){const parsed=Date.parse(value);return Number.isNaN(parsed)?0:parsed}
function message(reason:unknown,fallback:string){return reason instanceof Error?reason.message:fallback}
