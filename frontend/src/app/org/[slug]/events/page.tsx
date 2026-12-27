"use client";
import { InvestigateLink } from "@/components/investigate-link";
import Link from "next/link";

/*
THESIS: eventos formam um livro-caixa operacional pesquisável, não uma grade de métricas.
OWN-WORLD: papel técnico, divisores minerais, carvão e cor somente para nível, foco e ação.
STORY: filtrar o sinal, percorrer o fluxo e abrir evidência sem perder o contexto da busca.
*/

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, Filter, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { EventWorkspaceNav } from "@/components/event-workspace-nav";
import { RemoteInventorySelect } from "@/components/remote-inventory-select";
import { apiFetch } from "@/lib/api";
import { EventDetail, EventItem, EventLevel, EventPage, eventLevelLabels } from "@/lib/events";
import { SystemItem } from "@/lib/inventory";

type Me = { platformRole?: "PLATFORM_ADMIN" };
type Tenant = { displayName: string };
type RangeKey = "1h" | "6h" | "24h" | "7d" | "30d";
type Filters = { systemId: string; environmentId: string; levels: EventLevel[]; range: RangeKey; host: string; source: string; search: string; };
type AppliedFilters = Filters & { anchor: string };

const features = tableFeatures({});
const columnHelper = createColumnHelper<typeof features, EventItem>();
const EMPTY_EVENTS: EventItem[] = [];
const initialFilters: Filters = { systemId: "", environmentId: "", levels: [], range: "24h", host: "", source: "", search: "" };

