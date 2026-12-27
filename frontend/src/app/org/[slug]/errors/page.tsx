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
    }).catch(reason => { if (active) setError(message(reason, "Não foi possível carregar o contexto da organização.")); });
    return () => { active = false; };
  }, [slug, contextKey]);

  useEffect(() => {
    let active = true;
    apiFetch<IssuePage>(issuePath(slug, applied, page)).then(value => {
      if (!active) return;
      setResult(value);
    }).catch(reason => {
      if (!active) return;
      setResult(null); setError(message(reason, "Não foi possível consultar os erros agrupados."));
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
    }).catch(reason => { if (active) setFocusError(message(reason, "Não foi possível abrir o erro selecionado.")); })
      .finally(() => { if (active) setFocusLoading(false); }); });
    return () => { active = false; };
  }, [slug, requestedIssueId]);

  useEffect(() => {
    let active = true;
    if (!requestedIssueId) return () => { active = false; };
    Promise.resolve().then(() => { if (!active) return; setFocusedEvidence(null); setEvidenceLoading(true); setEvidenceError(""); return apiFetch<IssueEvidence>(`/api/v1/orgs/${slug}/issues/${requestedIssueId}/occurrences?size=5`)
      .then(value => { if (active) setFocusedEvidence(value); })
      .catch(reason => { if (active) setEvidenceError(message(reason, "Não foi possível carregar as ocorrências recentes.")); })
      .finally(() => { if (active) setEvidenceLoading(false); }); });
    return () => { active = false; };
  }, [slug, requestedIssueId, refreshKey]);

  const environments = useMemo(() => systems
    .filter(system => !draft.systemId || system.id === draft.systemId)
    .flatMap(system => system.environments.map(environment => ({ ...environment, systemName: system.name }))),
  [systems, draft.systemId]);
  const tags: Array<[string,Partial<Filters>]> = [];
  if (applied.systemId) tags.push([systems.find(s=>s.id===applied.systemId)?.name || "Sistema selecionado",{systemId:"",environmentId:""}]);
  if (applied.environmentId) tags.push([environments.find(e=>e.id===applied.environmentId)?.name || "Ambiente selecionado",{environmentId:""}]);
  if (applied.search) tags.push(["Padrão · "+applied.search,{search:""}]);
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
      setNotice(`Estado alterado para ${issueStatusLabels[updated.status]}.`);
      setLoading(true); replaceUrl(applied, 0, requestedIssueId); setRefreshKey(value => value + 1);
    } catch (reason) { setError(message(reason, "Não foi possível alterar o estado do erro.")); }
    finally { setSavingId(null); }
  }

  async function copyEventId(eventId: string) {
    try { await navigator.clipboard.writeText(eventId); setNotice("ID do evento copiado."); }
    catch { setError("Não foi possível copiar o ID do evento. Selecione o valor manualmente."); }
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
      <div><h1>Erros agrupados</h1></div>
      <button className="secondary-button" type="button" disabled={loading} onClick={() => { setLoading(true); setError(""); replaceUrl(applied, 0, requestedIssueId); setRefreshKey(value => value + 1); }}><RefreshCw size={16} /> Atualizar</button>
    </header>
    <EventWorkspaceNav tenantSlug={slug} />

    <form className="issue-filters" aria-label="Filtros de erros agrupados" onSubmit={applyFilters}>
      <div className="event-search-field"><Search size={17} aria-hidden="true" /><label><span>Buscar padrão</span><input value={draft.search} maxLength={200} placeholder="Ex.: IllegalStateException" onChange={event => setDraft(value => ({ ...value, search: event.target.value }))} /></label></div>
      <label><span>Estado</span><select value={draft.status} onChange={event => setDraft(value => ({ ...value, status: event.target.value as Filters["status"] }))}><option value="">Todos os estados</option>{Object.entries(issueStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="event-filter-actions"><button className="primary-button" type="submit"><Filter size={16} /> Aplicar filtros</button><button className="text-action" type="button" onClick={resetFilters}>Limpar</button></div>
      <details className="issue-more-filters"><summary>Sistema e ambiente{(draft.systemId || draft.environmentId) && ` (${[draft.systemId, draft.environmentId].filter(Boolean).length})`}</summary><div>
      <RemoteInventorySelect<SystemItem> slug={slug} resource="systems" label="Sistema" value={draft.systemId} allLabel="Todos os sistemas" initialOptions={systems} onSelect={(id, item) => { if (item) setSystems(current => [...current.filter(system => system.id !== item.id), item]); setDraft(value => ({ ...value, systemId: id, environmentId: "" })); }} />
      <label><span>Ambiente</span><select value={draft.environmentId} onChange={event => setDraft(value => ({ ...value, environmentId: event.target.value }))}><option value="">Todos os ambientes</option>{environments.map(environment => <option key={environment.id} value={environment.id}>{environment.name} · {environment.systemName}</option>)}</select></label>
      </div></details>
    </form>
    {tags.length>0 && <div className="applied-tags" role="group" aria-label="Filtros aplicados">
      {tags.map(([name,patch],i)=><button key={i} type="button" aria-label={"Remover filtro "+name}
        onClick={()=>{setLoading(true);setError("");replaceUrl({...applied,...patch},0,null);}}>{name}<X size={14}/></button>)}
    </div>}


    {notice && <p className="success-message" role="status"><CheckCircle2 size={16}/>{notice}</p>}
    {error && <p className="form-error" role="alert">{error} <button type="button" onClick={() => { setLoading(true); setError(""); setContextKey(value => value + 1); setRefreshKey(value => value + 1); }}>Tentar novamente</button></p>}
    {requestedIssueId && (focusLoading || focusError || focusedIssue?.id === requestedIssueId) && <section ref={focusRef} tabIndex={-1} className="issue-focus-panel" aria-labelledby="focused-issue-title">
      <header><div><span>Evidência selecionada</span><strong id="focused-issue-title">{focusedIssue?.title ?? "Abrindo erro agrupado"}</strong></div><button className="icon-button" type="button" aria-label="Fechar evidência selecionada" onClick={() => replaceUrl(applied, page, null)}><X /></button></header>
      {focusLoading && <div className="loading-state" aria-live="polite"><span /> Carregando evidência…</div>}
      {focusError && <div className="dashboard-inline-state error-state" role="alert"><AlertTriangle/><div><strong>Erro selecionado indisponível</strong><p>{focusError}</p></div><button className="text-action" type="button" onClick={() => replaceUrl(applied, page, null)}>Fechar</button></div>}
      {focusedIssue?.id === requestedIssueId && <><div className="issue-focus-body"><div><InvestigateLink slug={slug} systemId={focusedIssue.system.id} focus={focusedIssue.environment.id} at={focusedIssue.lastSeen} text="Investigar ocorrência"/><span className={`issue-status ${focusedIssue.status.toLowerCase()}`}>{issueStatusLabels[focusedIssue.status]}</span><p>{focusedIssue.mainFrame || "Frame principal não informado"}</p><small>{focusedIssue.system.name ?? focusedIssue.system.id} · {focusedIssue.environment.name ?? focusedIssue.environment.id}</small></div><dl><div><dt>Ocorrências</dt><dd>{focusedIssue.occurrences.toLocaleString("pt-BR")}</dd></div><div><dt>Com evento retido</dt><dd>{focusedIssue.retainedOccurrences.toLocaleString("pt-BR")}</dd></div><div><dt>Primeira ocorrência</dt><dd>{formatDate(focusedIssue.firstSeen)}</dd></div><div><dt>Última ocorrência</dt><dd>{formatDate(focusedIssue.lastSeen)}</dd></div></dl></div>{canOperate&&<form className="issue-state-action" onSubmit={changeStatus}><label><span>Novo estado</span><select value={statusDraft} onChange={event=>setStatusDraft(event.target.value as IssueStatus)}>{Object.entries(issueStatusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><div><small>A alteração é auditada e só ocorre após confirmação.</small><button className="primary-button" disabled={savingId===focusedIssue.id||statusDraft===focusedIssue.status}>{savingId===focusedIssue.id?"Aplicando…":"Aplicar estado"}</button></div></form>}<section className="issue-occurrence-evidence" aria-labelledby="issue-occurrences-title"><header><div><h2 id="issue-occurrences-title">Ocorrências recentes</h2><p>Eventos retidos, do mais recente ao mais antigo.</p></div>{focusedEvidence&&<span>Consultado às {formatTime(focusedEvidence.generatedAt)}</span>}</header>{evidenceLoading&&<div className="loading-state" aria-live="polite"><span/>Carregando ocorrências…</div>}{evidenceError&&<div className="dashboard-inline-state warning-state" role="status"><AlertTriangle/><div><strong>Ocorrências indisponíveis</strong><p>{evidenceError} O agregado acima continua válido.</p></div></div>}{focusedEvidence&&!evidenceLoading&&<>{focusedEvidence.latestStackTrace&&<div className="issue-latest-stack"><h3>Stack mais recente</h3><pre>{focusedEvidence.latestStackTrace}</pre></div>}<div className="issue-occurrence-list">{focusedEvidence.occurrences.map(occurrence=><article key={occurrence.eventId}><div><span className={`event-level ${occurrence.level.toLowerCase()}`}>{occurrence.level}</span><time dateTime={occurrence.timestamp}>{formatDate(occurrence.timestamp)}</time></div><p>{occurrence.message}</p><small>{occurrence.exceptionType||occurrence.source||"Origem não informada"}{occurrence.host?` · ${occurrence.host}`:""}</small><button className="text-action" type="button" onClick={()=>copyEventId(occurrence.eventId)}><Clipboard size={15}/> Copiar ID do evento</button></article>)}{!focusedEvidence.occurrences.length&&<p className="evidence-empty">Nenhuma ocorrência retida foi localizada. O agregado pode estar aguardando reconciliação ou ter excedido a retenção.</p>}</div></>}</section></>}
    </section>}
    <section className="issue-ledger" aria-label="Padrões de erro">
      <div className="issue-ledger-heading"><div><strong>Grupos de erros</strong><span>{result ? `${result.totalElements.toLocaleString("pt-BR")} ${result.totalElements === 1 ? "padrão" : "padrões"}` : "Consultando padrões"}</span></div><span aria-live="polite">{loading ? "Atualizando…" : "Ocorrências mais recentes primeiro"}</span></div>
      {loading && <div className="loading-state" aria-live="polite"><span /> Consultando erros agrupados…</div>}
      {!loading && result && result.content.length > 0 && <div className="issue-list">{result.content.map(issue => <article className={`issue-row ${requestedIssueId===issue.id?"selected":""}`} key={issue.id}>
        <div className="issue-symbol" aria-hidden="true"><AlertTriangle /></div>
        <div className="issue-identity"><div><span className={`issue-status ${issue.status.toLowerCase()}`}>{issueStatusLabels[issue.status]}</span></div><h2><button className="issue-open-button" type="button" onClick={() => replaceUrl(applied, page, issue.id)}>{issue.title}</button></h2><p>{issue.mainFrame || "Frame principal não informado"}</p><span>{issue.system.name ?? issue.system.id} · {issue.environment.name ?? issue.environment.id}</span></div>
        <dl className="issue-numbers"><div><dt>Ocorrências</dt><dd>{issue.occurrences.toLocaleString("pt-BR")}</dd></div><div><dt>Com evento retido</dt><dd>{issue.retainedOccurrences.toLocaleString("pt-BR")}</dd></div></dl>
        <dl className="issue-times"><div><dt>Primeira ocorrência</dt><dd><time dateTime={issue.firstSeen}>{formatDate(issue.firstSeen)}</time></dd></div><div><dt>Última ocorrência</dt><dd><time dateTime={issue.lastSeen}>{formatDate(issue.lastSeen)}</time></dd></div></dl>
        {!canOperate && <span className="issue-readonly">Somente leitura</span>}
      </article>)}</div>}
      {!loading && result && result.content.length === 0 && <div className="event-empty"><AlertTriangle /><h2>Nenhum erro encontrado</h2><p>Altere os filtros ou consulte os eventos recebidos.</p></div>}
      {!loading && result && (result.totalPages > 1 || page > 0) && <nav className="event-pagination" aria-label="Paginação de erros"><button type="button" className="secondary-button" disabled={page === 0} onClick={() => { const next=page-1;setLoading(true);setError("");replaceUrl(applied,next,requestedIssueId); }}><ChevronLeft size={16} /> Anterior</button><span>Página {page + 1} de {Math.max(result.totalPages, 1)}</span><button type="button" className="secondary-button" disabled={page + 1 >= result.totalPages} onClick={() => { const next=page+1;setLoading(true);setError("");replaceUrl(applied,next,requestedIssueId); }}>Próxima <ChevronRight size={16} /></button></nav>}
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
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function message(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}
