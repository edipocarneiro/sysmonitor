"use client";

import { Building2, Check, Copy, KeyRound, Link2, Pencil, Plus, Search, UserPlus, Users, X } from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { apiFetch } from "@/lib/api";
import { Page, TenantRole } from "@/lib/inventory";

type MembershipOrganization = { id: string; slug: string; displayName: string; role: TenantRole };
type PlatformOrganization = { id: string; slug: string; displayName: string; status: "ACTIVE" | "SUSPENDED" | "ARCHIVED" };
type UserMembership = { organizationId: string; organizationName: string; organizationSlug: string; organizationStatus: "ACTIVE" | "SUSPENDED" | "ARCHIVED"; role: TenantRole; status: "INVITED" | "ACTIVE" | "SUSPENDED" };
type PlatformUser = { id: string; name: string; email: string; platformRole?: "PLATFORM_ADMIN"; enabled: boolean; passwordChangeRequired: boolean; memberships: UserMembership[] };
type UpdateUserPayload = { name: string; enabled: boolean; organizations: { organizationId: string; role: TenantRole }[]; temporaryPassword?: string };
type ProvisionedUser = { id: string; name: string; email: string; created: boolean; activationToken?: string; activationExpiresAt?: string; organizationIds: string[] };
type Invitation = { id: string; token: string; expiresAt: string };
type IssuedAccess = { title: string; description: string; setupUrl?: string; expiresAt?: string };
export type AdministrationView = "access" | "organizations" | "users";

