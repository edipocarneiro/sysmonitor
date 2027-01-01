"use client";

import { readPreference, savePreference } from "@/lib/display-preferences";

import { QuickFind } from "./quick-find";
import { PanelLeft, Workflow, Bug, Bell, Network, ChevronDown, Moon, Rows3, Activity, Boxes, Building2, CircleHelp, Download, HeartPulse, LayoutDashboard, LogOut, Menu, Server, Settings, ShieldCheck, Siren, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, clearCsrf } from "@/lib/api";
import { hasAdministrationAccess, hasConsolidatedView, preferredHome } from "@/lib/navigation-access";
import { organizationDestination, routeUiContext } from "@/lib/route-context";
import { ShellOrganization, useShellSession } from "@/components/shell-session-provider";

export function AppShell({ children, platformAdmin = false, tenantSlug, counts, operationTab }: { counts?: {openIssues:number; openIncidents:number}; operationTab?:string; children: React.ReactNode; platformAdmin?: boolean; tenantSlug?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const { remember, organizations, profileName, platformAdmin: profilePlatformAdmin, status: sessionStatus, load, reset } = useShellSession();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [rail,setRail] = useState(false);
  const [dark, setDark] = useState(false);
  const [dense, setDense] = useState(false);
  useEffect(() => {
    const savedDark = readPreference("theme")==="dark";
    const savedDense = readPreference("density")==="compact";
    document.documentElement.dataset.theme = savedDark ? "dark" : "light";
    document.documentElement.dataset.density = savedDense ? "compact" : "normal";
    queueMicrotask(()=>{setRail(readPreference("rail")==="on"); setDark(savedDark); setDense(savedDense);});
  }, []);
  function togglePreference(theme:boolean) {
    const pref = theme ? "theme" : "density";
    const value = theme ? dark ? "light" : "dark" : dense ? "normal" : "compact";
    document.documentElement.dataset[pref] = value;
    savePreference(pref,value);
    if (theme) setDark(!dark); else setDense(!dense);
  }
  function group(label:string) {
    return <button type="button" className="nav-section-label" aria-expanded={!collapsed.includes(label)}
      onClick={()=>setCollapsed(prev=>prev.includes(label)?prev.filter(item=>item!==label):[...prev,label])}>{label}<ChevronDown size={14}/></button>;
  }
  const [currentOrganization, setCurrentOrganization] = useState<ShellOrganization | null>(null);
  const [headerPanel, setHeaderPanel] = useState<"help" | "account" | null>(null);
  const headerToolsRef = useRef<HTMLDivElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const helpPanelRef = useRef<HTMLDivElement>(null);
  const accountPanelRef = useRef<HTMLDivElement>(null);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const mobileMoreButtonRef = useRef<HTMLButtonElement>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let active = true;
    if (!tenantSlug) return () => { active = false; };
    apiFetch<ShellOrganization>(`/api/v1/orgs/${tenantSlug}`).then(selected => {
      if (active) setCurrentOrganization(selected);
    }).catch(() => { /* page-level access handling remains authoritative */ });
    return () => { active = false; };
  }, [tenantSlug]);
  useEffect(() => {
    if (!headerPanel) return;
    const panel = headerPanel === "help" ? helpPanelRef.current : accountPanelRef.current;
    requestAnimationFrame(() => panel?.querySelector<HTMLElement>("a,button")?.focus());
    function closePanel(event: KeyboardEvent | PointerEvent) {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof PointerEvent && headerToolsRef.current?.contains(event.target as Node)) return;
      const trigger = headerPanel === "help" ? helpButtonRef.current : accountButtonRef.current;
      if (event instanceof KeyboardEvent) trigger?.focus();
      setHeaderPanel(null);
    }
    document.addEventListener("keydown", closePanel);
    document.addEventListener("pointerdown", closePanel);
    return () => {
      document.removeEventListener("keydown", closePanel);
      document.removeEventListener("pointerdown", closePanel);
    };
  }, [headerPanel]);
  useEffect(() => {
    if (!mobileMoreOpen) return;
    requestAnimationFrame(() => mobileMoreRef.current?.querySelector<HTMLElement>("a")?.focus());
    function closeMobileMore(event: KeyboardEvent | PointerEvent) {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof PointerEvent && mobileMoreRef.current?.contains(event.target as Node)) return;
      if (event instanceof KeyboardEvent) mobileMoreButtonRef.current?.focus();
      setMobileMoreOpen(false);
    }
    document.addEventListener("keydown", closeMobileMore);
    document.addEventListener("pointerdown", closeMobileMore);
    return () => {
      document.removeEventListener("keydown", closeMobileMore);
      document.removeEventListener("pointerdown", closeMobileMore);
    };
  }, [mobileMoreOpen]);
  const organizationOptions = useMemo(() => {
    if (!currentOrganization || organizations.some(org => org.slug === currentOrganization.slug)) return organizations;
    return [...organizations, currentOrganization];
  }, [organizations, currentOrganization]);
  const routeContext = useMemo(() => routeUiContext(pathname), [pathname]);
  const effectivePlatformAdmin = platformAdmin || profilePlatformAdmin;
  const showConsolidated = hasConsolidatedView(organizations);
  const showAdministration = hasAdministrationAccess(effectivePlatformAdmin, organizations);
  const homeHref = organizations.length || effectivePlatformAdmin
    ? preferredHome(organizations, effectivePlatformAdmin)
    : tenantSlug ? `/org/${tenantSlug}` : "/dashboard";
  const organizationValue = tenantSlug ?? (showConsolidated ? "__all" : organizations[0]?.slug ?? "__none");

  function changeOrganization(value: string) {
    if (value === "__all") { router.push("/dashboard"); return; }
    if (value === tenantSlug) return;
    router.push(organizationDestination(pathname, new URLSearchParams(window.location.search), value));
  }
  async function logout() {
    try { await apiFetch<void>("/api/v1/auth/logout", { method: "POST" }); } finally {
      reset(); clearCsrf(); router.replace("/login"); router.refresh();
    }
  }
  return (
    <div className="app-frame" data-rail={rail} onClickCapture={event=>{
      const link=(event.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
      if (!link || !tenantSlug || !link.pathname.startsWith("/org/"+tenantSlug+"/")) return;
      const name=(link.querySelector("strong") ?? link.querySelector("span"))?.textContent?.trim();
      if (name && /^\/org\/[^/]+\/(servers|systems)\/(?!new$)[^/]+$/.test(link.pathname)) remember(name,link.pathname);
    }}>
      <a className="skip-content" href="#main-content">Skip to content</a>
      <aside className="sidebar" aria-label="Main navigation">
        <Link href={homeHref} className="brand" aria-label="Monitor — Home"><span className="brand-mark"><span /></span><span>Monitor</span></Link>
        <nav aria-label="Main navigation">
          {(showConsolidated || tenantSlug) && group("Overview")}
          {showConsolidated && <NavLink href="/dashboard" active={pathname === "/dashboard"} icon={LayoutDashboard} secondary={Boolean(tenantSlug)}>Fleet overview</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}`} active={pathname === `/org/${tenantSlug}`} icon={Building2}>Overview</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/investigation`} active={pathname.endsWith("/investigation")} icon={Workflow} secondary>Investigation</NavLink>}
          {tenantSlug && group("Investigate")}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/operations`} active={pathname.endsWith("/operations") && (!operationTab || operationTab==="incidents")} icon={Siren} count={counts?.openIncidents}>Incidents</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/events`} active={pathname.endsWith("/events")} icon={Activity}>Events</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/errors`} active={pathname.endsWith("/errors")} icon={Bug} count={counts?.openIssues} secondary>Issues</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/security`} active={pathname.endsWith("/security")} icon={ShieldCheck} secondary>Security</NavLink>}
          {tenantSlug && group("Monitoring")}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/monitors`} active={pathname.endsWith("/monitors")} icon={HeartPulse} secondary>HTTP monitors</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/operations?tab=tcp`} active={operationTab==="tcp"} icon={Network} secondary>TCP monitors</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/operations?tab=heartbeats`} active={operationTab==="heartbeats"} icon={Activity} secondary>Heartbeats</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/operations?tab=alerts`} active={operationTab==="alerts"} icon={Bell} secondary>Alerts</NavLink>}
          {tenantSlug && group("Inventory")}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/systems`} active={pathname.includes("/systems")} icon={Boxes} secondary>Systems</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/servers`} active={pathname.includes("/servers")} icon={Server} secondary>Servers</NavLink>}
          {tenantSlug && <NavLink href={`/org/${tenantSlug}/agents`} active={pathname.includes("/agents")} icon={Download} secondary>Agents</NavLink>}
          {(effectivePlatformAdmin || showAdministration) && group("Administration")}
          {effectivePlatformAdmin && <NavLink href="/platform" active={pathname === "/platform"} icon={ShieldCheck} secondary>Platform</NavLink>}
          {showAdministration && <NavLink href="/settings" active={pathname === "/settings"} icon={Settings} secondary>Account & sessions</NavLink>}
        </nav>
        {tenantSlug && <div className="mobile-more" ref={mobileMoreRef}>
          <button ref={mobileMoreButtonRef} type="button" aria-label={mobileMoreOpen ? "Close more options" : "Open more options"} aria-expanded={mobileMoreOpen} aria-controls="mobile-more-menu" onClick={() => setMobileMoreOpen(value => !value)}><Menu/><span>More</span></button>
          {mobileMoreOpen && <nav id="mobile-more-menu" aria-label="More options">
            <MobileMoreLink href={`/org/${tenantSlug}/investigation`} icon={Workflow} close={() => setMobileMoreOpen(false)}>Investigation</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/security`} icon={ShieldCheck} close={() => setMobileMoreOpen(false)}>Security</MobileMoreLink>
            {showConsolidated && <MobileMoreLink href="/dashboard" icon={LayoutDashboard} close={() => setMobileMoreOpen(false)}>Fleet overview</MobileMoreLink>}
            <MobileMoreLink href={`/org/${tenantSlug}/systems`} icon={Boxes} close={() => setMobileMoreOpen(false)}>Systems</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/servers`} icon={Server} close={() => setMobileMoreOpen(false)}>Servers</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/errors`} icon={Bug} close={() => setMobileMoreOpen(false)}>Issues</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/monitors`} icon={HeartPulse} close={() => setMobileMoreOpen(false)}>HTTP monitors</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/operations?tab=tcp`} icon={Network} close={() => setMobileMoreOpen(false)}>TCP monitors</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/operations?tab=heartbeats`} icon={Activity} close={() => setMobileMoreOpen(false)}>Heartbeats</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/operations?tab=alerts`} icon={Bell} close={() => setMobileMoreOpen(false)}>Alerts</MobileMoreLink>
            <MobileMoreLink href={`/org/${tenantSlug}/agents`} icon={Download} close={() => setMobileMoreOpen(false)}>Agents</MobileMoreLink>
            {effectivePlatformAdmin && <MobileMoreLink href="/platform" icon={ShieldCheck} close={() => setMobileMoreOpen(false)}>Platform</MobileMoreLink>}
            {showAdministration && <MobileMoreLink href="/settings" icon={Settings} close={() => setMobileMoreOpen(false)}>Account & sessions</MobileMoreLink>}
          </nav>}
        </div>}
        <button className="nav-link logout mobile-secondary" onClick={logout}><LogOut size={18} /> Sign out</button>
      </aside>
      <div className="workspace">
        <header className="workspace-header">
          <button type="button" className="rail-toggle" aria-label={rail?"Expand Navigation":"Collapse Navigation"} aria-pressed={rail} onClick={()=>{setRail(!rail);savePreference("rail",rail?"off":"on")}}><PanelLeft/></button>
          <label className="organization-switcher">
            <span className="visually-hidden">Organization</span>
            <select aria-label="Select organization" value={organizationValue} disabled={sessionStatus === "loading" || organizations.length === 0} onChange={event => changeOrganization(event.target.value)}>
              {showConsolidated && <option value="__all">All organizations</option>}
              {!organizations.length && <option value="__none">{sessionStatus === "loading" ? "Loading organizations…" : sessionStatus === "error" ? "Organizations unavailable" : "No linked organizations"}</option>}
              {tenantSlug && !organizationOptions.some(org => org.slug === tenantSlug) && <option value={tenantSlug}>Loading organization…</option>}
              {organizationOptions.map(org => <option value={org.slug} key={org.id}>{org.displayName}</option>)}
            </select>
          </label>
          <div className="workspace-header-tools" ref={headerToolsRef}>
            <div className="workspace-header-popover">
              <button ref={helpButtonRef} className="workspace-header-icon" type="button" aria-label="Help" aria-haspopup="dialog" aria-controls="header-help" aria-expanded={headerPanel === "help"} onClick={() => setHeaderPanel(current => current === "help" ? null : "help")}><CircleHelp /></button>
              {headerPanel === "help" && <div ref={helpPanelRef} className="workspace-header-menu" id="header-help" role="dialog" aria-label="Help"><strong>{routeContext.helpTitle}</strong><span>{routeContext.helpText}</span><Link href={routeContext.helpHref} onClick={() => setHeaderPanel(null)}>{routeContext.helpAction}</Link></div>}
            </div>
            {tenantSlug&&!pathname.endsWith("/investigation")&&<Link className="replay-shortcut" href={`/org/${tenantSlug}/investigation`}><Workflow/>Investigate</Link>}
            <QuickFind slug={tenantSlug} key={tenantSlug}/>
            <span className="workspace-header-divider" aria-hidden="true" />
            <div className="workspace-header-popover">
              <button ref={accountButtonRef} className="workspace-user" type="button" aria-label="Open account menu" aria-haspopup="dialog" aria-controls="header-account" aria-expanded={headerPanel === "account"} onClick={() => setHeaderPanel(current => current === "account" ? null : "account")}>
                <strong>{profileName || (sessionStatus === "error" ? "Account not available" : "Loading account…")}</strong>
                <span className="workspace-user-avatar" aria-hidden="true"><UserRound /></span>
              </button>
              {headerPanel === "account" && <div ref={accountPanelRef} className="workspace-header-menu account-menu" id="header-account" role="dialog" aria-label="Account"><strong>{profileName || (sessionStatus === "error" ? "Account not available" : "Loading account…")}</strong><span>{showAdministration ? "Preferences, access and current session." : "Current session and sign out."}</span>{tenantSlug && <Link href={`/org/${tenantSlug}/agents`} onClick={() => setHeaderPanel(null)}><Download /> Agents and installation</Link>}{showAdministration && <Link href="/settings" onClick={() => setHeaderPanel(null)}><Settings /> Account & sessions</Link>}{effectivePlatformAdmin && <Link href="/platform" onClick={() => setHeaderPanel(null)}><ShieldCheck /> Platform</Link>}<button type="button" aria-pressed={dark} onClick={()=>togglePreference(true)}><Moon/>Dark theme</button>
              <button type="button" aria-pressed={dense} onClick={()=>togglePreference(false)}><Rows3/>Compact mode</button>
              <Link href="/account/password" onClick={() => setHeaderPanel(null)}>Change my password</Link><button type="button" onClick={logout}><LogOut /> Sign out</button></div>}
            </div>
          </div>
        </header>
        <main className="content" id="main-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}

function NavLink({ href, active, icon: Icon, secondary = false, count, children }: { count?:number; href: string; active: boolean; icon: typeof LayoutDashboard; secondary?: boolean; children: React.ReactNode }) {
  return <Link href={href} aria-label={href.includes("?tab=") ? "Open "+children : String(children)} className={`nav-link ${secondary ? "mobile-secondary " : ""}${active ? "active" : ""}`} aria-current={active ? "page" : undefined} title={String(children)}><Icon size={18} /><span className="nav-label">{children}</span><span className="short-nav-label" aria-hidden="true">{children === "Fleet overview" ? "General" : children === "Overview" ? "Summary" : children}</span>{count !== undefined && count > 0 && <b className="nav-count">{count}</b>}</Link>;
}

function MobileMoreLink({ href, icon: Icon, close, children }: { href: string; icon: typeof LayoutDashboard; close: () => void; children: React.ReactNode }) {
  return <Link href={href} onClick={close}><Icon/><span>{children}</span></Link>;
}
