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
      .catch(reason => setError(reason instanceof Error ? reason.message : "Global governance could not be opened."))
      .finally(() => setLoading(false));
  }, [page, search, includeArchived]);
  function applySearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const next = searchDraft.trim(); if (next === search && page === 0) return; setLoading(true); setPage(0); setSearch(next); }
  function clearSearch() { setSearchDraft(""); if (!search && page === 0) return; setLoading(true); setPage(0); setSearch(""); }
  async function enter(org: Organization) {
    setError("");
    try { await apiFetch<void>(`/api/v1/platform/organizations/${org.id}/enter`, { method: "POST" }); router.push(`/org/${org.slug}`); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to enter the organization."); }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const created = await apiFetch<Organization>("/api/v1/platform/organizations", { method: "POST", body: JSON.stringify({ displayName: data.get("displayName"), slug: data.get("slug") }) });
      if (!search || created.displayName.toLocaleLowerCase("en-US").includes(search.toLocaleLowerCase("en-US")) || created.slug.includes(search.toLocaleLowerCase("en-US"))) setOrganizations(current => [...current, created]);
      setShowCreate(false); form.reset();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to create the organization."); }
  }
  async function changeStatus(org: Organization, status: "ACTIVE" | "SUSPENDED") {
    if (status === "SUSPENDED") {
      const confirmed = await confirmAction({
        title: `Disable ${org.displayName}?`,
        description: "Users, agents and integrations will lose access while the platform is disabled. Data and history will be preserved.",
        confirmLabel: "Disable platform",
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
      setError(reason instanceof Error ? reason.message : "Could not change platform situation.");
    } finally {
      setBusyId("");
    }
  }
  async function archive(org: Organization) {
    const confirmed = await confirmAction({
      title: `Remove ${org.displayName}?`,
      description: "This organization will be removed from normal operations. History and audit records will be retained. A global administrator can restore it from the removed organizations list.",
      confirmLabel: "Remove Platform",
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
      setError(reason instanceof Error ? reason.message : "Unable to remove platform.");
    } finally {
      setBusyId("");
    }
  }
  return <AppShell platformAdmin>
    <header className="page-header"><div><h1>Platform Governance</h1></div><button className="primary-button" aria-expanded={showCreate} onClick={() => setShowCreate(value => !value)}><Plus />New organization</button></header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {showCreate && <form className="inline-form platform-create-form" onSubmit={create}><label>Organization name<input name="displayName" required maxLength={160} /></label><label>Stable Slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={80} placeholder="my-organization" /></label><button className="primary-button">Create</button></form>}
    <div className="section-heading platform-directory-heading"><div><h2>Organization Directory</h2><p>Administrative access is audited.</p></div><Link className="secondary-button" href="/settings#access"><Users />Manage access</Link></div>
    <div className="platform-directory-toolbar"><form className="inventory-search" role="search" aria-label="Search Organizations" onSubmit={applySearch}><label><span className="visually-hidden">Organization name or slug</span><Search aria-hidden="true"/><input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={160} placeholder="Search by name or slug" /></label><button className="secondary-button" type="submit">Search</button>{search && <button className="text-action" type="button" onClick={clearSearch}>Clear</button>}</form><label className="platform-archive-filter"><input type="checkbox" checked={includeArchived} onChange={event => { setLoading(true); setPage(0); setIncludeArchived(event.target.checked); }} />Show removed</label></div>
    {loading ? <div className="loading-state" aria-live="polite"><span /> Loading organizations…</div> : organizations.length > 0 && <div className="organization-list platform-directory">{organizations.map(org => <div className={`organization-row platform-organization-row ${org.status.toLowerCase()}`} key={org.id}><span className="org-monogram platform"><ShieldCheck /></span><span className="platform-organization-identity"><strong>{org.displayName}</strong><small>/{org.slug} · {organizationDescription(org.status)}</small></span><span className={`status-label ${org.status.toLowerCase()}`}>{organizationStatusLabel(org.status)}</span><span className="platform-organization-actions">{org.status === "ACTIVE" && <button className="secondary-button compact" type="button" onClick={() => enter(org)} disabled={busyId === org.id}>Sign in<ArrowRight /></button>}<details className="org-lifecycle"><summary aria-label={`Actions for ${org.displayName}`}>Actions</summary><div>{org.status === "ACTIVE" && <button className="text-action warning" type="button" onClick={() => changeStatus(org, "SUSPENDED")} disabled={busyId === org.id}><PauseCircle />Disable</button>}{org.status === "SUSPENDED" && <button className="secondary-button compact" type="button" onClick={() => changeStatus(org, "ACTIVE")} disabled={busyId === org.id}><PlayCircle />Reactivate</button>}{org.status === "ARCHIVED" && <button className="secondary-button compact" type="button" onClick={() => changeStatus(org, "ACTIVE")} disabled={busyId === org.id}><ArchiveRestore />Restore</button>}{org.status !== "ARCHIVED" && <button className="danger-button compact" type="button" onClick={() => archive(org)} disabled={busyId === org.id}><Trash2 />Remove</button>}</div></details></span></div>)}</div>}
    {!loading && !error && !organizations.length && <div className="empty-state empty-state-bordered"><Building2/><h2>No organization found</h2><p>{search ? "Try another term or clear the search." : "The registered organizations will appear here."}</p>{search && <button className="secondary-button" type="button" onClick={clearSearch}>Clear search</button>}</div>}
    {totalPages > 1 && <nav className="pagination" aria-label="Organization pagination"><button className="secondary-button" disabled={page === 0} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Prev</button><span>Page {page + 1} of {totalPages}</span><button className="secondary-button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); setPage(value => value + 1); }}>Next</button></nav>}
  </AppShell>;
}

function organizationStatusLabel(status: OrganizationStatus) {
  return { ACTIVE: "Active", SUSPENDED: "Suspended", ARCHIVED: "Removed" }[status];
}

function organizationDescription(status: OrganizationStatus) {
  return { ACTIVE: "available for operation", SUSPENDED: "access temporarily blocked", ARCHIVED: "out of operation; preserved history" }[status];
}
