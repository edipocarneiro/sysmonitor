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
      if (active) setError(message(reason, "Não foi possível carregar a administração de acessos."));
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
      if (active) setError(message(reason, "Não foi possível carregar os usuários da plataforma."));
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
    if (!selected.length) { setError("Selecione ao menos uma organização para o novo acesso."); return false; }
    const data = new FormData(form);
    try {
      const result = await apiFetch<ProvisionedUser>("/api/v1/platform/users", { method: "POST", body: JSON.stringify({
        name: data.get("name"), email: data.get("email"), organizations: selected,
      }) });
      const setupUrl = result.activationToken ? `${window.location.origin}/account/setup#recoveryToken=${encodeURIComponent(result.activationToken)}` : undefined;
      setIssued({
        title: result.created ? "Usuário criado e vinculado" : "Vínculos do usuário atualizados",
        description: result.created ? "Envie o link abaixo ao usuário. Ele poderá definir a senha durante as próximas 24 horas." : "A identidade já existia; os acessos selecionados foram ativados sem alterar a senha atual.",
        setupUrl, expiresAt: result.activationExpiresAt,
      });
      form.reset();
      try { await reloadUsers(); }
      catch { setError("O acesso foi salvo, mas a lista de usuários não pôde ser atualizada. Reabra esta área para tentar novamente."); }
      return true;
    } catch (reason) { setError(message(reason, "Não foi possível provisionar o usuário.")); return false; }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setIssued(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const slug = String(data.get("organization"));
    try {
      const invitation = await apiFetch<Invitation>(`/api/v1/orgs/${slug}/invitations`, { method: "POST", body: JSON.stringify({ email: data.get("email"), role: data.get("role") }) });
      setIssued({
        title: "Convite gerado",
        description: "Envie este link ao usuário. A conta será criada, ou vinculada se o e-mail já existir, quando ele definir a senha.",
        setupUrl: `${window.location.origin}/account/setup#invitationToken=${encodeURIComponent(invitation.token)}`,
        expiresAt: invitation.expiresAt,
      });
      form.reset();
      return true;
    } catch (reason) { setError(message(reason, "Não foi possível gerar o convite.")); return false; }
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
      setIssued({ title: "Organização atualizada", description: "O novo nome será usado nos seletores e telas da organização." });
    } catch (reason) { setError(message(reason, "Não foi possível atualizar a organização.")); }
  }

  async function updateUser(user: PlatformUser, payload: UpdateUserPayload, action: "account" | "password") {
    setError(""); setIssued(null);
    if (action === "account") {
      const currentOrganizationIds = new Set(user.memberships.filter(value => value.status === "ACTIVE").map(value => value.organizationId));
      const nextOrganizationIds = new Set(payload.organizations.map(value => value.organizationId));
      const removed = [...currentOrganizationIds].filter(value => !nextOrganizationIds.has(value)).length;
      const disabling = user.enabled && !payload.enabled;
      if ((removed > 0 || disabling) && !await confirmAction({
        title: disabling ? "Desativar esta conta?" : "Remover acessos da conta?",
        description: disabling
          ? `${user.name} perderá o acesso imediatamente e todas as sessões serão encerradas.${removed ? ` Também serão suspensos ${removed} vínculos ativos.` : ""}`
          : `${removed} ${removed === 1 ? "vínculo ativo será suspenso" : "vínculos ativos serão suspensos"}. O histórico de auditoria será preservado.`,
        confirmLabel: disabling ? "Desativar conta" : "Remover acessos",
        tone: "warning",
      })) return false;
    }
    const updated = await apiFetch<PlatformUser>(`/api/v1/platform/users/${user.id}`, {
      method: "PATCH", body: JSON.stringify(payload),
    });
    setUsers(current => current.map(value => value.id === updated.id ? updated : value));
    setEditingUserId(null);
    setIssued({
      title: action === "password" ? "Senha temporária definida" : "Conta e acessos atualizados",
      description: action === "password"
        ? "A nova senha deverá ser alterada no próximo login e todas as sessões anteriores foram encerradas."
        : "Nome, situação da conta e acessos às organizações foram atualizados.",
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
    access: { icon: UserPlus, title: "Pessoas e acessos", description: platformAdmin ? "Selecione as organizações e o papel em cada uma." : "Convide pessoas somente para as organizações em que você é administrador." },
    organizations: { icon: Building2, title: "Organizações", description: "Nome e situação cadastral." },
    users: { icon: Users, title: "Usuários da plataforma", description: "Contas com acesso à plataforma." },
  }[view];
  const HeadingIcon = heading.icon;
  return <section className="settings-workspace-panel access-administration" aria-labelledby="access-administration-title">
    <div className="settings-panel-heading administration-heading"><HeadingIcon /><div><h2 id="access-administration-title">{heading.title}</h2><p>{heading.description}</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {issued && <IssuedAccessPanel value={issued} onClose={() => setIssued(null)} />}
    {view === "access" && (platformAdmin ? <PlatformProvisionForm organizations={platformOrganizations.filter(value => value.status === "ACTIVE")} onSubmit={provision} /> : <TenantInvitationForm organizations={administeredOrganizations} onSubmit={invite} />)}
    {view === "organizations" && <>{platformAdmin && <form className="inventory-search settings-directory-search" role="search" aria-label="Buscar organizações administráveis" onSubmit={applyOrganizationSearch}><label><span className="visually-hidden">Nome ou slug da organização</span><Search aria-hidden="true"/><input value={organizationSearchDraft} onChange={event => setOrganizationSearchDraft(event.target.value)} maxLength={160} placeholder="Buscar por nome ou slug" /></label><button className="secondary-button" type="submit">Buscar</button>{organizationSearch && <button className="text-action" type="button" onClick={clearOrganizationSearch}>Limpar</button>}</form>}{platformAdmin && organizationLoading ? <div className="loading-state" aria-live="polite"><span /> Carregando organizações…</div> : <div className="organization-editor-list">{editableOrganizations.map(org => <OrganizationEditor key={org.id} organization={org} platform={platformAdmin} onSave={updateOrganization} />)}{!editableOrganizations.length && <p className="list-placeholder">Nenhuma organização administrável foi encontrada.</p>}</div>}{platformAdmin && organizationPages > 1 && <nav className="pagination" aria-label="Paginação de organizações"><button className="secondary-button" type="button" disabled={organizationPage === 0} onClick={() => { setOrganizationLoading(true); setOrganizationPage(value => value - 1); }}>Anterior</button><span>Página {organizationPage + 1} de {organizationPages}</span><button className="secondary-button" type="button" disabled={organizationPage + 1 >= organizationPages} onClick={() => { setOrganizationLoading(true); setOrganizationPage(value => value + 1); }}>Próxima</button></nav>}</>}
    {view === "users" && platformAdmin && <>
      <form className="inventory-search settings-directory-search" role="search" aria-label="Buscar usuários" onSubmit={applyUserSearch}><label><span className="visually-hidden">Nome ou e-mail do usuário</span><Search aria-hidden="true"/><input value={userSearchDraft} onChange={event => setUserSearchDraft(event.target.value)} maxLength={160} placeholder="Buscar por nome ou e-mail" /></label><button className="secondary-button" type="submit">Buscar</button>{userSearch && <button className="text-action" type="button" onClick={clearUserSearch}>Limpar</button>}</form>
      {userLoading ? <div className="loading-state" aria-live="polite"><span /> Carregando usuários…</div> : <div className="platform-user-list">{users.map(user => {
        const activeMemberships = user.memberships.filter(value => value.status === "ACTIVE");
        const editing = editingUserId === user.id;
        return <div className={`platform-user-entry ${editing ? "editing" : ""}`} key={user.id}>
          <article className="platform-user-row">
            <span className="user-monogram">{initials(user.name)}</span>
            <div><strong>{user.name}</strong><small>{user.email}</small><div className="membership-chips">{user.platformRole === "PLATFORM_ADMIN" && <span className="role-label">Administrador global</span>}{activeMemberships.map(value => <span className="membership-chip active" key={value.organizationId}>{value.organizationName} · {roleLabel(value.role)}</span>)}{!activeMemberships.length && <span className="membership-chip neutral">Sem organização ativa</span>}{user.passwordChangeRequired && <span className="membership-chip warning">Troca de senha pendente</span>}</div></div>
            <span className={`status-label ${user.enabled ? "active" : "suspended"}`}>{user.enabled ? "Ativo" : "Desativado"}</span>
            <button className="secondary-button user-edit-button" type="button" aria-expanded={editing} aria-controls={`user-editor-${user.id}`} onClick={() => setEditingUserId(current => current === user.id ? null : user.id)}><Pencil />{editing ? "Fechar" : "Editar"}</button>
          </article>
          {editing && <UserEditor user={user} organizations={platformOrganizations} onSave={updateUser} onClose={() => setEditingUserId(null)} />}
        </div>;
      })}{!users.length && <div className="empty-state compact-empty"><Users/><h2>Nenhum usuário encontrado</h2><p>{userSearch ? "Revise o termo ou limpe a busca para consultar todo o diretório." : "Nenhum usuário foi cadastrado na plataforma."}</p>{userSearch && <button className="secondary-button" type="button" onClick={clearUserSearch}>Limpar busca</button>}</div>}</div>}
      {userPages > 1 && <nav className="pagination" aria-label="Paginação de usuários"><button className="secondary-button" type="button" disabled={userPage === 0} onClick={() => { setUserLoading(true); setUserPage(value => value - 1); }}>Anterior</button><span>Página {userPage + 1} de {userPages}</span><button className="secondary-button" type="button" disabled={userPage + 1 >= userPages} onClick={() => { setUserLoading(true); setUserPage(value => value + 1); }}>Próxima</button></nav>}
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
    } catch (reason) { setAccountError(message(reason, "Não foi possível atualizar o usuário.")); }
    finally { setAccountBusy(false); }
  }
  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPasswordError("");
    if (!temporaryPassword) { setPasswordError("Informe a nova senha temporária."); return; }
    if (temporaryPassword !== confirmation) { setPasswordError("A confirmação da senha temporária não confere."); return; }
    setPasswordBusy(true);
    try {
      const saved = await onSave(user, {
        name: user.name,
        enabled: user.enabled,
        organizations: user.memberships.filter(value => value.status === "ACTIVE" && value.organizationStatus === "ACTIVE").map(value => ({ organizationId: value.organizationId, role: value.role })),
        temporaryPassword,
      }, "password");
      if (saved) dialogRef.current?.close();
    } catch (reason) { setPasswordError(message(reason, "Não foi possível redefinir a senha.")); }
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
      <div><h2 id={`user-editor-title-${user.id}`} title={user.name}>Editar {user.name}</h2><small title={user.email}>{user.email}</small></div>
      <button className="icon-button" type="button" aria-label="Fechar edição do usuário" onClick={() => dialogRef.current?.close()}><X /></button>
    </header>
    <div className="user-editor-tabs" role="tablist" aria-label="Tarefa de edição" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Home") chooseTab("access");
      else if (event.key === "End") chooseTab("password");
      else chooseTab(accessTab ? "password" : "access");
    }}>
      <button id={`user-access-tab-${user.id}`} type="button" role="tab" aria-selected={accessTab} tabIndex={accessTab ? 0 : -1}
        aria-controls={`user-access-${user.id}`} onClick={() => setSection("access")}><Users/>Conta e acessos</button>
      <button id={`user-password-tab-${user.id}`} type="button" role="tab" aria-selected={!accessTab} tabIndex={accessTab ? -1 : 0}
        aria-controls={`user-password-${user.id}`} onClick={() => setSection("password")}><KeyRound/>Redefinir senha</button>
    </div>
    <div key={section} className="user-editor-body" id={panelId} role="tabpanel" aria-labelledby={`user-${section}-tab-${user.id}`}>
      {accessTab ? <form id={`${panelId}-form`} className="user-account-form" onSubmit={submitAccount}>
        <div className="form-grid">
          <label><span>Nome</span><input value={name} required minLength={2} maxLength={160} autoComplete="name" onChange={event => setName(event.target.value)} /></label>
        </div>
        <label className="user-enabled-toggle"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
          <span><strong>Conta ativa</strong><small>Desativar encerra as sessões e bloqueia novos acessos.</small></span></label>
        <PlatformOrganizationAccessPicker legend="Acesso às organizações" subject={user.name} seedOrganizations={activeOrganizations} value={access} onChange={setAccess} />
        {unavailableAccessCount > 0 && <p className="field-help">{unavailableAccessCount === 1 ? "Um vínculo com organização indisponível será mantido" : `${unavailableAccessCount} vínculos com organizações indisponíveis serão mantidos`} apenas no histórico de auditoria.</p>}
      </form> : <form id={`${panelId}-form`} className="temporary-password-section" onSubmit={submitPassword}>
        <div className="form-grid two-columns">
          <label><span>Senha temporária</span><input type="password" value={temporaryPassword} required minLength={12} maxLength={128} autoComplete="new-password" onChange={event => setTemporaryPassword(event.target.value)} /><small>Use de 12 a 128 caracteres e compartilhe por um canal seguro.</small></label>
          <label><span>Confirmar senha temporária</span><input type="password" value={confirmation} required minLength={12} maxLength={128} autoComplete="new-password" onChange={event => setConfirmation(event.target.value)} /></label>
        </div>
        <p className="password-impact">Todas as sessões atuais serão encerradas e a troca será exigida no próximo acesso.</p>
      </form>}
    </div>
    <footer className="user-editor-actions">
      {(accessTab ? accountError : passwordError) && <p className="form-error" role="alert">{accessTab ? accountError : passwordError}</p>}
      <span className="user-change-count" role="status">{accessTab && accountChanges > 0 && `${accountChanges} ${accountChanges === 1 ? "alteração pendente" : "alterações pendentes"}`}</span>
      <button className="secondary-button" type="button" onClick={() => dialogRef.current?.close()}>Cancelar</button>
      {accessTab ? <button className="primary-button" type="submit" form={`${panelId}-form`} disabled={accountBusy || accountChanges === 0}>{accountBusy ? "Salvando…" : "Salvar alterações"}</button>
        : <button className="danger-button" type="submit" form={`${panelId}-form`} disabled={passwordBusy}>{passwordBusy ? "Redefinindo…" : "Redefinir senha"}</button>}
    </footer>
  </dialog>;
}