export function AccessAdministration({ platformAdmin, organizations, view }: {
  platformAdmin: boolean;
  organizations: MembershipOrganization[];
  view: AdministrationView;
}) {
  const [platformOrganizations, setPlatformOrganizations] = useState<PlatformOrganization[]>([]);
  const [tenantOrganizations, setTenantOrganizations] = useState(organizations);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [organizationPage, setOrganizationPage] = useState(0);
  const [organizationPages, setOrganizationPages] = useState(0);
  const [organizationSearchDraft, setOrganizationSearchDraft] = useState("");
  const [organizationSearch, setOrganizationSearch] = useState("");
  const [userPage, setUserPage] = useState(0);
  const [userPages, setUserPages] = useState(0);
  const [organizationLoading, setOrganizationLoading] = useState(platformAdmin);
  const [userLoading, setUserLoading] = useState(platformAdmin);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<IssuedAccess | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userSearchDraft, setUserSearchDraft] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const confirmAction = useConfirmDialog();

  const administeredOrganizations = useMemo(() => tenantOrganizations.filter(value => value.role === "ADMIN"), [tenantOrganizations]);

  useEffect(() => {
    if (!platformAdmin) return;
    let active = true;
    apiFetch<Page<PlatformOrganization>>(`/api/v1/platform/organizations?size=20&page=${organizationPage}&q=${encodeURIComponent(organizationSearch)}`).then(result => {
      if (!active) return;
      setPlatformOrganizations(result.content);
      setOrganizationPages(result.totalPages);
    }).catch(reason => {
      if (active) setError(message(reason, "Could not load access administration."));
    }).finally(() => { if (active) setOrganizationLoading(false); });
    return () => { active = false; };
  }, [platformAdmin, organizationPage, organizationSearch]);

  useEffect(() => {
    if (!platformAdmin) return;
    let active = true;
    apiFetch<Page<PlatformUser>>(`/api/v1/platform/users?size=20&page=${userPage}&q=${encodeURIComponent(userSearch)}`).then(result => {
      if (!active) return;
      setUsers(result.content);
      setUserPages(result.totalPages);
    }).catch(reason => {
      if (active) setError(message(reason, "Could not load platform users."));
    }).finally(() => { if (active) setUserLoading(false); });
    return () => { active = false; };
  }, [platformAdmin, userPage, userSearch]);

  if (!platformAdmin && !administeredOrganizations.length) return null;

  async function reloadUsers() {
    const result = await apiFetch<Page<PlatformUser>>(`/api/v1/platform/users?size=20&page=${userPage}&q=${encodeURIComponent(userSearch)}`);
    setUsers(result.content); setUserPages(result.totalPages);
  }

  async function provision(event: FormEvent<HTMLFormElement>, access: Record<string, TenantRole>) {
    event.preventDefault(); setError(""); setIssued(null);
    const form = event.currentTarget;
    const selected = Object.entries(access).map(([organizationId, role]) => ({ organizationId, role }));
    if (!selected.length) { setError("Select at least one organization for the new access."); return false; }
    const data = new FormData(form);
    try {
      const result = await apiFetch<ProvisionedUser>("/api/v1/platform/users", { method: "POST", body: JSON.stringify({
        name: data.get("name"), email: data.get("email"), organizations: selected,
      }) });
      const setupUrl = result.activationToken ? `${window.location.origin}/account/setup#recoveryToken=${encodeURIComponent(result.activationToken)}` : undefined;
      setIssued({
        title: result.created ? "User created and linked" : "Memberships updated",
        description: result.created ? "Send this link to the user. They have 24 hours to set a password." : "This account already exists. Access was granted without changing the password.",
        setupUrl, expiresAt: result.activationExpiresAt,
      });
      form.reset();
      try { await reloadUsers(); }
      catch { setError("Access was saved, but the user list could not be updated. Reopen this area to try again."); }
      return true;
    } catch (reason) { setError(message(reason, "Could not provision user.")); return false; }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setIssued(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const slug = String(data.get("organization"));
    try {
      const invitation = await apiFetch<Invitation>(`/api/v1/orgs/${slug}/invitations`, { method: "POST", body: JSON.stringify({ email: data.get("email"), role: data.get("role") }) });
      setIssued({
        title: "Invitation generated",
        description: "Send this link to the user. The account will be created, or linked if the email already exists, when it sets the password.",
        setupUrl: `${window.location.origin}/account/setup#invitationToken=${encodeURIComponent(invitation.token)}`,
        expiresAt: invitation.expiresAt,
      });
      form.reset();
      return true;
    } catch (reason) { setError(message(reason, "Unable to generate invitation.")); return false; }
  }

  async function updateOrganization(org: PlatformOrganization | MembershipOrganization, displayName: string, status?: PlatformOrganization["status"]) {
    setError("");
    try {
      if (platformAdmin) {
        const updated = await apiFetch<PlatformOrganization>(`/api/v1/platform/organizations/${org.id}`, { method: "PATCH", body: JSON.stringify({ displayName, status }) });
        setPlatformOrganizations(current => current.map(value => value.id === updated.id ? updated : value));
      } else {
        const updated = await apiFetch<MembershipOrganization>(`/api/v1/orgs/${org.slug}`, { method: "PATCH", body: JSON.stringify({ displayName }) });
        setTenantOrganizations(current => current.map(value => value.id === updated.id ? updated : value));
      }
      setIssued({ title: "Organization updated", description: "The new name will be used on the organization's selectors and screens." });
    } catch (reason) { setError(message(reason, "Unable to update the organization.")); }
  }

  async function updateUser(user: PlatformUser, payload: UpdateUserPayload, action: "account" | "password") {
    setError(""); setIssued(null);
    if (action === "account") {
      const currentOrganizationIds = new Set(user.memberships.filter(value => value.status === "ACTIVE").map(value => value.organizationId));
      const nextOrganizationIds = new Set(payload.organizations.map(value => value.organizationId));
      const removed = [...currentOrganizationIds].filter(value => !nextOrganizationIds.has(value)).length;
      const disabling = user.enabled && !payload.enabled;
      if ((removed > 0 || disabling) && !await confirmAction({
        title: disabling ? "Disable this account?" : "Remove account access?",
        description: disabling
          ? `${user.name} will lose access immediately and all sessions will end.${removed ? ` This will also suspend ${removed} active memberships.` : ""}`
          : `${removed} ${removed === 1 ? "active membership will be suspended" : "active memberships will be suspended"}. Audit history will be preserved.`,
        confirmLabel: disabling ? "Disable account" : "Remove access",
        tone: "warning",
      })) return false;
    }
    const updated = await apiFetch<PlatformUser>(`/api/v1/platform/users/${user.id}`, {
      method: "PATCH", body: JSON.stringify(payload),
    });
    setUsers(current => current.map(value => value.id === updated.id ? updated : value));
    setEditingUserId(null);
    setIssued({
      title: action === "password" ? "Temporary password defined" : "Account and access updated",
      description: action === "password"
        ? "The new password should be changed at the next login and all previous sessions closed."
        : "Name, account status and organization access updated.",
    });
    return true;
  }

  const editableOrganizations = platformAdmin ? platformOrganizations : administeredOrganizations;
  function applyUserSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = userSearchDraft.trim();
    if (next === userSearch && userPage === 0) return;
    setUserLoading(true); setEditingUserId(null); setUserPage(0); setUserSearch(next);
  }
  function clearUserSearch() {
    setUserSearchDraft("");
    if (!userSearch && userPage === 0) return;
    setUserLoading(true); setEditingUserId(null); setUserPage(0); setUserSearch("");
  }
  function applyOrganizationSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = organizationSearchDraft.trim();
    if (next === organizationSearch && organizationPage === 0) return;
    setOrganizationLoading(true); setOrganizationPage(0); setOrganizationSearch(next);
  }
  function clearOrganizationSearch() {
    setOrganizationSearchDraft("");
    if (!organizationSearch && organizationPage === 0) return;
    setOrganizationLoading(true); setOrganizationPage(0); setOrganizationSearch("");
  }
  const heading = {
    access: { icon: UserPlus, title: "People and access", description: platformAdmin ? "Select the organizations and the role in each one." : "Invite people only to the organizations in which you are administrator." },
    organizations: { icon: Building2, title: "Organizations", description: "Name and registration status." },
    users: { icon: Users, title: "Platform users", description: "Accounts with access to the platform." },
  }[view];
  const HeadingIcon = heading.icon;
  return <section className="settings-workspace-panel access-administration" aria-labelledby="access-administration-title">
    <div className="settings-panel-heading administration-heading"><HeadingIcon /><div><h2 id="access-administration-title">{heading.title}</h2><p>{heading.description}</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {issued && <IssuedAccessPanel value={issued} onClose={() => setIssued(null)} />}
    {view === "access" && (platformAdmin ? <PlatformProvisionForm organizations={platformOrganizations.filter(value => value.status === "ACTIVE")} onSubmit={provision} /> : <TenantInvitationForm organizations={administeredOrganizations} onSubmit={invite} />)}
    {view === "organizations" && <>{platformAdmin && <form className="inventory-search settings-directory-search" role="search" aria-label="Search organizations you manage" onSubmit={applyOrganizationSearch}><label><span className="visually-hidden">Organization name or slug</span><Search aria-hidden="true"/><input value={organizationSearchDraft} onChange={event => setOrganizationSearchDraft(event.target.value)} maxLength={160} placeholder="Search by name or slug" /></label><button className="secondary-button" type="submit">Search</button>{organizationSearch && <button className="text-action" type="button" onClick={clearOrganizationSearch}>Clear</button>}</form>}{platformAdmin && organizationLoading ? <div className="loading-state" aria-live="polite"><span /> Loading organizations…</div> : <div className="organization-editor-list">{editableOrganizations.map(org => <OrganizationEditor key={org.id} organization={org} platform={platformAdmin} onSave={updateOrganization} />)}{!editableOrganizations.length && <p className="list-placeholder">No administration organization has been found.</p>}</div>}{platformAdmin && organizationPages > 1 && <nav className="pagination" aria-label="Organization pagination"><button className="secondary-button" type="button" disabled={organizationPage === 0} onClick={() => { setOrganizationLoading(true); setOrganizationPage(value => value - 1); }}>Prev</button><span>Page {organizationPage + 1} of {organizationPages}</span><button className="secondary-button" type="button" disabled={organizationPage + 1 >= organizationPages} onClick={() => { setOrganizationLoading(true); setOrganizationPage(value => value + 1); }}>Next</button></nav>}</>}
    {view === "users" && platformAdmin && <>
      <form className="inventory-search settings-directory-search" role="search" aria-label="Search Users" onSubmit={applyUserSearch}><label><span className="visually-hidden">User name or email</span><Search aria-hidden="true"/><input value={userSearchDraft} onChange={event => setUserSearchDraft(event.target.value)} maxLength={160} placeholder="Search by name or email" /></label><button className="secondary-button" type="submit">Search</button>{userSearch && <button className="text-action" type="button" onClick={clearUserSearch}>Clear</button>}</form>
      {userLoading ? <div className="loading-state" aria-live="polite"><span /> Loading users…</div> : <div className="platform-user-list">{users.map(user => {
        const activeMemberships = user.memberships.filter(value => value.status === "ACTIVE");
        const editing = editingUserId === user.id;
        return <div className={`platform-user-entry ${editing ? "editing" : ""}`} key={user.id}>
          <article className="platform-user-row">
            <span className="user-monogram">{initials(user.name)}</span>
            <div><strong>{user.name}</strong><small>{user.email}</small><div className="membership-chips">{user.platformRole === "PLATFORM_ADMIN" && <span className="role-label">Global administrator</span>}{activeMemberships.map(value => <span className="membership-chip active" key={value.organizationId}>{value.organizationName} · {roleLabel(value.role)}</span>)}{!activeMemberships.length && <span className="membership-chip neutral">No active organization</span>}{user.passwordChangeRequired && <span className="membership-chip warning">Password change required</span>}</div></div>
            <span className={`status-label ${user.enabled ? "active" : "suspended"}`}>{user.enabled ? "Active" : "Deactivated"}</span>
            <button className="secondary-button user-edit-button" type="button" aria-expanded={editing} aria-controls={`user-editor-${user.id}`} onClick={() => setEditingUserId(current => current === user.id ? null : user.id)}><Pencil />{editing ? "Close" : "Edit"}</button>
          </article>
          {editing && <UserEditor user={user} organizations={platformOrganizations} onSave={updateUser} onClose={() => setEditingUserId(null)} />}
        </div>;
      })}{!users.length && <div className="empty-state compact-empty"><Users/><h2>No user found</h2><p>{userSearch ? "Review the term or clear the search to view the entire directory." : "No user was registered on the platform."}</p>{userSearch && <button className="secondary-button" type="button" onClick={clearUserSearch}>Clear search</button>}</div>}</div>}
      {userPages > 1 && <nav className="pagination" aria-label="User pagination"><button className="secondary-button" type="button" disabled={userPage === 0} onClick={() => { setUserLoading(true); setUserPage(value => value - 1); }}>Prev</button><span>Page {userPage + 1} of {userPages}</span><button className="secondary-button" type="button" disabled={userPage + 1 >= userPages} onClick={() => { setUserLoading(true); setUserPage(value => value + 1); }}>Next</button></nav>}
    </>}
  </section>;
}