export default function EventsPage() {
  const { slug } = useParams<{ slug: string }>();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [initialAnchor] = useState(() => new Date().toISOString());
  const appliedKey = eventFiltersKey(searchParams, initialAnchor);
  const applied = useMemo(() => appliedFromKey(appliedKey), [appliedKey]);
  const cursor = searchParams.get("cursor");
  const cursorHistory = searchParams.getAll("trail");
  const currentPage = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  const selectedEventId = searchParams.get("event");
  const selectedEnvironmentId = searchParams.get("environment");
  const selectedKey = selectedEventId && selectedEnvironmentId ? `${selectedEnvironmentId}/${selectedEventId}` : null;
  const advancedOpen = searchParams.get("advanced") === "1";
  const [me, setMe] = useState<Me | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [systems, setSystems] = useState<SystemItem[]>([]);
  const [draft, setDraft] = useState<Filters>(() => filtersFromSearch(searchParams));
  const [page, setPage] = useState<EventPage | null>(null);
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailWidth,setDetailWidth] = useState(36);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const detailRef = useRef<HTMLElement>(null);
  const returnFocus = useRef(false);
  const detailTriggerRef = useRef("");

  useEffect(() => {
    if (searchParams.get("anchor")) return;
    const parameters = new URLSearchParams(searchParams.toString());
    parameters.set("anchor", initialAnchor);
    window.history.replaceState(null, "", `${pathname}?${parameters.toString()}`);
  }, [initialAnchor, pathname, searchParams]);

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
  }, [slug]);

  useEffect(() => {
    let active = true;
    apiFetch<EventPage>(eventPath(slug, applied, cursor)).then(result => {
      if (active) setPage(result);
    }).catch(reason => {
      if (!active) return;
      setPage(null); setError(message(reason, "Could not load events."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, applied, cursor, refreshKey]);

  useEffect(() => {
    let active = true;
    if (!selectedEventId || !selectedEnvironmentId) {
      if (returnFocus.current) {
        returnFocus.current = false;
        const key = detailTriggerRef.current;
        requestAnimationFrame(() => {
          const targets = document.querySelectorAll<HTMLButtonElement>("[data-event-key]");
          Array.from(targets).find(button => button.dataset.eventKey===key && button.offsetWidth)?.focus();
        });
      }
      Promise.resolve().then(() => { if (active) setDetail(null); });
      return () => { active = false; };
    }
    Promise.resolve().then(() => {
      if (!active) return;
      setDetailLoading(true); setDetail(null); setError("");
      return apiFetch<EventDetail>(`/api/v1/orgs/${slug}/events/${encodeURIComponent(selectedEventId)}?environmentId=${encodeURIComponent(selectedEnvironmentId)}`)
        .then(value => { if (active) { setDetail(value); requestAnimationFrame(() => detailRef.current?.focus()); } })
        .catch(reason => { if (active) setError(message(reason, "Unable to open event.")); })
        .finally(() => { if (active) setDetailLoading(false); });
    });
    return () => { active = false; };
  }, [slug, selectedEventId, selectedEnvironmentId]);

  const environments = useMemo(() => systems
    .filter(system => !draft.systemId || system.id === draft.systemId)
    .flatMap(system => system.environments.map(environment => ({ ...environment, systemName: system.name }))), [systems, draft.systemId]);

  const replaceUrl = useCallback((mutate: (parameters: URLSearchParams) => void, history: "push" | "replace" = "replace") => {
    // Preserve the latest filter and cursor even when two actions occur before React renders.
    const parameters = new URLSearchParams(window.location.search);
    mutate(parameters);
    const url = parameters.size ? `${pathname}?${parameters.toString()}` : pathname;
    if (history === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, [pathname]);

  const openDetail = useCallback((eventId: string, environmentId: string) => {
    detailTriggerRef.current = environmentId + "/" + eventId;
    replaceUrl(parameters => { parameters.set("event", eventId); parameters.set("environment", environmentId); }, "push");
  }, [replaceUrl]);

  const closeDetail = useCallback(() => {
    replaceUrl(parameters => { parameters.delete("event"); parameters.delete("environment"); });
    returnFocus.current = true;
  }, [replaceUrl]);

  const columns = useMemo(() => columnHelper.columns([
    columnHelper.accessor("timestamp", { header: "Time", cell: info => <time dateTime={info.getValue()}>{formatTimestamp(info.getValue())}</time> }),
    columnHelper.accessor("level", { header: "Level", cell: info => <span className={`event-level ${info.getValue().toLowerCase()}`}>{eventLevelLabels[info.getValue()]}</span> }),
    columnHelper.accessor("message", { header: "Message", cell: info => <button type="button" className="event-open-button" aria-expanded={`${info.row.original.environment.id}/${info.row.original.id}` === selectedKey} aria-controls="event-detail" data-event-key={info.row.original.environment.id+"/"+info.row.original.id} onClick={() => openDetail(info.row.original.id, info.row.original.environment.id)}><span>{info.getValue()}</span></button> }),
    columnHelper.accessor(event => event.system.name ?? event.system.id, { id:"system", header:"System and source", cell: info => {
      const row = info.row.original;
      return <div className="event-context"><strong>{info.getValue()}</strong><small>{[row.environment.name ?? row.environment.id, row.host, row.source].filter(Boolean).join(" · ")}</small></div>;
    }}),
  ]), [openDetail, selectedKey]);
  const table = useTable({ features, columns, data: page?.items ?? EMPTY_EVENTS });

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setLoading(true); setError(""); setDetail(null);
    replaceUrl(parameters => writeFilters(parameters, draft, new Date().toISOString()));
  }

  function changeApplied(filters: Filters) {
    setLoading(true); setError(""); setDraft(filters); setDetail(null);
    replaceUrl(parameters => writeFilters(parameters,filters,new Date().toISOString()));
  }

  function resetFilters() {
    setLoading(true); setError(""); setDraft(initialFilters); setDetail(null);
    replaceUrl(parameters => writeFilters(parameters, initialFilters, new Date().toISOString()));
  }

  function refresh() {
    setLoading(true); setError("");
    replaceUrl(parameters => { parameters.set("anchor", new Date().toISOString()); clearNavigation(parameters); });
  }

  function nextPage() {
    if (!page?.nextCursor) return;
    setLoading(true); setError(""); setDetail(null);
    replaceUrl(parameters => {
      if (cursor) parameters.append("trail", cursor);
      else parameters.append("trail", "__first__");
      parameters.set("cursor", page.nextCursor!);
      parameters.set("page", String(currentPage + 1));
      parameters.delete("event"); parameters.delete("environment");
    }, "push");
  }

  function previousPage() {
    setLoading(true); setError(""); setDetail(null);
    replaceUrl(parameters => {
      const trail = parameters.getAll("trail");
      const previous = trail.pop();
      parameters.delete("trail");
      trail.forEach(value => parameters.append("trail", value));
      if (previous && previous !== "__first__") parameters.set("cursor", previous); else parameters.delete("cursor");
      parameters.set("page", String(Math.max(1, currentPage - 1)));
      parameters.delete("event"); parameters.delete("environment");
    }, "push");
  }

  function toggleLevel(level: EventLevel) {
    setDraft(current => ({ ...current, levels: current.levels.includes(level) ? current.levels.filter(value => value !== level) : [...current.levels, level] }));
  }

  function toggleAdvanced() {
    replaceUrl(parameters => advancedOpen ? parameters.delete("advanced") : parameters.set("advanced", "1"));
  }

  const tags: Array<[string,Partial<Filters>]> = [];
  if (applied.systemId) tags.push([systems.find(s=>s.id===applied.systemId)?.name || "Selected system",{systemId:"",environmentId:""}]);
  if (applied.environmentId) tags.push([environments.find(e=>e.id===applied.environmentId)?.name || "Selected Environment",{environmentId:""}]);
  if (applied.search) tags.push(["Message · "+applied.search,{search:""}]);
  if (applied.host) tags.push(["Host · "+applied.host,{host:""}]);
  if (applied.source) tags.push(["Source · "+applied.source,{source:""}]);
  if (applied.range!=="24h") tags.push([applied.range,{range:"24h"}]);
  for (const level of applied.levels) tags.push([eventLevelLabels[level],{levels:applied.levels.filter(item=>item!==level)}]);

  const secondaryCount = [draft.host, draft.source, draft.systemId, draft.environmentId, ...draft.levels].filter(Boolean).length;
  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header events-page-header"><div><h1>Events</h1></div><button className="secondary-button" type="button" onClick={refresh} disabled={loading}><RefreshCw size={16}/>Refresh</button></header>
    <EventWorkspaceNav tenantSlug={slug}/>

    <form className="event-filters" onSubmit={applyFilters}>
      <div className="event-filter-primary">
        <div className="event-search-field"><Search size={17} aria-hidden="true"/><label><span>Search messages</span><input value={draft.search} maxLength={200} placeholder="Error, operation or message text" onChange={event => setDraft(value => ({ ...value, search: event.target.value }))}/></label></div>
        <label><span>Period</span><select value={draft.range} onChange={event => setDraft(value => ({ ...value, range: event.target.value as RangeKey }))}><option value="1h">Last hour</option><option value="6h">Last 6 hours</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select></label>

        <button className={`event-advanced-toggle ${advancedOpen ? "active" : ""}`} type="button" aria-expanded={advancedOpen} aria-controls="event-advanced-filters" onClick={toggleAdvanced}><SlidersHorizontal/>Advanced filters{secondaryCount > 0 && ` (${secondaryCount})`}</button>
        <div className="event-filter-actions"><button className="primary-button" type="submit"><Filter size={16}/>Apply Filters</button><button className="text-action" type="button" onClick={resetFilters}>Clear</button></div>
      </div>
      <div id="event-advanced-filters" className="event-advanced-filters" hidden={!advancedOpen}>
        <fieldset className="event-level-filter"><legend>Levels</legend><div className="event-level-options"><button className={`event-level-all ${draft.levels.length === 0 ? "selected" : ""}`} type="button" aria-pressed={draft.levels.length === 0} onClick={() => setDraft(value => ({ ...value, levels: [] }))}>All</button>{(["INFO", "WARN", "ERROR", "CRITICAL"] as EventLevel[]).map(level => {
          const selected = draft.levels.includes(level);
          return <label className={`event-level-choice ${level.toLowerCase()} ${selected ? "selected" : ""}`} key={level}><input type="checkbox" checked={selected} onChange={() => toggleLevel(level)}/><span>{eventLevelLabels[level]}</span></label>;
        })}</div></fieldset>
        <RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="System" value={draft.systemId} allLabel="All systems" initialOptions={systems} onSelect={(id, item) => { if (item) setSystems(current => [...current.filter(system => system.id !== item.id), item]); setDraft(value => ({ ...value, systemId: id, environmentId: "" })); }} />
        <label><span>Environment</span><select value={draft.environmentId} onChange={event => setDraft(value => ({ ...value, environmentId: event.target.value }))}><option value="">All environments</option>{environments.map(environment => <option key={environment.id} value={environment.id}>{environment.name} · {environment.systemName}</option>)}</select></label>
        <label><span>Exact host</span><input value={draft.host} maxLength={255} placeholder="E.g. api-01" onChange={event => setDraft(value => ({ ...value, host: event.target.value }))}/></label>
        <label><span>Exact source</span><input value={draft.source} maxLength={255} placeholder="E.g. scheduler" onChange={event => setDraft(value => ({ ...value, source: event.target.value }))}/></label>
      </div>
      {advancedOpen && <div className="mobile-apply"><button className="primary-button">Apply Filters</button><button type="button" className="text-action" onClick={toggleAdvanced}>Collapse</button></div>}
    </form>
    {tags.length>0 && <div className="applied-tags" role="group" aria-label="Filters applied">
      {tags.map(([name,patch],i)=><button key={i} type="button" aria-label={"Remove filter "+name} onClick={()=>changeApplied({...applied,...patch})}>{name}<X size={14}/></button>)}
    </div>}

    {error && <p className="form-error" role="alert">{error} <button type="button" onClick={() => { setLoading(true); setError(""); setRefreshKey(value => value + 1); }}>Try again</button></p>}
    <div style={{"--detail-width":detailWidth+"%"} as React.CSSProperties} className={`event-workspace ${selectedKey ? "with-detail" : ""}`}>
      <section className="event-stream" aria-label="Event stream">
        <div className="event-stream-heading"><div><strong>{tenant?.displayName ?? "Events received"}</strong><span>{page ? `${formatPeriod(page.from, page.to)} · ${page.items.length} on this page` : "Loading time range"}</span></div><span aria-live="polite">{loading ? "Updating…" : "Newest first"}</span></div>
        {loading && <div className="loading-state" aria-live="polite"><span/>Loading events…</div>}
        {!loading && page && page.items.length > 0 && <>
          <div className="event-table-scroll"><table className="event-table"><caption className="visually-hidden">Events found, from latest to oldest</caption><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id} scope="col">{header.isPlaceholder ? null : <table.FlexRender header={header}/>}</th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id} className={`${row.original.environment.id}/${row.original.id}` === selectedKey ? "selected" : ""}>{row.getAllCells().map(cell => <td key={cell.id}><table.FlexRender cell={cell}/></td>)}</tr>)}</tbody></table></div>
          <ul className="event-mobile-list" aria-label="Events found">{page.items.map(item => <li className={`${item.environment.id}/${item.id}` === selectedKey ? "selected" : ""} key={`${item.environment.id}/${item.id}`}><header><span className={`event-level ${item.level.toLowerCase()}`}>{eventLevelLabels[item.level]}</span><time dateTime={item.timestamp}>{formatTimestamp(item.timestamp)}</time></header><button type="button" className="event-mobile-open" aria-expanded={`${item.environment.id}/${item.id}` === selectedKey} aria-controls="event-detail" data-event-key={item.environment.id+"/"+item.id} onClick={() => openDetail(item.id, item.environment.id)}>{item.message}</button><dl><div><dt>System</dt><dd>{item.system.name ?? item.system.id}</dd></div><div><dt>Environment</dt><dd>{item.environment.name ?? item.environment.id}</dd></div><div><dt>Source</dt><dd>{item.source || "Not provided"}</dd></div><div><dt>Host</dt><dd>{item.host || "Not specified"}</dd></div></dl></li>)}</ul>
        </>}
        {!loading && page && page.items.length === 0 && <div className="event-empty"><Search/><h2>No events in this period</h2><p>The absence of events does not confirm the health of the system.</p>
          <div className="empty-options">{tags.length ? <button type="button" className="secondary-button" onClick={resetFilters}>Clear filters</button> : <button type="button" className="secondary-button" onClick={()=>changeApplied({...initialFilters,range:"7d"})}>See last 7 days</button>}
            <Link className="text-action" href={`/org/${slug}`}>Check collection</Link></div></div>}
        {!loading && page && (cursorHistory.length > 0 || page.hasMore) && <nav className="event-pagination" aria-label="Event pagination"><button type="button" className="secondary-button" disabled={cursorHistory.length === 0} onClick={previousPage}><ChevronLeft size={16}/>Prev</button><span>Page {currentPage}</span><button type="button" className="secondary-button" disabled={!page.hasMore} onClick={nextPage}>Next<ChevronRight size={16}/></button></nav>}
      </section>
      {selectedKey && <aside id="event-detail" ref={detailRef} tabIndex={-1} className="event-detail" aria-labelledby="event-detail-title" aria-live="polite"><div className="event-detail-header"><div><span id="event-detail-title">Event details</span>{detail && <strong>{formatTimestamp(detail.timestamp)}</strong>}</div><button type="button" className="icon-button" aria-label="Close Details" onClick={closeDetail}><X/></button></div>{detailLoading && <div className="loading-state"><span/>Loading evidence…</div>}{detail && <div className="event-detail-body"><InvestigateLink slug={slug} systemId={detail.system.id} focus={detail.environment.id} at={detail.timestamp} text="Investigate this moment"/><label className="detail-resize">Panel width<input type="range" min="30" max="55" value={detailWidth} onChange={e=>setDetailWidth(Number(e.target.value))}/></label>
          <div className="event-detail-signal"><span className={`event-level ${detail.level.toLowerCase()}`}>{eventLevelLabels[detail.level]}</span><p>{detail.message}</p><CopyActions key={detail.id} id={detail.id} message={detail.message}/></div><dl className="event-detail-meta"><div><dt>System</dt><dd>{detail.system.name ?? detail.system.id}</dd></div><div><dt>Environment</dt><dd>{detail.environment.name ?? detail.environment.id}</dd></div><div><dt>Host</dt><dd>{detail.host || "Not specified"}</dd></div><div><dt>Source</dt><dd>{detail.source || "Not provided"}</dd></div><div><dt>Received</dt><dd>{formatTimestamp(detail.receivedAt)}</dd></div><div><dt>Retained until</dt><dd>{formatTimestamp(detail.expiresAt)}</dd></div>{detail.exceptionType && <div><dt>Exception</dt><dd>{detail.exceptionType}</dd></div>}</dl>{detail.stackTrace && <section><h2>Stack trace</h2><pre>{detail.stackTrace}</pre></section>}<EvidenceMetadata detail={detail}/><p className="event-identity">Event ID <code>{detail.id}</code>{detail.clientEventId && <> · Client ID <code>{detail.clientEventId}</code></>}</p></div>}</aside>}
    </div>
  </AppShell>;
}

