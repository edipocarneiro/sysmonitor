"use client";

import { Activity, ArrowRight, Plus, Radio, Search, Server } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { serverObservation, serviceExceptions } from "@/lib/server-observation";
import { useInventoryQuery } from "@/lib/inventory-query";
import { InventoryViewToggle } from "@/components/inventory-view-toggle";
import { formatCount } from "@/lib/format";
import { apiFetch } from "@/lib/api";
import { monitoringMethodLabels, Page, ServerItem, serverTypeLabels, TenantRole } from "@/lib/inventory";

type Tenant = { displayName: string; role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };

export default function ServersPage() {
  const { slug } = useParams<{ slug: string }>();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const { page, view, search, suffix, update, collection, order } = useInventoryQuery();
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [searchDraft, setSearchDraft] = useState(search);
  const filtered = Boolean(search || collection);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(()=>tick(value=>value+1),60000);
    return () => window.clearInterval(id);
  }, []);
  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (search !== searchDraft.trim() || page) { setLoading(true); update({ search: searchDraft.trim(), page: 0 }); }
  }
  function clearSearch() { setSearchDraft(""); if (filtered || page) { setLoading(true); update({ search: "", collection:"", page: 0 }); } }

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch<Tenant>(`/api/v1/orgs/${slug}`), apiFetch<Me>("/api/v1/me"), apiFetch<Page<ServerItem>>(`/api/v1/orgs/${slug}/servers?size=20&page=${page}&q=${encodeURIComponent(search)}&collection=${collection||"ALL"}&order=${order||"NAME"}`)])
      .then(([organization, profile, result]) => { if (active) { setError(""); setTenant(organization); setMe(profile); setServers(result.content); setTotalPages(result.totalPages); setTotal(result.totalElements); } })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Could not load servers."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, page, search, retry, collection, order]);
  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";
  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header"><div><h1>Servers</h1>{!loading && !error && <p className="inventory-context">{formatCount(total, "server", "servers")}{filtered ? " in search" : " in inventory"}</p>}</div><div className="header-actions"><InventoryViewToggle value={view} onChange={next => update({ view: next })} />{canEdit && <Link className="primary-button" href={`/org/${slug}/servers/new`}><Plus size={17} /> New Server</Link>}</div></header>
    <form className="inventory-search" role="search" aria-label="Search servers" onSubmit={applySearch}><label><span className="visually-hidden">Name, hostname, IP or provider</span><Search aria-hidden="true"/><input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={160} placeholder="Search by name, hostname, IP or provider" /></label><button className="secondary-button" type="submit">Search</button>{filtered && <button className="text-action" type="button" onClick={clearSearch}>Clear</button>}</form>
    {error && !loading && <div className="form-error" role="alert">{error} <button type="button" className="text-action" onClick={() => { setLoading(true); setRetry(count => count + 1); }}>Try again</button></div>}
    <div className="resource-tools">
      <label>Coverage<select value={collection} onChange={e=>{setLoading(true);update({collection:e.target.value,page:0});}}>
        <option value="">All statuses</option><option value="CURRENT">On time</option><option value="STALE">Delayed</option>
        <option value="MISSING">No reading</option><option value="MANUAL">Manual</option><option value="DISABLED">Disabled</option>
      </select></label>
      <label>Sort By<select value={order} onChange={e=>{setLoading(true);update({order:e.target.value,page:0});}}>
        <option value="">Name</option><option value="CPU">Highest CPU usage</option><option value="MEMORY">Highest memory usage</option><option value="DISK">Highest disk usage</option>
      </select></label>
    </div>
    {loading && <div className="loading-state" aria-live="polite"><span /> Loading servers…</div>}
    {!loading && !error && servers.length > 0 && view === "grid" && <ul className={`inventory-card-grid server-card-grid ${servers.length === 1 ? "single-item" : ""}`} aria-label="Registered servers">{servers.map(server => <ServerCard server={server} slug={slug} suffix={suffix} key={server.id} />)}</ul>}
    {!loading && !error && servers.length > 0 && view === "list" && <ul className="inventory-list" aria-label="Registered servers">{servers.map(server => { const observation = serverObservation(server); return <li key={server.id}><Link className="inventory-row server-inventory-row" href={`/org/${slug}/servers/${server.id}${suffix}`}>
      <span className="resource-icon"><Server /></span>
      <span className="inventory-primary"><strong>{server.name}</strong><small>{server.hostname || server.ipAddress || "No address reported"} · {serverTypeLabels[server.serverType]}{server.provider ? ` · ${server.provider}` : ""}</small></span>
      <span className={`status-label ${observation.tone}`}>{observation.label}</span>
      <span className="inventory-metric"><strong>{monitoringMethodLabels[server.monitoringMethod]}</strong><small>{observation.detail}</small><ServerExceptions server={server}/></span>
      <ArrowRight />
    </Link></li>})}</ul>}
    {!loading && !error && totalPages > 1 && <nav className="pagination" aria-label="Server pagination"><button className="secondary-button" disabled={page === 0} onClick={() => { setLoading(true); update({ page: page - 1 }); }}>Prev</button><span>Page {page + 1} of {totalPages}</span><button className="secondary-button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); update({ page: page + 1 }); }}>Next</button></nav>}
    {!loading && !error && !servers.length && tenant && <div className="empty-state empty-state-bordered"><Server /><h2>{filtered ? "No server found" : "No server registered"}</h2><p>{filtered ? "Try another term or clear the search." : "The servers of this organization will appear here."}</p>{filtered ? <button className="secondary-button" type="button" onClick={clearSearch}>Clear search</button> : canEdit && <Link className="primary-button" href={`/org/${slug}/servers/new`}><Plus size={17} /> Create Server</Link>}</div>}
  </AppShell>;
}

