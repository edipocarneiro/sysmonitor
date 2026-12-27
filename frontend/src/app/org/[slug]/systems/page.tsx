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
      if (active) setError(reason instanceof Error ? reason.message : "Não foi possível carregar os sistemas.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, page, search, retry]);

  const canEdit = tenant?.role === "ADMIN" || tenant?.role === "OPERATOR";

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header">
      <div><h1>Sistemas</h1>{!loading && !error && <p className="inventory-context">{formatCount(total, "sistema", "sistemas")}{search ? " na busca" : " no inventário"}</p>}</div>
      <div className="header-actions"><InventoryViewToggle value={view} onChange={next => update({ view: next })} />{canEdit && <Link className="primary-button" href={`/org/${slug}/systems/new`}><Plus size={17} /> Novo sistema</Link>}</div>
    </header>
    <form className="inventory-search" role="search" aria-label="Buscar sistemas" onSubmit={applySearch}><label><span className="visually-hidden">Nome, slug ou responsável</span><Search aria-hidden="true"/><input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={160} placeholder="Buscar por nome, slug ou responsável" /></label><button className="secondary-button" type="submit">Buscar</button>{search && <button className="text-action" type="button" onClick={clearSearch}>Limpar</button>}</form>
    {error && !loading && <div className="form-error" role="alert">{error} <button type="button" className="text-action" onClick={() => { setLoading(true); setRetry(count => count + 1); }}>Tentar novamente</button></div>}
    {loading && <div className="loading-state" aria-live="polite"><span /> Carregando sistemas…</div>}
    {!loading && !error && systems.length > 0 && view === "grid" && <ul className="inventory-card-grid system-card-grid" aria-label="Sistemas cadastrados">
      {systems.map(system => <li key={system.id}><Link className={`inventory-card system-card ${system.criticality.toLowerCase()}`} href={`/org/${slug}/systems/${system.id}${suffix}`}>
        <div className="inventory-card-heading"><span className="resource-icon"><Boxes /></span><span><strong>{system.name}</strong><small>{kindLabels[system.kind]}</small></span><span className={`criticality ${system.criticality.toLowerCase()}`}>Criticidade {criticalityLabels[system.criticality].toLocaleLowerCase("pt-BR")}</span></div>
        <SystemReading system={system}/>
        <div className="system-card-footer"><span>{system.ownerTeam && `${system.ownerTeam} · `}{system.environments.length} {system.environments.length === 1 ? "ambiente" : "ambientes"}</span><ArrowRight/></div>
      </Link></li>)}
    </ul>}
    {!loading && !error && systems.length > 0 && view === "list" && <ul className="inventory-list" aria-label="Sistemas cadastrados">
      {systems.map(system => <li key={system.id}><Link className="inventory-row" href={`/org/${slug}/systems/${system.id}${suffix}`}>
        <span className="resource-icon"><Boxes /></span>
        <span className="inventory-primary"><strong>{system.name}</strong><small>{kindLabels[system.kind]}{system.ownerTeam ? ` · ${system.ownerTeam}` : ""}</small></span>
        <span className={`criticality ${system.criticality.toLowerCase()}`}>Criticidade {criticalityLabels[system.criticality].toLocaleLowerCase("pt-BR")}</span>
        <SystemReading system={system}/>
        <ArrowRight />
      </Link></li>)}
    </ul>}
    {!loading && !error && totalPages > 1 && <nav className="pagination" aria-label="Paginação de sistemas"><button className="secondary-button" disabled={page === 0} onClick={() => { setLoading(true); update({ page: page - 1 }); }}>Anterior</button><span>Página {page + 1} de {totalPages}</span><button className="secondary-button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); update({ page: page + 1 }); }}>Próxima</button></nav>}
    {!loading && !error && !systems.length && tenant && <div className="empty-state empty-state-bordered"><Boxes /><h2>{search ? "Nenhum sistema encontrado" : "Nenhum sistema cadastrado"}</h2><p>{search ? "Tente outro termo ou limpe a busca." : "Os sistemas desta organização aparecerão aqui."}</p>{search ? <button className="secondary-button" type="button" onClick={clearSearch}>Limpar busca</button> : canEdit && <Link className="primary-button" href={`/org/${slug}/systems/new`}><Plus size={17} /> Criar sistema</Link>}</div>}
  </AppShell>;
}

function SystemReading({ system }: { system: SystemItem }) {
  const reading = system.httpReading;
  const extra = system.additionalSources;
  const other = [extra?.tcp ? `${extra.tcp} TCP` : "", extra?.heartbeats ? formatCount(extra.heartbeats, "heartbeat", "heartbeats") : ""].filter(Boolean).join(" · ");
  if (!reading) return <div className="system-reading"><span>{other || (extra ? "Sem fontes HTTP, TCP ou heartbeat" : "Sem monitor HTTP")}</span></div>;
  return <div className="system-reading">
    <strong className={`state-label ${reading.state.toLowerCase()}`}>{reading.state === "PAUSED" ? "Pausado" : monitorStateLabels[reading.state]}</strong>
    <span>{reading.count === 1 ? "1 monitor HTTP" : `${reading.count} monitores HTTP · estado prioritário`}</span>
    {other && <small>{other}</small>}
    {reading.checkedAt && <small><time dateTime={reading.checkedAt}>{new Date(reading.checkedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</time>{reading.latencyMs != null && ` · ${reading.latencyMs} ms`}</small>}
  </div>;
}