type LoginAudit = {
  auditedAttempts: number;
  distinctAccounts: number;
  distinctIps: number;
  attemptsWithoutIp: number;
  distinctPairs: number;
  groups: { account: string; ip: string; attempts: number }[];
};

function EvidenceMetadata({ detail }: { detail: EventDetail }) {
  const metadata = detail.metadata as { failedAttempts?: number; partial?: boolean; audit?: LoginAudit } | null;
  const audit = detail.source === "security.login.failures" ? metadata?.audit : undefined;
  if (!audit) return <section><h2>Metadata</h2><pre>{JSON.stringify(detail.metadata ?? {}, null, 2)}</pre></section>;
  return <section>
    <h2>Login failures in the five-minute window</h2>
    <p>{metadata?.partial ? "At least " : ""}{metadata?.failedAttempts} failure · {audit.auditedAttempts} with details</p>
    <p>{audit.distinctAccounts} different accounts · {audit.distinctIps} distinct IPs · {audit.attemptsWithoutIp} audited attempts without an IP address</p>
    <div className="event-table-scroll">
      <table className="event-table">
        <caption>Reported account and IP pairs ({audit.groups.length} of {audit.distinctPairs})</caption>
        <thead><tr><th scope="col">Reported account</th><th scope="col">Source IP</th><th scope="col">Failures</th></tr></thead>
        <tbody>{audit.groups.map(group => (
          <tr key={JSON.stringify([group.account, group.ip])}>
            <td>{group.account === "-" ? "Unavailable" : group.account}</td>
            <td>{group.ip === "-" ? "Unavailable" : group.ip}</td>
            <td>{group.attempts}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  </section>;
}

function eventPath(slug: string, filters: AppliedFilters, cursor: string | null) { const to = new Date(filters.anchor); const from = new Date(to.getTime() - rangeMilliseconds(filters.range)); const parameters = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), size: "50" }); if (filters.systemId) parameters.set("systemId", filters.systemId); if (filters.environmentId) parameters.set("environmentId", filters.environmentId); filters.levels.forEach(level => parameters.append("level", level)); if (filters.host.trim()) parameters.set("host", filters.host.trim()); if (filters.source.trim()) parameters.set("source", filters.source.trim()); if (filters.search.trim()) parameters.set("q", filters.search.trim()); if (cursor) parameters.set("cursor", cursor); return `/api/v1/orgs/${slug}/events?${parameters}`; }
function filtersFromSearch(parameters: Pick<URLSearchParams, "get" | "getAll">): Filters { const range = parameters.get("range"); return { systemId: parameters.get("systemId") ?? "", environmentId: parameters.get("environmentId") ?? "", levels: parameters.getAll("level").filter(isEventLevel), range: isRange(range) ? range : "24h", host: parameters.get("host") ?? "", source: parameters.get("source") ?? "", search: parameters.get("q") ?? "" }; }
function writeFilters(parameters: URLSearchParams, filters: Filters, anchor: string) { ["systemId", "environmentId", "level", "range", "host", "source", "q", "anchor"].forEach(name => parameters.delete(name)); if (filters.systemId) parameters.set("systemId", filters.systemId); if (filters.environmentId) parameters.set("environmentId", filters.environmentId); filters.levels.forEach(level => parameters.append("level", level)); if (filters.range !== "24h") parameters.set("range", filters.range); if (filters.host.trim()) parameters.set("host", filters.host.trim()); if (filters.source.trim()) parameters.set("source", filters.source.trim()); if (filters.search.trim()) parameters.set("q", filters.search.trim()); parameters.set("anchor", anchor); clearNavigation(parameters); }
function clearNavigation(parameters: URLSearchParams) { parameters.delete("cursor"); parameters.delete("trail"); parameters.delete("page"); parameters.delete("event"); parameters.delete("environment"); }
function eventFiltersKey(parameters: ReturnType<typeof useSearchParams>, fallbackAnchor: string) { return JSON.stringify({ ...filtersFromSearch(parameters), anchor: validAnchor(parameters.get("anchor"), fallbackAnchor) }); }
function appliedFromKey(key: string): AppliedFilters { return JSON.parse(key) as AppliedFilters; }
function validAnchor(value: string | null, fallback: string) { return value && !Number.isNaN(Date.parse(value)) ? value : fallback; }
function sameFilters(left: Filters, right: Filters) { return left.systemId === right.systemId && left.environmentId === right.environmentId && left.range === right.range && left.host === right.host && left.source === right.source && left.search === right.search && left.levels.join(",") === right.levels.join(","); }
function isRange(value: string | null): value is RangeKey { return value === "1h" || value === "6h" || value === "24h" || value === "7d" || value === "30d"; }
function isEventLevel(value: string): value is EventLevel { return value === "INFO" || value === "WARN" || value === "ERROR" || value === "CRITICAL"; }
function rangeMilliseconds(range: RangeKey) { return { "1h": 3_600_000, "6h": 21_600_000, "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 }[range]; }
function formatTimestamp(value: string) { return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "medium" }).format(new Date(value)); }
function formatPeriod(from: string, to: string) { const formatter = new Intl.DateTimeFormat("en-US", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); return `${formatter.format(new Date(from))} — ${formatter.format(new Date(to))}`; }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }

function CopyActions({id,message}:{id:string;message:string}) {
  const [feedback, setFeedback] = useState("");
  async function copy(value:string,label:string) {
    try { await navigator.clipboard.writeText(value); setFeedback(label); }
    catch { setFeedback("Copy unavailable. Select the text manually."); }
  }
  return <div className="copy-actions">
    <button type="button" onClick={()=>copy(message,"Message copied")}>Copy message</button>
    <button type="button" onClick={()=>copy(id,"Copy ID")}>Copy ID</button>
    <small role="status">{feedback}</small>
  </div>;
}