function ServerCard({ server, slug, suffix }: { server: ServerItem; slug: string; suffix: string }) {
  const observation = serverObservation(server);
  const memoryUsed = usagePercent(server.memoryTotalBytes, server.memoryAvailableBytes);
  return <li><Link className={`inventory-card server-card ${observation.tone}`} href={`/org/${slug}/servers/${server.id}${suffix}`}>
    <div className="inventory-card-heading"><span className="resource-icon"><Server /></span><span><strong>{server.name}</strong><small>{server.hostname || server.ipAddress || "No address provided"}<br />{serverTypeLabels[server.serverType]}</small></span><span className={`status-label ${observation.tone}`}>{observation.label}</span></div>
    {server.telemetryCollectedAt && observation.tone!=="active" && <small className="old-values">Last known sample</small>}
    <div className="server-card-metrics"><MetricBar label="CPU" value={server.cpuUsagePercent} /><MetricBar label="Memory" value={memoryUsed} /><MetricBar label="Disk" value={usagePercent(server.diskTotalBytes,server.diskAvailableBytes)}/></div>
    {Boolean(server.services?.length) && <div className="service-summary">
      <span>{formatCount(server.services.filter(service=>service.status==="active").length,"active service","active services")} · {formatCount(serviceExceptions(server).length,"with issues","with issues")}</span>
      <ServerExceptions server={server}/>
    </div>}
    <div className={`server-card-observation ${observation.tone}`}>{server.monitoringMethod === "AGENT" ? <Radio /> : <Activity />}<span><strong>{monitoringMethodLabels[server.monitoringMethod]}</strong><small>{observation.detail}</small></span><ArrowRight /></div>
  </Link></li>;
}

function MetricBar({ label, value }: { label: string; value?: number }) {
  const normalized = value == null ? undefined : Math.min(100, Math.max(0, value));
  return <div className="server-card-metric"><span><small>{label}</small><strong>{normalized === undefined ? "No reading" : `${Math.round(normalized)}%`}</strong></span><div className="metric-track" role={normalized === undefined ? undefined : "progressbar"} aria-label={normalized === undefined ? undefined : `${label}: ${Math.round(normalized)}%`} aria-valuemin={normalized === undefined ? undefined : 0} aria-valuemax={normalized === undefined ? undefined : 100} aria-valuenow={normalized === undefined ? undefined : Math.round(normalized)}><i style={{ width: `${normalized ?? 0}%` }} /></div></div>;
}

function usagePercent(total?: number, available?: number) { return total && available != null ? ((total - available) / total) * 100 : undefined; }


function ServerExceptions({ server }: { server: ServerItem }) {
  const failures = serviceExceptions(server);
  return failures.length ? <span className="server-issue"><strong>{failures[0].name}</strong> · {failures[0].label}{failures.length > 1 && ` · +${failures.length - 1}`}</span> : null;
}