function UserEditor({ user, organizations, onSave, onClose }: { user: PlatformUser; organizations: PlatformOrganization[]; onSave: (user: PlatformUser, payload: UpdateUserPayload, action: "account" | "password") => Promise<boolean>; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<"access" | "password">("access");
  const [name, setName] = useState(user.name);
  const [enabled, setEnabled] = useState(user.enabled);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accountError, setAccountError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [access, setAccess] = useState<Record<string, TenantRole>>(() => Object.fromEntries(
    user.memberships.filter(value => value.status === "ACTIVE").map(value => [value.organizationId, value.role]),
  ));
  const activeOrganizations = Array.from(new Map([
    ...organizations.filter(value => value.status === "ACTIVE").map(value => [value.id, value] as const),
    ...user.memberships.filter(value => value.status === "ACTIVE" && value.organizationStatus === "ACTIVE")
      .map(value => [value.organizationId, { id: value.organizationId, slug: value.organizationSlug,
        displayName: value.organizationName, status: "ACTIVE" as const }] as const),
  ]).values());
  const unavailableAccessCount = user.memberships.filter(value => value.status === "ACTIVE"
    && value.organizationStatus !== "ACTIVE").length;
  const initialAccess: Record<string, TenantRole> = Object.fromEntries(user.memberships.filter(value => value.status === "ACTIVE" && value.organizationStatus === "ACTIVE")
    .map(value => [value.organizationId, value.role]));
  const accessChanges = Array.from(new Set([...Object.keys(initialAccess), ...Object.keys(access)]))
    .filter(id => initialAccess[id] !== access[id]).length;
  const accountChanges = Number(name.trim() !== user.name) + Number(enabled !== user.enabled) + accessChanges;
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  const organizationsPayload = () => Object.entries(access)
    .map(([organizationId, role]) => ({ organizationId, role }));
  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountError("");
    setAccountBusy(true);
    try {
      const saved = await onSave(user, {
        name, enabled,
        organizations: organizationsPayload(),
      }, "account");
      if (saved) dialogRef.current?.close();
    } catch (reason) { setAccountError(message(reason, "Could not update user.")); }
    finally { setAccountBusy(false); }
  }
  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPasswordError("");
    if (!temporaryPassword) { setPasswordError("Please enter the new temporary password."); return; }
    if (temporaryPassword !== confirmation) { setPasswordError("The temporary passwords do not match."); return; }
    setPasswordBusy(true);
    try {
      const saved = await onSave(user, {
        name: user.name,
        enabled: user.enabled,
        organizations: user.memberships.filter(value => value.status === "ACTIVE" && value.organizationStatus === "ACTIVE").map(value => ({ organizationId: value.organizationId, role: value.role })),
        temporaryPassword,
      }, "password");
      if (saved) dialogRef.current?.close();
    } catch (reason) { setPasswordError(message(reason, "Could not reset password.")); }
    finally { setPasswordBusy(false); }
  }
  const accessTab = section === "access";
  const panelId = `user-${section}-${user.id}`;
  const chooseTab = (next: typeof section) => {
    setSection(next);
    document.getElementById(`user-${next}-tab-${user.id}`)?.focus();
  };
  return <dialog ref={dialogRef} id={`user-editor-${user.id}`} className="platform-user-editor-dialog"
    aria-labelledby={`user-editor-title-${user.id}`} onClose={onClose}>
    <header className="user-editor-heading">
      <div><h2 id={`user-editor-title-${user.id}`} title={user.name}>Edit {user.name}</h2><small title={user.email}>{user.email}</small></div>
      <button className="icon-button" type="button" aria-label="Close user edit" onClick={() => dialogRef.current?.close()}><X /></button>
    </header>
    <div className="user-editor-tabs" role="tablist" aria-label="Editing task" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Home") chooseTab("access");
      else if (event.key === "End") chooseTab("password");
      else chooseTab(accessTab ? "password" : "access");
    }}>
      <button id={`user-access-tab-${user.id}`} type="button" role="tab" aria-selected={accessTab} tabIndex={accessTab ? 0 : -1}
        aria-controls={`user-access-${user.id}`} onClick={() => setSection("access")}><Users/>Account and access</button>
      <button id={`user-password-tab-${user.id}`} type="button" role="tab" aria-selected={!accessTab} tabIndex={accessTab ? -1 : 0}
        aria-controls={`user-password-${user.id}`} onClick={() => setSection("password")}><KeyRound/>Reset Password</button>
    </div>
    <div key={section} className="user-editor-body" id={panelId} role="tabpanel" aria-labelledby={`user-${section}-tab-${user.id}`}>
      {accessTab ? <form id={`${panelId}-form`} className="user-account-form" onSubmit={submitAccount}>
        <div className="form-grid">
          <label><span>Name</span><input value={name} required minLength={2} maxLength={160} autoComplete="name" onChange={event => setName(event.target.value)} /></label>
        </div>
        <label className="user-enabled-toggle"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
          <span><strong>Active Account</strong><small>Disabling the account ends all sessions and prevents sign-in.</small></span></label>
        <PlatformOrganizationAccessPicker legend="Organization access" subject={user.name} seedOrganizations={activeOrganizations} value={access} onChange={setAccess} />
        {unavailableAccessCount > 0 && <p className="field-help">{unavailableAccessCount === 1 ? "One membership in an unavailable organization will remain" : `${unavailableAccessCount} memberships in unavailable organizations will remain`} only in the audit history.</p>}
      </form> : <form id={`${panelId}-form`} className="temporary-password-section" onSubmit={submitPassword}>
        <div className="form-grid two-columns">
          <label><span>Temporary password</span><input type="password" value={temporaryPassword} required minLength={12} maxLength={128} autoComplete="new-password" onChange={event => setTemporaryPassword(event.target.value)} /><small>Use 12 to 128 characters and share over a secure channel.</small></label>
          <label><span>Confirm temporary password</span><input type="password" value={confirmation} required minLength={12} maxLength={128} autoComplete="new-password" onChange={event => setConfirmation(event.target.value)} /></label>
        </div>
        <p className="password-impact">All current sessions will end. The user must change their password at next sign-in.</p>
      </form>}
    </div>
    <footer className="user-editor-actions">
      {(accessTab ? accountError : passwordError) && <p className="form-error" role="alert">{accessTab ? accountError : passwordError}</p>}
      <span className="user-change-count" role="status">{accessTab && accountChanges > 0 && `${accountChanges} ${accountChanges === 1 ? "pending change" : "pending changes"}`}</span>
      <button className="secondary-button" type="button" onClick={() => dialogRef.current?.close()}>Cancel</button>
      {accessTab ? <button className="primary-button" type="submit" form={`${panelId}-form`} disabled={accountBusy || accountChanges === 0}>{accountBusy ? "Saving…" : "Save Changes"}</button>
        : <button className="danger-button" type="submit" form={`${panelId}-form`} disabled={passwordBusy}>{passwordBusy ? "Resetting…" : "Reset Password"}</button>}
    </footer>
  </dialog>;
}