function PlatformProvisionForm({ organizations, onSubmit }: { organizations: PlatformOrganization[]; onSubmit: (event: FormEvent<HTMLFormElement>, access: Record<string, TenantRole>) => Promise<boolean> }) {
  const [access, setAccess] = useState<Record<string, TenantRole>>({});
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { setBusy(true); try { if (await onSubmit(event, access)) setAccess({}); } finally { setBusy(false); } }
  return <form className="access-provision-form" onSubmit={submit}>
    <div className="settings-title"><UserPlus /><div><h3>Identidade e acessos</h3><p>Para e-mails já cadastrados, esta ação atualiza os acessos selecionados e preserva a senha.</p></div></div>
    <div className="form-grid two-columns"><label><span>Nome</span><input name="name" required minLength={2} maxLength={160} autoComplete="name" /></label><label><span>E-mail</span><input name="email" type="email" required maxLength={320} autoComplete="email" /></label></div>
    <PlatformOrganizationAccessPicker legend="Organizações e papéis" subject="o novo usuário" seedOrganizations={organizations} value={access} onChange={setAccess} />
    <button className="primary-button" disabled={busy}><Plus />{busy ? "Salvando…" : "Salvar identidade e acessos"}</button>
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
    <div className="access-picker-toolbar"><div role="search" aria-label={`Buscar organizações para ${subject}`}><label><Search/><span className="visually-hidden">Nome ou slug</span><input value={searchDraft} maxLength={160} placeholder="Buscar organização" onChange={event => setSearchDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); applySearch(); } }} /></label><button className="secondary-button" type="button" onClick={applySearch}>Buscar</button></div><span>{Object.keys(value).length} {Object.keys(value).length === 1 ? "selecionada" : "selecionadas"}</span></div>
    {loading && <div className="loading-state compact" aria-live="polite"><span/> Carregando organizações…</div>}
    {!loading && visible.map(org => <div className="organization-access-row" key={org.id}><label><input type="checkbox" checked={Boolean(value[org.id])} onChange={event => toggle(org, event.target.checked)} /><span><strong>{org.displayName}</strong><small>/{org.slug}{selectedOutsidePage.some(selected => selected.id === org.id) ? " · selecionada fora desta página" : ""}</small></span></label>{value[org.id] && <select aria-label={`Papel de ${subject} em ${org.displayName}`} value={value[org.id]} onChange={event => onChange({ ...value, [org.id]: event.target.value as TenantRole })}><option value="ADMIN">Administrador</option><option value="OPERATOR">Operador</option><option value="VIEWER">Visualizador</option></select>}</div>)}
    {!loading && !visible.length && <p className="organization-access-empty">Nenhuma organização ativa corresponde à busca.</p>}
    {totalPages > 1 && <nav className="access-picker-pagination" aria-label="Paginação das organizações"><button type="button" disabled={page === 0} onClick={() => { setLoading(true); setPage(current => current - 1); }}>Anterior</button><span>Página {page + 1} de {totalPages}</span><button type="button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); setPage(current => current + 1); }}>Próxima</button></nav>}
  </fieldset>;
}

