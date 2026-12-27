"use client";

import { Building2, KeyRound, Laptop, Settings, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordChangeForm } from "@/components/password-change-form";
import { AppShell } from "@/components/app-shell";
import { AccessAdministration } from "@/components/access-administration";
import type { AdministrationView } from "@/components/access-administration";
import { apiFetch } from "@/lib/api";
import { TenantRole } from "@/lib/inventory";
import { hasAdministrationAccess, preferredHome } from "@/lib/navigation-access";
import { settingsViewFromHash, type SettingsView } from "@/lib/route-context";

type Me = { name: string; email: string; platformRole?: "PLATFORM_ADMIN" };
type Session = { reference: string; createdAt: string; lastAccessedAt: string; current: boolean };
type Organization = { id: string; slug: string; displayName: string; role: TenantRole };
type AdministrationSettingsView = Extract<SettingsView, AdministrationView>;

export default function SettingsPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeView, setActiveView] = useState<SettingsView>("account");
  const [loadError, setLoadError] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [revoking, setRevoking] = useState("");
  const [accessState, setAccessState] = useState<"loading" | "ready" | "redirecting" | "error">("loading");

  useEffect(() => {
    function syncView() {
      const value = settingsViewFromHash(window.location.hash);
      if (value) setActiveView(value);
    }
    syncView();
    window.addEventListener("hashchange", syncView);
    return () => window.removeEventListener("hashchange", syncView);
  }, []);

  useEffect(() => {
    Promise.all([
      apiFetch<Me>("/api/v1/me"),
      apiFetch<Organization[]>("/api/v1/me/organizations"),
    ]).then(async ([profile, linked]) => {
      const isPlatformAdmin = profile.platformRole === "PLATFORM_ADMIN";
      if (!hasAdministrationAccess(isPlatformAdmin, linked)) {
        setAccessState("redirecting");
        router.replace(preferredHome(linked, isPlatformAdmin));
        return;
      }
      const values = await apiFetch<Session[]>("/api/v1/me/sessions");
      setMe(profile);
      setSessions(values);
      setOrganizations(linked);
      if (settingsViewFromHash(window.location.hash) === "users" && !isPlatformAdmin) {
        window.location.hash = "access";
        setActiveView("access");
      }
      setAccessState("ready");
    }).catch(reason => {
      setLoadError(reason instanceof Error ? reason.message : "Unable to load your account.");
      setAccessState("error");
    });
  }, [router]);

  const platformAdmin = me?.platformRole === "PLATFORM_ADMIN";
  const canAdminister = platformAdmin || organizations.some(value => value.role === "ADMIN");
  const navigation = useMemo(() => {
    const items: { id: SettingsView; label: string; description: string; icon: typeof Settings }[] = [
      { id: "account", label: "My account", description: "Identity and password", icon: Settings },
      { id: "sessions", label: "Sessions", description: "Connected devices", icon: Laptop },
    ];
    if (canAdminister) {
      items.push(
        { id: "access", label: "People and access", description: "Invitations and memberships", icon: UserPlus },
        { id: "organizations", label: "Organizations", description: "Names and status", icon: Building2 },
      );
    }
    if (platformAdmin) items.push({ id: "users", label: "Users", description: "Global directory", icon: Users });
    return items;
  }, [canAdminister, platformAdmin]);

  async function revoke(reference: string) {
    setSessionError("");
    setRevoking(reference);
    try {
      await apiFetch<void>(`/api/v1/me/sessions/${reference}`, { method: "DELETE" });
      setSessions(current => current.filter(value => value.reference !== reference));
    } catch (reason) {
      setSessionError(reason instanceof Error ? reason.message : "Could not revoke the session.");
    } finally {
      setRevoking("");
    }
  }

  if (accessState === "loading" || accessState === "redirecting") {
    return <AppShell><div className="loading-state" aria-live="polite"><span />{accessState === "loading" ? "Validating administrative access…" : "Opening your organization…"}</div></AppShell>;
  }

  return <AppShell platformAdmin={platformAdmin}>
    <header className="page-header settings-page-header">
      <div><h1>Account & sessions</h1></div>
    </header>
    <div className="settings-layout">
      <aside className="settings-rail" aria-label="Account sections">
        <div className="account-summary">
          <span className="account-avatar">{initials(me?.name ?? "User")}</span>
          <span><strong>{me?.name ?? "Loading account…"}</strong><small>{me?.email ?? ""}</small></span>
          {platformAdmin && <span className="role-label">Global administrator</span>}
        </div>
        <nav className="settings-navigation" aria-label="Account and administration areas">
          {navigation.map(item => {
            const Icon = item.icon;
            return <button type="button" className={activeView === item.id ? "active" : ""} aria-current={activeView === item.id ? "page" : undefined} onClick={() => { window.location.hash = item.id; setActiveView(item.id); }} key={item.id}>
              <Icon /><span><strong>{item.label}</strong><small>{item.description}</small></span>
            </button>;
          })}
        </nav>
      </aside>

      <section className="settings-workspace" aria-label="Selected Settings">
        {loadError && <p className="form-error" role="alert">{loadError}</p>}
        {activeView === "account" && <section className="settings-workspace-panel" aria-labelledby="account-title">
          <div className="settings-panel-heading"><KeyRound /><div><h2 id="account-title">My account</h2></div></div>
          <dl className="account-facts"><div><dt>Name</dt><dd>{me?.name ?? "—"}</dd></div><div><dt>E-mail</dt><dd>{me?.email ?? "—"}</dd></div></dl>
          <h3>Change password</h3><PasswordChangeForm/>
        </section>}

        {activeView === "sessions" && <section className="settings-workspace-panel" aria-labelledby="sessions-title">
          <div className="settings-panel-heading"><Laptop /><div><h2 id="sessions-title">Active Sessions</h2><p>Up to five sessions per account.</p></div></div>
          {sessionError && <p className="form-error" role="alert">{sessionError}</p>}
          <div className="session-list">{sessions.map(session => <div className="session-row" key={session.reference}>
            <span><strong>{session.current ? "This device" : "Other device"}</strong><small>Last sign-in at {new Date(session.lastAccessedAt).toLocaleString("en-US")}</small></span>
            <span className={session.current ? "status-label active" : "status-label neutral"}>{session.current ? "Current" : "Active"}</span>
            <button type="button" onClick={() => revoke(session.reference)} disabled={revoking === session.reference} aria-label={session.current ? "Sign out on this device" : "Revoke session"}><Trash2 /></button>
          </div>)}{!sessions.length && me && !sessionError && !loadError && <p className="list-placeholder">No active sessions were found.</p>}</div>
        </section>}

        {canAdminister && (activeView === "access" || activeView === "organizations" || activeView === "users") && <AccessAdministration key={activeView} platformAdmin={platformAdmin} organizations={organizations} view={activeView as AdministrationSettingsView} />}
      </section>
    </div>
  </AppShell>;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(value => value[0]).join("").toUpperCase();
}