function PlatformProvisionForm({ organizations, onSubmit }: { organizations: PlatformOrganization[]; onSubmit: (event: FormEvent<HTMLFormElement>, access: Record<string, TenantRole>) => Promise<boolean> }) {
  const [access, setAccess] = useState<Record<string, TenantRole>>({});
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { setBusy(true); try { if (await onSubmit(event, access)) setAccess({}); } finally { setBusy(false); } }
  return <form className="access-provision-form" onSubmit={submit}>
    <div className="settings-title"><UserPlus /><div><h3>Identity and access</h3><p>For existing users, this updates selected permissions and keeps the current password.</p></div></div>
    <div className="form-grid two-columns"><label><span>Name</span><input name="name" required minLength={2} maxLength={160} autoComplete="name" /></label><label><span>E-mail</span><input name="email" type="email" required maxLength={320} autoComplete="email" /></label></div>
    <PlatformOrganizationAccessPicker legend="Organizations and roles" subject="the new user" seedOrganizations={organizations} value={access} onChange={setAccess} />
    <button className="primary-button" disabled={busy}><Plus />{busy ? "Saving…" : "Save identity and access"}</button>
  </form>;
}

function PlatformOrganizationAccessPicker({ legend, subject, seedOrganizations, value, onChange }: {
  legend: string; subject: string; seedOrganizations: PlatformOrganization[];
  value: Record<string, TenantRole>; onChange: (value: Record<string, TenantRole>) => void;
}) {
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState(seedOrganizations);
  const [known, setKnown] = useState<Record<string, PlatformOrganization>>(() => Object.fromEntries(seedOrganizations.map(org => [org.id, org])));
  useEffect(() => {
    let active = true;
    apiFetch<Page<PlatformOrganization>>(`/api/v1/platform/organizations?size=20&page=${page}&q=${encodeURIComponent(search)}`)
      .then(result => {
        if (!active) return;
        const available = result.content.filter(org => org.status === "ACTIVE");
        setOptions(available); setTotalPages(result.totalPages);
        setKnown(current => ({ ...current, ...Object.fromEntries(available.map(org => [org.id, org])) }));
      })
      .catch(() => { if (active) setOptions([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, search]);
  const selectedOutsidePage = Object.keys(value).map(id => known[id]).filter((org): org is PlatformOrganization => Boolean(org) && !options.some(option => option.id === org.id));
  const visible = [...selectedOutsidePage, ...options];
  function toggle(org: PlatformOrganization, checked: boolean) {
    const next = { ...value };
    if (checked) next[org.id] = "VIEWER"; else delete next[org.id];
    onChange(next);
  }
  function applySearch() {
    const next = searchDraft.trim();
    if (next === search && page === 0) return;
    setLoading(true); setPage(0); setSearch(next);
  }
  return <fieldset className="organization-access-picker remote-access-picker"><legend>{legend}</legend>
    <div className="access-picker-toolbar"><div role="search" aria-label={`Search organizations for ${subject}`}><label><Search/><span className="visually-hidden">Name or slug</span><input value={searchDraft} maxLength={160} placeholder="Search organizations" onChange={event => setSearchDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); applySearch(); } }} /></label><button className="secondary-button" type="button" onClick={applySearch}>Search</button></div><span>{Object.keys(value).length} {Object.keys(value).length === 1 ? "selected" : "selected"}</span></div>
    {loading && <div className="loading-state compact" aria-live="polite"><span/> Loading organizations…</div>}
    {!loading && visible.map(org => <div className="organization-access-row" key={org.id}><label><input type="checkbox" checked={Boolean(value[org.id])} onChange={event => toggle(org, event.target.checked)} /><span><strong>{org.displayName}</strong><small>/{org.slug}{selectedOutsidePage.some(selected => selected.id === org.id) ? " · selected outside this page" : ""}</small></span></label>{value[org.id] && <select aria-label={`Role for ${subject} in ${org.displayName}`} value={value[org.id]} onChange={event => onChange({ ...value, [org.id]: event.target.value as TenantRole })}><option value="ADMIN">Admin</option><option value="OPERATOR">Operator</option><option value="VIEWER">Viewer</option></select>}</div>)}
    {!loading && !visible.length && <p className="organization-access-empty">No active organization matches the search.</p>}
    {totalPages > 1 && <nav className="access-picker-pagination" aria-label="Organization pagination"><button type="button" disabled={page === 0} onClick={() => { setLoading(true); setPage(current => current - 1); }}>Prev</button><span>Page {page + 1} of {totalPages}</span><button type="button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); setPage(current => current + 1); }}>Next</button></nav>}
  </fieldset>;
}

function TenantInvitationForm({ organizations, onSubmit }: { organizations: MembershipOrganization[]; onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { setBusy(true); try { await onSubmit(event); } finally { setBusy(false); } }
  return <form className="access-provision-form" onSubmit={submit}>
    <div className="settings-title"><UserPlus /><div><h3>Invite User</h3><p>The invitation creates the link only after the recipient sets the password.</p></div></div>
    <div className="form-grid three-columns"><label><span>E-mail</span><input name="email" type="email" required maxLength={320} /></label><label><span>Organization</span><select name="organization" required>{organizations.map(org => <option value={org.slug} key={org.id}>{org.displayName}</option>)}</select></label><label><span>Role</span><select name="role" defaultValue="VIEWER"><option value="ADMIN">Admin</option><option value="OPERATOR">Operator</option><option value="VIEWER">Viewer</option></select></label></div>
    <button className="primary-button" disabled={busy}><Link2 />{busy ? "Generating…" : "Generate Invitation"}</button>
  </form>;
}

function OrganizationEditor({ organization, platform, onSave }: { organization: PlatformOrganization | MembershipOrganization; platform: boolean; onSave: (org: PlatformOrganization | MembershipOrganization, name: string, status?: PlatformOrganization["status"]) => Promise<void> }) {
  const [name, setName] = useState(organization.displayName);
  const [status, setStatus] = useState<PlatformOrganization["status"]>("status" in organization ? organization.status : "ACTIVE");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); try { await onSave(organization, name, platform ? status : undefined); } finally { setBusy(false); } }
  return <form className="organization-editor" onSubmit={submit}>
    <div className="organization-editor-identity"><span className="org-monogram platform"><Building2 /></span><span><strong>{organization.displayName}</strong><small>/{organization.slug} · Permanent identifier</small></span></div>
    <div className="organization-editor-controls">
      <label><span>Display name</span><input value={name} required maxLength={160} onChange={event => setName(event.target.value)} /></label>
      {platform && <label><span>Status</span><select value={status} onChange={event => setStatus(event.target.value as PlatformOrganization["status"])}><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option></select></label>}
      <button className="secondary-button" disabled={busy}>{busy ? "Saving…" : "Save Changes"}</button>
    </div>
  </form>;
}

function IssuedAccessPanel({ value, onClose }: { value: IssuedAccess; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  async function copy() {
    if (!value.setupUrl) return;
    setCopyError("");
    try { await navigator.clipboard.writeText(value.setupUrl); setCopied(true); }
    catch { setCopyError("Clipboard unavailable. Select and copy the link manually."); }
  }
  return <aside className={`${value.setupUrl ? "secret-once" : "success-message"} access-issued ${value.setupUrl ? "" : "access-issued-simple"}`} aria-label="Access management result" aria-live="polite"><Check /><div><strong>{value.title}</strong><p>{value.description}</p>{value.setupUrl && <><code>{value.setupUrl}</code><small>Expires at {value.expiresAt ? new Date(value.expiresAt).toLocaleString("en-US") : "24 hours"}. The token will not be displayed again.</small>{copyError && <span className="copy-error">{copyError}</span>}</>}</div><div className="issued-actions">{value.setupUrl && <button className="secondary-button" type="button" onClick={copy}><Copy />{copied ? "Copied" : "Copy Link"}</button>}<button className="text-action" type="button" onClick={onClose}>Close</button></div></aside>;
}

function roleLabel(role: TenantRole) { return { ADMIN: "Admin", OPERATOR: "Operator", VIEWER: "Viewer" }[role]; }
function initials(name: string) { return name.split(/\s+/).slice(0, 2).map(value => value[0]).join("").toUpperCase(); }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
