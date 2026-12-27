"use client";

/*
THESIS: um erro agrupado é um padrão operacional com história, não um contador decorativo.
OWN-WORLD: mesmo papel técnico e divisores do ledger de Eventos; vermelho apenas para erro aberto.
STORY: recortar o domínio, reconhecer recorrência e declarar seu estado sem perder a evidência original.
FIRST VIEWPORT: título, relação com Eventos, filtros compactos e os padrões mais recentes.
FORM: extensão Operate do Evidence Ledger estabelecido.
*/

import { InvestigateLink } from "@/components/investigate-link";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clipboard, Filter, RefreshCw, Search, X } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { EventWorkspaceNav } from "@/components/event-workspace-nav";
import { RemoteInventorySelect } from "@/components/remote-inventory-select";
import { apiFetch } from "@/lib/api";
import { SystemItem } from "@/lib/inventory";
import { IssueEvidence, IssueItem, IssuePage, IssueStatus, issueStatusLabels } from "@/lib/issues";

type Tenant = { displayName: string; role: "ADMIN" | "OPERATOR" | "VIEWER" };
type Me = { platformRole?: "PLATFORM_ADMIN" };
type Filters = { systemId: string; environmentId: string; status: "" | IssueStatus; search: string };
const initialFilters: Filters = { systemId: "", environmentId: "", status: "OPEN", search: "" };

