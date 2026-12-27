"use client";

/* THESIS: disponibilidade é uma sequência confirmada de leituras, não um ponto verde instantâneo. */
import { InvestigateLink } from "@/components/investigate-link";
import { AlertTriangle, Boxes, CheckCircle2, Clock3, HeartPulse, Play, Plus, RefreshCw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { RemoteInventorySelect } from "@/components/remote-inventory-select";
import { apiFetch } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { Page, SystemItem, TenantRole } from "@/lib/inventory";
import { HttpMonitor, MonitorHistory, MonitorState, monitorStateLabels } from "@/lib/monitoring";

type Tenant={role:TenantRole};
type Me={platformRole?:"PLATFORM_ADMIN"};

export default function MonitorsPage(){
  const {slug}=useParams<{slug:string}>();
  const router=useRouter();
  const searchParams=useSearchParams();
  const confirmAction=useConfirmDialog();
  const filterState=parseState(searchParams.get("state"));
  const filterSystemId=searchParams.get("systemId")??"";
  const requestedMonitorId=searchParams.get("monitorId");
  const [tenant,setTenant]=useState<Tenant|null>(null);
  const [me,setMe]=useState<Me|null>(null);
  const [systems,setSystems]=useState<SystemItem[]>([]);
  const [monitors,setMonitors]=useState<HttpMonitor[]>([]);
  const [focusedMonitor,setFocusedMonitor]=useState<HttpMonitor|null>(null);
  const [focusedHistory,setFocusedHistory]=useState<MonitorHistory|null>(null);
  const [showForm,setShowForm]=useState(false);
  const page=pageFromSearch(searchParams);
  const [totalPages,setTotalPages]=useState(0);
  const [totalElements,setTotalElements]=useState(0);
  const [reload,setReload]=useState(0);
  const [contextReload,setContextReload]=useState(0);
  const [selectedSystem,setSelectedSystem]=useState("");
  const [contextLoading,setContextLoading]=useState(true);
  const [listLoading,setListLoading]=useState(true);
  const [focusLoading,setFocusLoading]=useState(false);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [contextError,setContextError]=useState("");
  const [listError,setListError]=useState("");
  const [focusError,setFocusError]=useState("");
  const [historyError,setHistoryError]=useState("");
  const [notice,setNotice]=useState("");
  const [historyReload,setHistoryReload]=useState(0);
  const focusRef=useRef<HTMLElement>(null);
  const canEdit=tenant?.role==="ADMIN"||tenant?.role==="OPERATOR";
  const canDelete=tenant?.role==="ADMIN";
  const environments=useMemo(()=>systems.find(item=>item.id===selectedSystem)?.environments??[],[systems,selectedSystem]);
  const names=useMemo(()=>new Map(systems.map(system=>[system.id,system])),[systems]);

  useEffect(()=>{let active=true;Promise.resolve().then(()=>{if(!active)return;setContextLoading(true);setContextError("");return Promise.all([
    apiFetch<Tenant>(`/api/v1/orgs/${slug}`),apiFetch<Me>("/api/v1/me"),apiFetch<Page<SystemItem>>(`/api/v1/orgs/${slug}/systems?size=20&page=0`)
  ]).then(([organization,profile,inventory])=>{if(!active)return;setTenant(organization);setMe(profile);setSystems(inventory.content)})
    .catch(reason=>{if(active)setContextError(message(reason,"Unable to load monitor context."))})
    .finally(()=>{if(active)setContextLoading(false)})});return()=>{active=false}},[slug,contextReload]);

  useEffect(()=>{let active=true;Promise.resolve().then(()=>{if(!active)return;setListLoading(true);setListError("");return apiFetch<Page<HttpMonitor>>(monitorPath(slug,filterSystemId,filterState,page))
    .then(async result=>{if(!active)return;setMonitors(result.content);setTotalPages(result.totalPages);setTotalElements(result.totalElements);const related=await Promise.all(Array.from(new Set(result.content.map(item=>item.systemId))).map(id=>apiFetch<SystemItem>(`/api/v1/orgs/${slug}/systems/${id}`).catch(()=>undefined)));if(active)setSystems(current=>mergeSystems(current,related.filter((item):item is SystemItem=>Boolean(item))))})
    .catch(reason=>{if(active){setMonitors([]);setListError(message(reason,"Could not load monitors."))}})
    .finally(()=>{if(active)setListLoading(false)})});return()=>{active=false}},[slug,filterSystemId,filterState,page,reload]);

  useEffect(()=>{let active=true;if(!requestedMonitorId)return()=>{active=false};Promise.resolve().then(()=>{if(!active)return;setFocusLoading(true);setFocusError("");return apiFetch<HttpMonitor>(`/api/v1/orgs/${slug}/monitors/http/${requestedMonitorId}`)
    .then(monitor=>{if(!active)return;setFocusedMonitor(monitor);requestAnimationFrame(()=>focusRef.current?.focus())})
    .catch(reason=>{if(active)setFocusError(message(reason,"Could not open the selected monitor."))})
    .finally(()=>{if(active)setFocusLoading(false)})});return()=>{active=false}},[slug,requestedMonitorId]);

  useEffect(()=>{let active=true;if(!requestedMonitorId)return()=>{active=false};Promise.resolve().then(()=>{if(!active)return;setFocusedHistory(null);setHistoryLoading(true);setHistoryError("");return apiFetch<MonitorHistory>(`/api/v1/orgs/${slug}/monitors/http/${requestedMonitorId}/history?size=10`)
    .then(history=>{if(active)setFocusedHistory(history)})
    .catch(reason=>{if(active)setHistoryError(message(reason,"Could not load recent history."))})
    .finally(()=>{if(active)setHistoryLoading(false)})});return()=>{active=false}},[slug,requestedMonitorId,historyReload]);

  async function create(event:FormEvent<HTMLFormElement>){event.preventDefault();setSaving(true);setListError("");setNotice("");const form=event.currentTarget;const data=new FormData(form);try{await apiFetch<HttpMonitor>(`/api/v1/orgs/${slug}/monitors/http`,{method:"POST",body:JSON.stringify({systemId:data.get("systemId"),environmentId:data.get("environmentId"),name:data.get("name"),url:data.get("url"),method:data.get("method"),intervalSeconds:Number(data.get("intervalSeconds")),timeoutMs:Number(data.get("timeoutMs")),expectedStatus:Number(data.get("expectedStatus")),enabled:true})});replaceUrl(filterState,0,null);setReload(value=>value+1);setShowForm(false);setNotice("Monitor created. First reading is scheduled.")}catch(reason){setListError(message(reason,"Unable to create monitor."))}finally{setSaving(false)}}
  async function run(monitor:HttpMonitor){setListError("");setNotice("");try{const updated=await apiFetch<HttpMonitor>(`/api/v1/orgs/${slug}/monitors/http/${monitor.id}/run`,{method:"POST"});if(focusedMonitor?.id===updated.id)setFocusedMonitor(updated);setNotice(`New check for ${monitor.name} solicitada.`)}catch(reason){setListError(message(reason,"Could not request a check."))}}
  async function toggle(monitor:HttpMonitor){setListError("");try{const updated=await apiFetch<HttpMonitor>(`/api/v1/orgs/${slug}/monitors/http/${monitor.id}`,{method:"PUT",body:JSON.stringify({...monitor,enabled:!monitor.enabled})});setMonitors(current=>current.map(item=>item.id===updated.id?updated:item));if(focusedMonitor?.id===updated.id)setFocusedMonitor(updated);if(filterState&&updated.state!==filterState)setReload(value=>value+1)}catch(reason){setListError(message(reason,"Unable to change monitor."))}}
  async function remove(monitor:HttpMonitor){if(!await confirmAction({title:"Delete HTTP monitor?",description:`The monitor ${monitor.name} The technical history already retained remains available until it expires.`,confirmLabel:"Delete monitor",tone:"danger"}))return;setListError("");try{await apiFetch<void>(`/api/v1/orgs/${slug}/monitors/http/${monitor.id}`,{method:"DELETE"});if(requestedMonitorId===monitor.id)replaceUrl(filterState,page,null);if(monitors.length===1&&page>0)replaceUrl(filterState,page-1,null);else setReload(value=>value+1)}catch(reason){setListError(message(reason,"Unable to delete monitor."))}}

  function replaceUrl(state:MonitorState|null,nextPage:number,monitorId:string|null,systemId=filterSystemId){const parameters=new URLSearchParams();if(systemId)parameters.set("systemId",systemId);if(state)parameters.set("state",state);if(nextPage>0)parameters.set("page",String(nextPage));if(monitorId)parameters.set("monitorId",monitorId);const query=parameters.toString();router.replace(query?`/org/${slug}/monitors?${query}`:`/org/${slug}/monitors`,{scroll:false})}

  return <AppShell platformAdmin={me?.platformRole==="PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header"><div><h1>HTTP monitors</h1></div>{canEdit&&systems.length>0&&<button className="primary-button" aria-expanded={showForm} onClick={()=>setShowForm(value=>!value)}><Plus size={16}/>{showForm?"Close":"New monitor"}</button>}</header>
    {contextError&&<div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Unavailable context</strong><p>{contextError}</p></div><button className="secondary-button" type="button" onClick={()=>setContextReload(value=>value+1)}><RefreshCw/>Try again</button></div>}
    {notice&&<p className="success-message" aria-live="polite"><CheckCircle2 size={16}/>{notice}</p>}

    {showForm&&<form className="guided-form monitor-form" onSubmit={create}><section className="form-section"><div className="form-section-heading"><HeartPulse/><div><h2>Destination and reading policy</h2><p>Local networks, loopback and cloud metadata are blocked. Use a dedicated public endpoint without URL credentials.</p></div></div><div className="form-grid two-columns">
      <RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="System" name="systemId" required value={selectedSystem} initialOptions={systems} onSelect={(id,item)=>{if(item)setSystems(current=>mergeSystems(current,[item]));setSelectedSystem(id)}}/>
      <Field label="Environment" help="Production, staging or another monitored environment."><select name="environmentId" required><option value="">Select</option>{environments.map(environment=><option value={environment.id} key={environment.id}>{environment.name}</option>)}</select></Field>
      <Field label="Monitor name" help="Identify the purpose, for example “public IPA”."><input name="name" required maxLength={160}/></Field>
      <Field label="Public URL" help="HTTPS is recommended; redirects are also validated."><input name="url" required type="url" maxLength={2000} placeholder="https://api.example.test/health"/></Field>
      <Field label="Method" help="GET is the default. HEAD skips the body when supported."><select name="method" defaultValue="GET"><option>GET</option><option>HEAD</option></select></Field>
      <Field label="Expected status" help="Reading is only successful when the code is exactly this."><input name="expectedStatus" type="number" min="100" max="599" defaultValue="200" required/></Field>
      <Field label="Interval" help="Frequency between 30 seconds and 24 hours."><select name="intervalSeconds" defaultValue="60"><option value="30">30 seconds</option><option value="60">1 minute</option><option value="300">5 minutes</option><option value="900">15 minutes</option></select></Field>
      <Field label="Timeout" help="Maximum limit of 10 seconds and always less than the interval."><select name="timeoutMs" defaultValue="5000"><option value="2000">2 seconds</option><option value="5000">5 seconds</option><option value="10000">10 seconds</option></select></Field>
    </div></section><div className="wizard-actions"><button className="primary-button" disabled={saving}>{saving?"Creating…":"Create and schedule"}</button></div></form>}

    <section className="monitor-filter-bar" aria-label="Monitor filter"><RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="System" value={filterSystemId} allLabel="All systems" initialOptions={systems} onSelect={(id,item)=>{if(item)setSystems(current=>mergeSystems(current,[item]));replaceUrl(filterState,0,null,id)}}/><label><span>Status</span><select value={filterState??""} onChange={event=>{const next=parseState(event.target.value);replaceUrl(next,0,null)}}><option value="">All states</option><option value="DOWN">Unavailable</option><option value="DEGRADED">Pending confirmation</option><option value="UP">Available</option><option value="UNKNOWN">No reading or paused</option></select></label><span aria-live="polite">{listError ? "Count unavailable" : listLoading ? "Updating…" : formatCount(totalElements,"monitor","monitors")}</span></section>

    {requestedMonitorId&&(focusLoading||focusError||focusedMonitor?.id===requestedMonitorId)&&<section ref={focusRef} tabIndex={-1} className="monitor-focus-panel" aria-labelledby="focused-monitor-title"><header><div><span>Selected monitor</span>{focusedMonitor?.id===requestedMonitorId&&<InvestigateLink slug={slug} focus={focusedMonitor.id} systemId={focusedMonitor.systemId}/>}<strong id="focused-monitor-title">{focusedMonitor?.id===requestedMonitorId?focusedMonitor.name:"Opening monitor"}</strong></div><button className="icon-button" type="button" aria-label="Close selected monitor" onClick={()=>replaceUrl(filterState,page,null)}><X/></button></header>{focusLoading&&<div className="loading-state" aria-live="polite"><span/>Loading monitor…</div>}{focusError&&<div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Monitor unavailable</strong><p>{focusError}</p></div><button className="text-action" type="button" onClick={()=>replaceUrl(filterState,page,null)}>Close</button></div>}{focusedMonitor?.id===requestedMonitorId&&<MonitorFocus monitor={focusedMonitor} system={names.get(focusedMonitor.systemId)} history={focusedHistory} historyLoading={historyLoading} historyError={historyError} retryHistory={()=>setHistoryReload(value=>value+1)}/>}</section>}

    {listError&&<div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>List unavailable</strong><p>{listError}</p></div><button className="secondary-button" type="button" onClick={()=>setReload(value=>value+1)}><RefreshCw/>Try again</button></div>}
    {(contextLoading||listLoading)&&<div className="loading-state" aria-live="polite"><span/>Loading monitors…</div>}
    {!listLoading&&!listError&&<section className="monitor-list" aria-label="HTTP monitors">{monitors.map(monitor=>{const system=names.get(monitor.systemId);const environment=system?.environments.find(item=>item.id===monitor.environmentId);const visualState=monitor.enabled?monitor.state.toLowerCase():"paused";return <article className={`monitor-row ${monitor.enabled?"":"paused"} ${requestedMonitorId===monitor.id?"selected":""}`} key={monitor.id}><span className={`monitor-state ${visualState}`}>{monitor.enabled?stateIcon(monitor.state):<Clock3/>}</span><div className="monitor-identity"><div><h2><button className="monitor-open-button" type="button" onClick={()=>replaceUrl(filterState,page,monitor.id)}>{monitor.name}</button></h2><span className={`state-label ${visualState}`}>{monitor.enabled?monitorStateLabels[monitor.state]:"Paused"}</span></div><small>{system?.name??"System"} · {environment?.name??"Environment"}</small></div><dl><div><dt>{monitor.enabled?"Last check":"Last check before pause"}</dt><dd>{monitor.lastCheckedAt?formatDate(monitor.lastCheckedAt):"Waiting"}</dd></div><div><dt>Response time</dt><dd>{monitor.lastResponseTimeMs!=null?`${monitor.lastResponseTimeMs} ms`:"—"}</dd></div></dl>{canEdit&&<details className="monitor-more"><summary aria-label={`Actions for ${monitor.name}`}>Actions</summary><div className="monitor-actions"><button className="icon-button" aria-label={`Run ${monitor.name} now`} title="Run now" onClick={()=>run(monitor)} disabled={!monitor.enabled}><Play/></button><button className="text-action" onClick={()=>toggle(monitor)}>{monitor.enabled?"Pause":"Enable"}</button>{canDelete&&<button className="icon-button danger" aria-label={`Delete monitor ${monitor.name}`} title="Delete monitor" onClick={()=>remove(monitor)}><Trash2/></button>}</div></details>}</article>})}{!monitors.length&&systems.length>0&&<div className="empty-state empty-state-bordered"><HeartPulse/><h2>No monitors match this filter</h2><p>{filterState?"Choose another state or show all monitors.":"HTTP verifications of this organization will appear here."}</p>{filterState&&<button className="secondary-button" type="button" onClick={()=>replaceUrl(null,0,null)}>Show all</button>}</div>}{!systems.length&&!contextLoading&&<div className="empty-state empty-state-bordered"><Boxes/><h2>Register a system first</h2><p>Each monitor needs a system and an environment.</p>{canEdit&&<Link className="primary-button" href={`/org/${slug}/systems/new`}><Plus size={17}/> Register system</Link>}</div>}</section>}
    {!listLoading&&!listError&&totalPages>1&&<nav className="pagination" aria-label="Monitor pagination"><button className="secondary-button" disabled={page===0} onClick={()=>replaceUrl(filterState,page-1,requestedMonitorId)}>Prev</button><span>Page {page+1} of {totalPages}</span><button className="secondary-button" disabled={page+1>=totalPages} onClick={()=>replaceUrl(filterState,page+1,requestedMonitorId)}>Next</button></nav>}
  </AppShell>;
}

function MonitorFocus({monitor,system,history,historyLoading,historyError,retryHistory}:{monitor:HttpMonitor;system?:SystemItem;history:MonitorHistory|null;historyLoading:boolean;historyError:string;retryHistory:()=>void}){const environment=system?.environments.find(item=>item.id===monitor.environmentId);const visualState=monitor.enabled?monitor.state.toLowerCase():"paused";return <div className="monitor-focus-content"><div className="monitor-focus-body"><div><span className={`state-label ${visualState}`}>{monitor.enabled?monitorStateLabels[monitor.state]:"Paused"}</span><p>{monitor.url}</p><small>{system?.name??"System"} · {environment?.name??"Environment"} · {monitor.method} · Expected HTTP status {monitor.expectedStatus}</small></div><dl><div><dt>Last check</dt><dd>{monitor.lastCheckedAt?formatDate(monitor.lastCheckedAt):"Waiting"}</dd></div><div><dt>Response time</dt><dd>{monitor.lastResponseTimeMs!=null?`${monitor.lastResponseTimeMs} ms`:"—"}</dd></div><div><dt>HTTP</dt><dd>{monitor.lastHttpStatus??"—"}</dd></div><div><dt>Next check</dt><dd>{formatDate(monitor.nextRunAt)}</dd></div></dl>{monitor.lastError&&<p className="monitor-focus-error">{monitor.lastError}</p>}</div><section className="monitor-history" aria-labelledby="monitor-history-title"><header><div><h2 id="monitor-history-title">Recent checks</h2><p>Checks from the latest to the oldest.</p></div>{history&&<span>Query for {formatTime(history.generatedAt)}</span>}</header>{historyLoading&&<div className="loading-state" aria-live="polite"><span/>Loading history…</div>}{historyError&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>History unavailable</strong><p>{historyError} The current state above remains accessible.</p></div><button className="text-action" type="button" onClick={retryHistory}>Try again</button></div>}{history&&!historyLoading&&<div className="monitor-history-list">{history.executions.map(execution=><article key={execution.id}><span className={`monitor-history-state ${execution.status.toLowerCase()}`}>{execution.status==="UP"?<CheckCircle2/>:<AlertTriangle/>}{execution.status==="UP"?"Success":"Failure"}</span><time dateTime={execution.timestamp}>{formatDate(execution.timestamp)}</time><strong>{execution.responseTimeMs.toLocaleString("en-US")} ms</strong><span>{execution.httpStatus?`HTTP ${execution.httpStatus}`:execution.error||"No HTTP response"}</span></article>)}{!history.executions.length&&<p className="evidence-empty">No executions have been retained for this monitor.</p>}</div>}</section></div>}
function Field({label,help,children}:{label:string;help:string;children:React.ReactNode}){return <label><span>{label}</span>{children}<small>{help}</small></label>}
function stateIcon(state:HttpMonitor["state"]){return state==="UP"?<CheckCircle2/>:state==="DOWN"?<AlertTriangle/>:state==="DEGRADED"?<RefreshCw/>:<Clock3/>}
function monitorPath(slug:string,systemId:string,state:MonitorState|null,page:number){const parameters=new URLSearchParams({size:"20",page:String(page)});if(systemId)parameters.set("systemId",systemId);if(state)parameters.set("state",state);return `/api/v1/orgs/${slug}/monitors/http?${parameters}`}
function parseState(value:string|null):MonitorState|null{return value==="UP"||value==="DOWN"||value==="DEGRADED"||value==="UNKNOWN"?value:null}
function pageFromSearch(searchParams:ReturnType<typeof useSearchParams>){const value=Number(searchParams.get("page")??0);return Number.isInteger(value)&&value>=0?value:0}
function formatDate(value:string){return new Intl.DateTimeFormat("en-US",{dateStyle:"short",timeStyle:"short"}).format(new Date(value))}
function formatTime(value:string){return new Intl.DateTimeFormat("en-US",{hour:"2-digit",minute:"2-digit"}).format(new Date(value))}
function message(reason:unknown,fallback:string){return reason instanceof Error?reason.message:fallback}
function mergeSystems(current:SystemItem[],incoming:SystemItem[]){return Array.from(new Map([...current,...incoming].map(item=>[item.id,item])).values())}