function TenantInvitationForm({ organizations, onSubmit }: { organizations: MembershipOrganization[]; onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { setBusy(true); try { await onSubmit(event); } finally { setBusy(false); } }
  return <form className="access-provision-form" onSubmit={submit}>
    <div className="settings-title"><UserPlus /><div><h3>Convidar usuário</h3><p>O convite cria o vínculo somente após o destinatário definir a senha.</p></div></div>
    <div className="form-grid three-columns"><label><span>E-mail</span><input name="email" type="email" required maxLength={320} /></label><label><span>Organização</span><select name="organization" required>{organizations.map(org => <option value={org.slug} key={org.id}>{org.displayName}</option>)}</select></label><label><span>Papel</span><select name="role" defaultValue="VIEWER"><option value="ADMIN">Administrador</option><option value="OPERATOR">Operador</option><option value="VIEWER">Visualizador</option></select></label></div>
    <button className="primary-button" disabled={busy}><Link2 />{busy ? "Gerando…" : "Gerar convite"}</button>
  </form>;
}

function OrganizationEditor({ organization, platform, onSave }: { organization: PlatformOrganization | MembershipOrganization; platform: boolean; onSave: (org: PlatformOrganization | MembershipOrganization, name: string, status?: PlatformOrganization["status"]) => Promise<void> }) {
  const [name, setName] = useState(organization.displayName);
  const [status, setStatus] = useState<PlatformOrganization["status"]>("status" in organization ? organization.status : "ACTIVE");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); try { await onSave(organization, name, platform ? status : undefined); } finally { setBusy(false); } }
  return <form className="organization-editor" onSubmit={submit}>
    <div className="organization-editor-identity"><span className="org-monogram platform"><Building2 /></span><span><strong>{organization.displayName}</strong><small>/{organization.slug} · identificador permanente</small></span></div>
    <div className="organization-editor-controls">
      <label><span>Nome exibido</span><input value={name} required maxLength={160} onChange={event => setName(event.target.value)} /></label>
      {platform && <label><span>Situação</span><select value={status} onChange={event => setStatus(event.target.value as PlatformOrganization["status"])}><option value="ACTIVE">Ativa</option><option value="SUSPENDED">Suspensa</option></select></label>}
      <button className="secondary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar alterações"}</button>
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
    catch { setCopyError("Não foi possível copiar automaticamente. Selecione o link e copie manualmente."); }
  }
  return <aside className={`${value.setupUrl ? "secret-once" : "success-message"} access-issued ${value.setupUrl ? "" : "access-issued-simple"}`} aria-label="Resultado da administração de acesso" aria-live="polite"><Check /><div><strong>{value.title}</strong><p>{value.description}</p>{value.setupUrl && <><code>{value.setupUrl}</code><small>Expira em {value.expiresAt ? new Date(value.expiresAt).toLocaleString("pt-BR") : "24 horas"}. O token não será exibido novamente.</small>{copyError && <span className="copy-error">{copyError}</span>}</>}</div><div className="issued-actions">{value.setupUrl && <button className="secondary-button" type="button" onClick={copy}><Copy />{copied ? "Copiado" : "Copiar link"}</button>}<button className="text-action" type="button" onClick={onClose}>Fechar</button></div></aside>;
}

function roleLabel(role: TenantRole) { return { ADMIN: "Administrador", OPERATOR: "Operador", VIEWER: "Visualizador" }[role]; }
function initials(name: string) { return name.split(/\s+/).slice(0, 2).map(value => value[0]).join("").toUpperCase(); }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