export default function ErrorsPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedIssueId = searchParams.get("issueId");
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [systems, setSystems] = useState<SystemItem[]>([]);
  const [draft, setDraft] = useState<Filters>(() => filtersFromSearch(searchParams));
  const appliedKey = filtersKey(searchParams);
  const applied = useMemo(() => filtersFromKey(appliedKey), [appliedKey]);
  const [result, setResult] = useState<IssuePage | null>(null);
  const page = pageFromSearch(searchParams);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [focusedIssue, setFocusedIssue] = useState<IssueItem | null>(null);
  const [focusedEvidence, setFocusedEvidence] = useState<IssueEvidence | null>(null);
  const [focusLoading, setFocusLoading] = useState(false);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [focusError, setFocusError] = useState("");
  const [evidenceError, setEvidenceError] = useState("");
  const [statusDraft, setStatusDraft] = useState<IssueStatus>("OPEN");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [contextKey, setContextKey] = useState(0);
  const focusRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) setDraft(current => sameFilters(current, applied) ? current : applied); });
    return () => { active = false; };
  }, [applied]);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Tenant>(`/api/v1/orgs/${slug}`),
      apiFetch<Me>("/api/v1/me"),
    ]).then(([organization, profile]) => {
      if (!active) return;
      setTenant(organization); setMe(profile);
    }).catch(reason => { if (active) setError(message(reason, "Could not load the context of the organization.")); });
    return () => { active = false; };
  }, [slug, contextKey]);

  useEffect(() => {
    let active = true;
    apiFetch<IssuePage>(issuePath(slug, applied, page)).then(value => {
      if (!active) return;
      setResult(value);
    }).catch(reason => {
      if (!active) return;
      setResult(null); setError(message(reason, "Could not load grouped errors."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, applied, page, refreshKey]);

  useEffect(() => {
    let active = true;
    if (!requestedIssueId) {
      Promise.resolve().then(() => { if (active) { setFocusedIssue(null); setFocusedEvidence(null); } });
      return () => { active = false; };
    }
    Promise.resolve().then(() => { if (!active) return; setFocusLoading(true); setFocusError(""); setNotice(""); return apiFetch<IssueItem>(`/api/v1/orgs/${slug}/issues/${requestedIssueId}`).then(issue => {
      if (!active) return;
      setFocusedIssue(issue); setStatusDraft(issue.status);
      requestAnimationFrame(() => focusRef.current?.focus());
    }).catch(reason => { if (active) setFocusError(message(reason, "Could not open selected error.")); })
      .finally(() => { if (active) setFocusLoading(false); }); });
    return () => { active = false; };
  }, [slug, requestedIssueId]);

  useEffect(() => {
    let active = true;
    if (!requestedIssueId) return () => { active = false; };
    Promise.resolve().then(() => { if (!active) return; setFocusedEvidence(null); setEvidenceLoading(true); setEvidenceError(""); return apiFetch<IssueEvidence>(`/api/v1/orgs/${slug}/issues/${requestedIssueId}/occurrences?size=5`)
      .then(value => { if (active) setFocusedEvidence(value); })
      .catch(reason => { if (active) setEvidenceError(message(reason, "Could not load recent occurrences.")); })
      .finally(() => { if (active) setEvidenceLoading(false); }); });
    return () => { active = false; };
  }, [slug, requestedIssueId, refreshKey]);

  const environments = useMemo(() => systems
    .filter(system => !draft.systemId || system.id === draft.systemId)
    .flatMap(system => system.environments.map(environment => ({ ...environment, systemName: system.name }))),
  [systems, draft.systemId]);
  const tags: Array<[string,Partial<Filters>]> = [];
  if (applied.systemId) tags.push([systems.find(s=>s.id===applied.systemId)?.name || "Selected system",{systemId:"",environmentId:""}]);
  if (applied.environmentId) tags.push([environments.find(e=>e.id===applied.environmentId)?.name || "Selected Environment",{environmentId:""}]);
  if (applied.search) tags.push(["Pattern · "+applied.search,{search:""}]);
  if (applied.status && applied.status!=="OPEN") tags.push([issueStatusLabels[applied.status],{status:"OPEN"}]);
  const canOperate = tenant !== null && tenant.role !== "VIEWER";

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const next = { ...draft };
    setLoading(true); setError(""); replaceUrl(next, 0, null);
  }

  function resetFilters() {
    setLoading(true); setError(""); setDraft(initialFilters); replaceUrl(initialFilters, 0, null);
  }

  async function changeStatus(event: FormEvent) {
    event.preventDefault();
    if (!focusedIssue || statusDraft === focusedIssue.status) return;
    setSavingId(focusedIssue.id); setError(""); setNotice("");
    try {
      const updated = await apiFetch<IssueItem>(`/api/v1/orgs/${slug}/issues/${focusedIssue.id}/status`, {
        method: "PATCH", body: JSON.stringify({ status: statusDraft }),
      });
      setFocusedIssue(updated); setStatusDraft(updated.status);
      setNotice(`Status changed to ${issueStatusLabels[updated.status]}.`);
      setLoading(true); replaceUrl(applied, 0, requestedIssueId); setRefreshKey(value => value + 1);
    } catch (reason) { setError(message(reason, "Could not change error status.")); }
    finally { setSavingId(null); }
  }

  async function copyEventId(eventId: string) {
    try { await navigator.clipboard.writeText(eventId); setNotice("Event ID copied."); }
    catch { setError("Could not copy the event ID. Select and copy it manually."); }
  }

  function replaceUrl(filters: Filters, nextPage: number, issueId: string | null) {
    const parameters = new URLSearchParams();
    if (filters.systemId) parameters.set("systemId", filters.systemId);
    if (filters.environmentId) parameters.set("environmentId", filters.environmentId);
    if (filters.status) parameters.set("status", filters.status);
    if (filters.search.trim()) parameters.set("q", filters.search.trim());
    if (nextPage > 0) parameters.set("page", String(nextPage));
    if (issueId) parameters.set("issueId", issueId);
    const query = parameters.toString();
    router.replace(query ? `/org/${slug}/errors?${query}` : `/org/${slug}/errors`, { scroll: false });
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header events-page-header">
      <div><h1>Issues</h1></div>
      <button className="secondary-button" type="button" disabled={loading} onClick={() => { setLoading(true); setError(""); replaceUrl(applied, 0, requestedIssueId); setRefreshKey(value => value + 1); }}><RefreshCw size={16} /> Refresh</button>
    </header>
    <EventWorkspaceNav tenantSlug={slug} />

    <form className="issue-filters" aria-label="Issue filters" onSubmit={applyFilters}>
      <div className="event-search-field"><Search size={17} aria-hidden="true" /><label><span>Search patterns</span><input value={draft.search} maxLength={200} placeholder="e.g. IllegalStateException" onChange={event => setDraft(value => ({ ...value, search: event.target.value }))} /></label></div>
      <label><span>Status</span><select value={draft.status} onChange={event => setDraft(value => ({ ...value, status: event.target.value as Filters["status"] }))}><option value="">All states</option>{Object.entries(issueStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="event-filter-actions"><button className="primary-button" type="submit"><Filter size={16} /> Apply Filters</button><button className="text-action" type="button" onClick={resetFilters}>Clear</button></div>
      <details className="issue-more-filters"><summary>System and environment{(draft.systemId || draft.environmentId) && ` (${[draft.systemId, draft.environmentId].filter(Boolean).length})`}</summary><div>
      <RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="System" value={draft.systemId} allLabel="All systems" initialOptions={systems} onSelect={(id, item) => { if (item) setSystems(current => [...current.filter(system => system.id !== item.id), item]); setDraft(value => ({ ...value, systemId: id, environmentId: "" })); }} />
      <label><span>Environment</span><select value={draft.environmentId} onChange={event => setDraft(value => ({ ...value, environmentId: event.target.value }))}><option value="">All environments</option>{environments.map(environment => <option key={environment.id} value={environment.id}>{environment.name} · {environment.systemName}</option>)}</select></label>
      </div></details>
    </form>
    {tags.length>0 && <div className="applied-tags" role="group" aria-label="Filters applied">
      {tags.map(([name,patch],i)=><button key={i} type="button" aria-label={"Remove filter "+name}
        onClick={()=>{setLoading(true);setError("");replaceUrl({...applied,...patch},0,null);}}>{name}<X size={14}/></button>)}
    </div>}


    {notice && <p className="success-message" role="status"><CheckCircle2 size={16}/>{notice}</p>}
    {error && <p className="form-error" role="alert">{error} <button type="button" onClick={() => { setLoading(true); setError(""); setContextKey(value => value + 1); setRefreshKey(value => value + 1); }}>Try again</button></p>}
    {requestedIssueId && (focusLoading || focusError || focusedIssue?.id === requestedIssueId) && <section ref={focusRef} tabIndex={-1} className="issue-focus-panel" aria-labelledby="focused-issue-title">
      <header><div><span>Selected evidence</span><strong id="focused-issue-title">{focusedIssue?.title ?? "Opening issue"}</strong></div><button className="icon-button" type="button" aria-label="Close selected evidence" onClick={() => replaceUrl(applied, page, null)}><X /></button></header>
      {focusLoading && <div className="loading-state" aria-live="polite"><span /> Loading evidence…</div>}
      {focusError && <div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Selected issue unavailable</strong><p>{focusError}</p></div><button className="text-action" type="button" onClick={() => replaceUrl(applied, page, null)}>Close</button></div>}
      {focusedIssue?.id === requestedIssueId && <><div className="issue-focus-body"><div><InvestigateLink slug={slug} systemId={focusedIssue.system.id} focus={focusedIssue.environment.id} at={focusedIssue.lastSeen} text="Investigate occurrence"/><span className={`issue-status ${focusedIssue.status.toLowerCase()}`}>{issueStatusLabels[focusedIssue.status]}</span><p>{focusedIssue.mainFrame || "No primary stack frame"}</p><small>{focusedIssue.system.name ?? focusedIssue.system.id} · {focusedIssue.environment.name ?? focusedIssue.environment.id}</small></div><dl><div><dt>Events</dt><dd>{focusedIssue.occurrences.toLocaleString("en-US")}</dd></div><div><dt>With retained event</dt><dd>{focusedIssue.retainedOccurrences.toLocaleString("en-US")}</dd></div><div><dt>First occurrence</dt><dd>{formatDate(focusedIssue.firstSeen)}</dd></div><div><dt>Last occurrence</dt><dd>{formatDate(focusedIssue.lastSeen)}</dd></div></dl></div>{canOperate&&<form className="issue-state-action" onSubmit={changeStatus}><label><span>New status</span><select value={statusDraft} onChange={event=>setStatusDraft(event.target.value as IssueStatus)}>{Object.entries(issueStatusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><div><small>The change is audited and only occurs after confirmation.</small><button className="primary-button" disabled={savingId===focusedIssue.id||statusDraft===focusedIssue.status}>{savingId===focusedIssue.id?"Applying…":"Apply status"}</button></div></form>}<section className="issue-occurrence-evidence" aria-labelledby="issue-occurrences-title"><header><div><h2 id="issue-occurrences-title">Recent occurrences</h2><p>Retained events, from the latest to the oldest.</p></div>{focusedEvidence&&<span>Query for {formatTime(focusedEvidence.generatedAt)}</span>}</header>{evidenceLoading&&<div className="loading-state" aria-live="polite"><span/>Loading occurrences…</div>}{evidenceError&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>Occurrences unavailable</strong><p>{evidenceError} The aggregate above remains valid.</p></div></div>}{focusedEvidence&&!evidenceLoading&&<>{focusedEvidence.latestStackTrace&&<div className="issue-latest-stack"><h3>Latest stack trace</h3><pre>{focusedEvidence.latestStackTrace}</pre></div>}<div className="issue-occurrence-list">{focusedEvidence.occurrences.map(occurrence=><article key={occurrence.eventId}><div><span className={`event-level ${occurrence.level.toLowerCase()}`}>{occurrence.level}</span><time dateTime={occurrence.timestamp}>{formatDate(occurrence.timestamp)}</time></div><p>{occurrence.message}</p><small>{occurrence.exceptionType||occurrence.source||"Unknown source"}{occurrence.host?` · ${occurrence.host}`:""}</small><button className="text-action" type="button" onClick={()=>copyEventId(occurrence.eventId)}><Clipboard size={15}/> Copy event ID</button></article>)}{!focusedEvidence.occurrences.length&&<p className="evidence-empty">No occurrences withheld were located. The aggregate may be awaiting reconciliation or have exceeded retention.</p>}</div></>}</section></>}
    </section>}
    <section className="issue-ledger" aria-label="Error patterns">
      <div className="issue-ledger-heading"><div><strong>Error groups</strong><span>{result ? `${result.totalElements.toLocaleString("en-US")} ${result.totalElements === 1 ? "pattern" : "patterns"}` : "Loading patterns"}</span></div><span aria-live="polite">{loading ? "Updating…" : "Most recent first"}</span></div>
      {loading && <div className="loading-state" aria-live="polite"><span /> Loading issues…</div>}
      {!loading && result && result.content.length > 0 && <div className="issue-list">{result.content.map(issue => <article className={`issue-row ${requestedIssueId===issue.id?"selected":""}`} key={issue.id}>
        <div className="issue-symbol" aria-hidden="true"><AlertTriangle /></div>
        <div className="issue-identity"><div><span className={`issue-status ${issue.status.toLowerCase()}`}>{issueStatusLabels[issue.status]}</span></div><h2><button className="issue-open-button" type="button" onClick={() => replaceUrl(applied, page, issue.id)}>{issue.title}</button></h2><p>{issue.mainFrame || "No primary stack frame"}</p><span>{issue.system.name ?? issue.system.id} · {issue.environment.name ?? issue.environment.id}</span></div>
        <dl className="issue-numbers"><div><dt>Events</dt><dd>{issue.occurrences.toLocaleString("en-US")}</dd></div><div><dt>With retained event</dt><dd>{issue.retainedOccurrences.toLocaleString("en-US")}</dd></div></dl>
        <dl className="issue-times"><div><dt>First occurrence</dt><dd><time dateTime={issue.firstSeen}>{formatDate(issue.firstSeen)}</time></dd></div><div><dt>Last occurrence</dt><dd><time dateTime={issue.lastSeen}>{formatDate(issue.lastSeen)}</time></dd></div></dl>
        {!canOperate && <span className="issue-readonly">Read only</span>}
      </article>)}</div>}
      {!loading && result && result.content.length === 0 && <div className="event-empty"><AlertTriangle /><h2>No issues found</h2><p>Change the filters or see the events received.</p></div>}
      {!loading && result && (result.totalPages > 1 || page > 0) && <nav className="event-pagination" aria-label="Issue pagination"><button type="button" className="secondary-button" disabled={page === 0} onClick={() => { const next=page-1;setLoading(true);setError("");replaceUrl(applied,next,requestedIssueId); }}><ChevronLeft size={16} /> Prev</button><span>Page {page + 1} of {Math.max(result.totalPages, 1)}</span><button type="button" className="secondary-button" disabled={page + 1 >= result.totalPages} onClick={() => { const next=page+1;setLoading(true);setError("");replaceUrl(applied,next,requestedIssueId); }}>Next <ChevronRight size={16} /></button></nav>}
    </section>
  </AppShell>;
}

function filtersFromSearch(searchParams: ReturnType<typeof useSearchParams>): Filters {
  return filtersFromValues(searchParams);
}

function filtersFromKey(key: string): Filters {
  return filtersFromValues(new URLSearchParams(key));
}

function filtersFromValues(searchParams: Pick<URLSearchParams, "get">): Filters {
  const status = searchParams.get("status");
  return {
    systemId: searchParams.get("systemId") ?? "",
    environmentId: searchParams.get("environmentId") ?? "",
    status: status === "OPEN" || status === "RESOLVED" || status === "IGNORED" ? status : "OPEN",
    search: searchParams.get("q") ?? "",
  };
}

function filtersKey(searchParams: ReturnType<typeof useSearchParams>) {
  const parameters = new URLSearchParams();
  for (const name of ["systemId", "environmentId", "status", "q"]) {
    const value = searchParams.get(name);
    if (value) parameters.set(name, value);
  }
  return parameters.toString();
}

function sameFilters(left: Filters, right: Filters) {
  return left.systemId === right.systemId && left.environmentId === right.environmentId
    && left.status === right.status && left.search === right.search;
}

function pageFromSearch(searchParams: ReturnType<typeof useSearchParams>) {
  const value = Number(searchParams.get("page") ?? 0);
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function issuePath(slug: string, filters: Filters, page: number) {
  const parameters = new URLSearchParams({ page: String(page), size: "50" });
  if (filters.systemId) parameters.set("systemId", filters.systemId);
  if (filters.environmentId) parameters.set("environmentId", filters.environmentId);
  if (filters.status) parameters.set("status", filters.status);
  if (filters.search.trim()) parameters.set("q", filters.search.trim());
  return `/api/v1/orgs/${slug}/issues?${parameters}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function message(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}
