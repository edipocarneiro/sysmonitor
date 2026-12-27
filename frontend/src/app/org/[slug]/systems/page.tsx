"use client";

import { ArrowRight, Boxes, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { useInventoryQuery } from "@/lib/inventory-query";
import { InventoryViewToggle } from "@/components/inventory-view-toggle";
import { formatCount } from "@/lib/format";
import { apiFetch } from "@/lib/api";
import { criticalityLabels, kindLabels, Page, SystemItem, TenantRole } from "@/lib/inventory";

import { monitorStateLabels } from "@/lib/monitoring";

type Tenant = { displayName: string; role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };

export default function SystemsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [systems, setSystems] = useState<SystemItem[]>([]);
  const { page, view, search, suffix, update } = useInventoryQuery();
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [searchDraft, setSearchDraft] = useState(search);
  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (search !== searchDraft.trim() || page) { setLoading(true); update({ search: searchDraft.trim(), page: 0 }); }
  }
  function clearSearch() { setSearchDraft(""); if (search || page) { setLoading(true); update({ search: "", page: 0 }); } }

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Tenant>(`/api/v1/orgs/${slug}`),
      apiFetch<Me>("/api/v1/me"),
      apiFetch<Page<SystemItem>>(`/api/v1/orgs/${slug}/systems?size=20&page=${page}&q=${encodeURIComponent(search)}`),
    ]).then(([organization, profile, result]) => {
      if (!active) return;
      setError(""); setTenant(organization); setMe(profile); setSystems(result.content); setTotalPages(result.totalPages); setTotal(result.totalElements);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load systems.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, page, search, retry]);

  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header">
      <div><h1>Systems</h1>{!loading && !error && <p className="inventory-context">{formatCount(total, "system", "systems")}{search ? " in search" : " in inventory"}</p>}</div>
      <div className="header-actions"><InventoryViewToggle value={view} onChange={next => update({ view: next })} />{canEdit && <Link className="primary-button" href={`/org/${slug}/systems/new`}><Plus size={17} /> New system</Link>}</div>
    </header>
    <form className="inventory-search" role="search" aria-label="Search Systems" onSubmit={applySearch}><label><span className="visually-hidden">Name, slug or owner</span><Search aria-hidden="true"/><input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={160} placeholder="Search by name, slug or owner" /></label><button className="secondary-button" type="submit">Search</button>{search && <button className="text-action" type="button" onClick={clearSearch}>Clear</button>}</form>
    {error && !loading && <div className="form-error" role="alert">{error} <button type="button" className="text-action" onClick={() => { setLoading(true); setRetry(count => count + 1); }}>Try again</button></div>}
    {loading && <div className="loading-state" aria-live="polite"><span /> Loading systems…</div>}
    {!loading && !error && systems.length > 0 && view === "grid" && <ul className="inventory-card-grid system-card-grid" aria-label="Registered systems">
      {systems.map(system => <li key={system.id}><Link className={`inventory-card system-card ${system.criticality.toLowerCase()}`} href={`/org/${slug}/systems/${system.id}${suffix}`}>
        <div className="inventory-card-heading"><span className="resource-icon"><Boxes /></span><span><strong>{system.name}</strong><small>{kindLabels[system.kind]}</small></span><span className={`criticality ${system.criticality.toLowerCase()}`}>Criticality {criticalityLabels[system.criticality].toLocaleLowerCase("en-US")}</span></div>
        <SystemReading system={system}/>
        <div className="system-card-footer"><span>{system.ownerTeam && `${system.ownerTeam} · `}{system.environments.length} {system.environments.length === 1 ? "environment" : "environments"}</span><ArrowRight/></div>
      </Link></li>)}
    </ul>}
    {!loading && !error && systems.length > 0 && view === "list" && <ul className="inventory-list" aria-label="Registered systems">
      {systems.map(system => <li key={system.id}><Link className="inventory-row" href={`/org/${slug}/systems/${system.id}${suffix}`}>
        <span className="resource-icon"><Boxes /></span>
        <span className="inventory-primary"><strong>{system.name}</strong><small>{kindLabels[system.kind]}{system.ownerTeam ? ` · ${system.ownerTeam}` : ""}</small></span>
        <span className={`criticality ${system.criticality.toLowerCase()}`}>Criticality {criticalityLabels[system.criticality].toLocaleLowerCase("en-US")}</span>
        <SystemReading system={system}/>
        <ArrowRight />
      </Link></li>)}
    </ul>}
    {!loading && !error && totalPages > 1 && <nav className="pagination" aria-label="System pagination"><button className="secondary-button" disabled={page === 0} onClick={() => { setLoading(true); update({ page: page - 1 }); }}>Prev</button><span>Page {page + 1} of {totalPages}</span><button className="secondary-button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); update({ page: page + 1 }); }}>Next</button></nav>}
    {!loading && !error && !systems.length && tenant && <div className="empty-state empty-state-bordered"><Boxes /><h2>{search ? "No system found" : "No system registered"}</h2><p>{search ? "Try another term or clear the search." : "The systems of this organization will appear here."}</p>{search ? <button className="secondary-button" type="button" onClick={clearSearch}>Clear search</button> : canEdit && <Link className="primary-button" href={`/org/${slug}/systems/new`}><Plus size={17} /> Create System</Link>}</div>}
  </AppShell>;
}

function SystemReading({ system }: { system: SystemItem }) {
  const reading = system.httpReading;
  const extra = system.additionalSources;
  const other = [extra?.tcp ? `${extra.tcp} TCP` : "", extra?.heartbeats ? formatCount(extra.heartbeats, "heartbeat", "heartbeats") : ""].filter(Boolean).join(" · ");
  if (!reading) return <div className="system-reading"><span>{other || (extra ? "No HTTP, TCP or heartbeat sources" : "No HTTP monitor")}</span></div>;
  return <div className="system-reading">
    <strong className={`state-label ${reading.state.toLowerCase()}`}>{reading.state === "PAUSED" ? "Paused" : monitorStateLabels[reading.state]}</strong>
    <span>{reading.count === 1 ? "1 HTTP monitor" : `${reading.count} HTTP monitors · priority status`}</span>
    {other && <small>{other}</small>}
    {reading.checkedAt && <small><time dateTime={reading.checkedAt}>{new Date(reading.checkedAt).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}</time>{reading.latencyMs != null && ` · ${reading.latencyMs} ms`}</small>}
  </div>;
}
