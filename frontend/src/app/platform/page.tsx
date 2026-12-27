"use client";

import { ArchiveRestore, ArrowRight, Building2, PauseCircle, PlayCircle, Plus, Search, ShieldCheck, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { apiFetch } from "@/lib/api";
import { Page } from "@/lib/inventory";

type OrganizationStatus = "ACTIVE" | "SUSPENDED" | "ARCHIVED";
type Organization = { id: string; slug: string; displayName: string; status: OrganizationStatus };

export default function PlatformPage() {
  const router = useRouter();
  const confirmAction = useConfirmDialog();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [busyId, setBusyId] = useState("");
  useEffect(() => {
    apiFetch<Page<Organization>>(`/api/v1/platform/organizations?size=20&page=${page}&q=${encodeURIComponent(search)}&includeArchived=${includeArchived}`)
      .then(result => { setOrganizations(result.content); setTotalPages(result.totalPages); })
      .catch(reason => setError(reason instanceof Error ? reason.message : "Não foi possível abrir a governança global."))
      .finally(() => setLoading(false));
  }, [page, search, includeArchived]);
  function applySearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const next = searchDraft.trim(); if (next === search && page === 0) return; setLoading(true); setPage(0); setSearch(next); }
  function clearSearch() { setSearchDraft(""); if (!search && page === 0) return; setLoading(true); setPage(0); setSearch(""); }
  async function enter(org: Organization) {
    setError("");
    try { await apiFetch<void>(`/api/v1/platform/organizations/${org.id}/enter`, { method: "POST" }); router.push(`/org/${org.slug}`); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível entrar na organização."); }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const created = await apiFetch<Organization>("/api/v1/platform/organizations", { method: "POST", body: JSON.stringify({ displayName: data.get("displayName"), slug: data.get("slug") }) });
      if (!search || created.displayName.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")) || created.slug.includes(search.toLocaleLowerCase("pt-BR"))) setOrganizations(current => [...current, created]);
      setShowCreate(false); form.reset();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível criar a organização."); }
  }
  async function changeStatus(org: Organization, status: "ACTIVE" | "SUSPENDED") {
    if (status === "SUSPENDED") {
      const confirmed = await confirmAction({
        title: `Desativar ${org.displayName}?`,
        description: "Usuários, agentes e integrações perderão o acesso enquanto a plataforma estiver desativada. Os dados e o histórico serão preservados.",
        confirmLabel: "Desativar plataforma",
        tone: "warning",
      });
      if (!confirmed) return;
    }
    setError("");
    setBusyId(org.id);
    try {
      const updated = await apiFetch<Organization>(`/api/v1/platform/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setOrganizations(current => current.map(value => value.id === org.id ? updated : value));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar a situação da plataforma.");
    } finally {
      setBusyId("");
    }
  }
  async function archive(org: Organization) {
    const confirmed = await confirmAction({
      title: `Remover ${org.displayName}?`,
      description: "A plataforma sairá dos vínculos e da operação normal. O histórico e a auditoria serão mantidos; um administrador global poderá restaurá-la ao exibir as removidas.",
      confirmLabel: "Remover plataforma",
      tone: "danger",
    });
    if (!confirmed) return;
    setError("");
    setBusyId(org.id);
    try {
      await apiFetch<void>(`/api/v1/platform/organizations/${org.id}`, { method: "DELETE" });
      setOrganizations(current => includeArchived
        ? current.map(value => value.id === org.id ? { ...value, status: "ARCHIVED" } : value)
        : current.filter(value => value.id !== org.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível remover a plataforma.");
    } finally {
      setBusyId("");
    }
  }
  return <AppShell platformAdmin>
    <header className="page-header"><div><h1>Governança da plataforma</h1></div><button className="primary-button" aria-expanded={showCreate} onClick={() => setShowCreate(value => !value)}><Plus />Nova organização</button></header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {showCreate && <form className="inline-form platform-create-form" onSubmit={create}><label>Nome da organização<input name="displayName" required maxLength={160} /></label><label>Slug estável<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={80} placeholder="minha-organizacao" /></label><button className="primary-button">Criar</button></form>}
    <div className="section-heading platform-directory-heading"><div><h2>Diretório de organizações</h2><p>Acessos administrativos são auditados.</p></div><Link className="secondary-button" href="/settings#access"><Users />Administrar acessos</Link></div>
    <div className="platform-directory-toolbar"><form className="inventory-search" role="search" aria-label="Buscar organizações" onSubmit={applySearch}><label><span className="visually-hidden">Nome ou slug da organização</span><Search aria-hidden="true"/><input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={160} placeholder="Buscar por nome ou slug" /></label><button className="secondary-button" type="submit">Buscar</button>{search && <button className="text-action" type="button" onClick={clearSearch}>Limpar</button>}</form><label className="platform-archive-filter"><input type="checkbox" checked={includeArchived} onChange={event => { setLoading(true); setPage(0); setIncludeArchived(event.target.checked); }} />Exibir removidas</label></div>
    {loading ? <div className="loading-state" aria-live="polite"><span /> Carregando organizações…</div> : organizations.length > 0 && <div className="organization-list platform-directory">{organizations.map(org => <div className={`organization-row platform-organization-row ${org.status.toLowerCase()}`} key={org.id}><span className="org-monogram platform"><ShieldCheck /></span><span className="platform-organization-identity"><strong>{org.displayName}</strong><small>/{org.slug} · {organizationDescription(org.status)}</small></span><span className={`status-label ${org.status.toLowerCase()}`}>{organizationStatusLabel(org.status)}</span><span className="platform-organization-actions">{org.status === "ACTIVE" && <button className="secondary-button compact" type="button" onClick={() => enter(org)} disabled={busyId === org.id}>Entrar<ArrowRight /></button>}<details className="org-lifecycle"><summary aria-label={`Ações de ${org.displayName}`}>Ações</summary><div>{org.status === "ACTIVE" && <button className="text-action warning" type="button" onClick={() => changeStatus(org, "SUSPENDED")} disabled={busyId === org.id}><PauseCircle />Desativar</button>}{org.status === "SUSPENDED" && <button className="secondary-button compact" type="button" onClick={() => changeStatus(org, "ACTIVE")} disabled={busyId === org.id}><PlayCircle />Reativar</button>}{org.status === "ARCHIVED" && <button className="secondary-button compact" type="button" onClick={() => changeStatus(org, "ACTIVE")} disabled={busyId === org.id}><ArchiveRestore />Restaurar</button>}{org.status !== "ARCHIVED" && <button className="danger-button compact" type="button" onClick={() => archive(org)} disabled={busyId === org.id}><Trash2 />Remover</button>}</div></details></span></div>)}</div>}
    {!loading && !error && !organizations.length && <div className="empty-state empty-state-bordered"><Building2/><h2>Nenhuma organização encontrada</h2><p>{search ? "Tente outro termo ou limpe a busca." : "As organizações cadastradas aparecerão aqui."}</p>{search && <button className="secondary-button" type="button" onClick={clearSearch}>Limpar busca</button>}</div>}
    {totalPages > 1 && <nav className="pagination" aria-label="Paginação de organizações"><button className="secondary-button" disabled={page === 0} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Anterior</button><span>Página {page + 1} de {totalPages}</span><button className="secondary-button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); setPage(value => value + 1); }}>Próxima</button></nav>}
  </AppShell>;
}

function organizationStatusLabel(status: OrganizationStatus) {
  return { ACTIVE: "Ativa", SUSPENDED: "Suspensa", ARCHIVED: "Removida" }[status];
}

function organizationDescription(status: OrganizationStatus) {
  return { ACTIVE: "disponível para operação", SUSPENDED: "acesso temporariamente bloqueado", ARCHIVED: "fora da operação; histórico preservado" }[status];
}
