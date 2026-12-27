"use client";

import { AlertTriangle, CheckCircle2, Clipboard, Download, FileKey2, Laptop, PackageCheck, RadioTower, RefreshCw, Server, ShieldCheck, Terminal, X } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { useConfirmDialog } from "@/components/confirm-dialog-provider";
import { apiFetch } from "@/lib/api";
import { AgentPlatform, inferAgentPlatform } from "@/lib/agents";
import { Page, ServerItem, TenantRole } from "@/lib/inventory";

type Tenant = { displayName: string; role: TenantRole };
type Me = { platformRole?: "PLATFORM_ADMIN" };
type IssuedCredential = { agentId: string; prefix: string; secret: string; collectionIntervalSeconds: number };

const AGENT_PACKAGES = {
  linux: {
    title: "Linux Agent · x86_64",
    version: "0.2.3",
    url: "/downloads/agents/monitor-agent-linux-amd64.tar.gz",
    format: "tar.gz",
    privilege: "Root required for installation only",
    description: "Linux with systemd. CPU average of two minutes and free inodes per volume.",
  },
  windows: {
    title: "Windows agent · x86_64",
    version: "0.2.1",
    url: "/downloads/agents/monitor-agent-windows-amd64.zip",
    format: "zip",
    privilege: "Administrator rights required for installation only",
    description: "Windows 10/11 and Server 2016 or higher. Service run as LocalService.",
  },
} as const;
const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9@_.:-]*$/;

export default function AgentsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [servers, setServers] = useState<ServerItem[]>([]);
  const [serverPage, setServerPage] = useState(0);
  const [serverPages, setServerPages] = useState(0);
  const [selectedServerId, setSelectedServerId] = useState("");
  const [platform, setPlatform] = useState<AgentPlatform>("linux");
  const [services, setServices] = useState("");
  const [credential, setCredential] = useState<IssuedCredential | null>(null);
  const [configuration, setConfiguration] = useState("");
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const confirmAction = useConfirmDialog();

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Tenant>(`/api/v1/orgs/${slug}`),
      apiFetch<Me>("/api/v1/me"),
    ]).then(([organization, profile]) => {
      if (!active) return;
      setTenant(organization);
      setMe(profile);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load the organization.");
    });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    let active = true;
    apiFetch<Page<ServerItem>>(`/api/v1/orgs/${slug}/servers?size=20&page=${serverPage}`)
      .then(result => {
        if (!active) return;
        const activeServers = result.content.filter(server => server.status === "ACTIVE");
        setServers(activeServers);
        setServerPages(result.totalPages);
        setSelectedServerId(current => activeServers.some(server => server.id === current) ? current : "");
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load servers.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, serverPage]);

  const selectedServer = useMemo(() => servers.find(server => server.id === selectedServerId), [servers, selectedServerId]);
  const detectedPlatform = inferAgentPlatform(selectedServer?.operatingSystem);
  const platformMismatch = Boolean(detectedPlatform && detectedPlatform !== platform);
  const canIssue = tenant?.role === "ADMIN";
  const agentPackage = AGENT_PACKAGES[platform];

  async function issueCredential(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setCopied(false);
    if (!selectedServer) { setError("Select an active server."); return; }
    if (platformMismatch) { setError(`The selected server is registered as ${detectedPlatform === "windows" ? "Windows" : "Linux"}. Select the compatible package before generating the configuration.`); return; }
    const normalizedServices = normalizeServices(services);
    if (normalizedServices.error) { setError(normalizedServices.error); return; }
    if (selectedServer.agentCredentialPrefix && !await confirmAction({
      title: "Replace agent credential?",
      description: `The server ${selectedServer.name} The replacement will immediately invalidate the installed agent.`,
      confirmLabel: "Replace credential",
      tone: "warning",
    })) return;
    setIssuing(true);
    try {
      const issued = await apiFetch<IssuedCredential>(`/api/v1/orgs/${slug}/servers/${selectedServer.id}/agent/credential`, { method: "POST" });
      const origin = window.location.origin;
      setCredential(issued);
      setConfiguration([
        `MONITOR_AGENT_URL=${origin}`,
        `MONITOR_AGENT_TOKEN=${issued.secret}`,
        "MONITOR_AGENT_POLL_INTERVAL=1m",
        `MONITOR_AGENT_SERVICES=${normalizedServices.value.join(",")}`,
      ].join("\n"));
      setServers(current => current.map(server => server.id === selectedServer.id ? { ...server, agentId: issued.agentId, agentCredentialPrefix: issued.prefix, monitoringMethod: "AGENT" } : server));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not issue the credential.");
    } finally {
      setIssuing(false);
    }
  }

  async function copyConfiguration() {
    try {
      await navigator.clipboard.writeText(configuration);
      setCopied(true);
    } catch {
      setError("Clipboard access denied. Select the configuration manually.");
    }
  }

  function clearCredential() {
    setCredential(null);
    setConfiguration("");
    setCopied(false);
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header agent-page-header"><div><h1>Agents</h1></div><span className="environment-badge"><RadioTower /> Collect every 6 hours</span></header>
    {error && <p className="form-error" role="alert">{error}</p>}

    <nav className="agent-platform-tabs" aria-label="Agent operating system">
      <button type="button" aria-pressed={platform === "linux"} onClick={() => { setPlatform("linux"); setServices(""); clearCredential(); }}><Terminal /> Linux</button>
      <button type="button" aria-pressed={platform === "windows"} onClick={() => { setPlatform("windows"); setServices(""); clearCredential(); }}><Laptop /> Windows</button>
    </nav>

    <section className="agent-release" aria-labelledby="agent-package-title">
      <div className="agent-release-main"><span className="agent-release-icon"><PackageCheck /></span><div><span className={`status-label ${platform === "windows" ? "warning" : "active"}`}>{platform === "windows" ? "Controlled distribution" : "Available"}</span><h2 id="agent-package-title">{agentPackage.title}</h2><p>{agentPackage.description}</p></div></div>
      <dl><div><dt>Version</dt><dd>{agentPackage.version}</dd></div><div><dt>Format</dt><dd>{agentPackage.format}</dd></div><div><dt>Privilege</dt><dd>{agentPackage.privilege}</dd></div></dl>
      <div className="agent-release-actions"><a className="primary-button" href={agentPackage.url} download><Download /> Download agent</a><a className="secondary-button" href={`${agentPackage.url}.sha256`} download>SHA-256</a></div>
    </section>

    {platform === "windows" && <aside className="agent-signing-warning" aria-label="Windows agent signature limitation">
      <AlertTriangle />
      <div><strong>Package without a trusted public signature</strong><p>Windows may block new versions of the executable. Verify its SHA-256 checksum. Only install on devices where company policy allows a hash rule in WDAC or AppLocker. Keep Smart App Control, Microsoft Defender and other device protections enabled.</p></div>
    </aside>}

    <div className="agent-workspace">
      <section className="agent-installation" aria-labelledby="installation-title">
        <div className="section-heading"><div><h2 id="installation-title">Install on server</h2></div></div>
        {platform === "linux" ? <ol className="agent-steps">
          <li><span>1</span><div><strong>Download and extract the package</strong><code>tar -xzf monitor-agent-linux-amd64.tar.gz &amp;&amp; cd monitor-agent-linux-amd64</code></div></li>
          <li><span>2</span><div><strong>Generate configuration</strong><p><a href={canIssue && servers.length ? "#agent-server" : "#configuration-title"}>Select server</a>. Save the block displayed as <code>agent.env</code> in this folder.</p></div></li>
          <li><span>3</span><div><strong>Install service</strong><code>sudo ./install-monitor-agent.sh ./monitor-agent ./agent.env</code></div></li>
          <li><span>4</span><div><strong>Confirm connection</strong><code>sudo systemctl status monitor-agent --no-pager</code><p>Logs: <code>sudo journalctl -u monitor-agent -n 50</code></p></div></li>
        </ol> : <ol className="agent-steps">
          <li><span>1</span><div><strong>Download and extract the package</strong><code>Expand-Archive .\monitor-agent-windows-amd64.zip; Set-Location .\monitor-agent-windows-amd64</code></div></li>
          <li><span>2</span><div><strong>Generate configuration</strong><p><a href={canIssue && servers.length ? "#agent-server" : "#configuration-title"}>Select server</a>. Save the block displayed as <code>agent.env</code> in this folder.</p></div></li>
          <li><span>3</span><div><strong>Install the service as an administrator</strong><code>.\install-monitor-agent-windows.ps1 -BinaryPath .\monitor-agent.exe -ConfigurationPath .\agent.env</code></div></li>
          <li><span>4</span><div><strong>Confirm connection</strong><code>Get-Service MonitorAgent</code><p>Logs: <code>{"Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='MonitorAgent'} -MaxEvents 50"}</code></p></div></li>
        </ol>}
        <div className="agent-security-note"><ShieldCheck /><div><strong>Isolated execution</strong><p>{platform === "linux" ? "The service uses its own user and collects only host metrics, persistent disks and configured systemd services." : "The service runs as LocalService. File permissions protect the credential in ProgramData. It collects host metrics, fixed disk metrics and the specified Windows services."}</p></div></div>
        <div className="agent-security-note"><RefreshCw /><div><strong>Predictable update and removal</strong><p>Rerun the installer to update. To remove the service by preserving the configuration, use <code>{platform === "linux" ? "sudo ./uninstall-monitor-agent.sh" : ".\\uninstall-monitor-agent-windows.ps1 -Confirm:$false"}</code>. The purge option should be used only when the credentials also need to be deleted.</p></div></div>
      </section>

      <section className="agent-configuration" aria-labelledby="configuration-title">
        <div className="form-section-heading"><FileKey2 /><div><h2 id="configuration-title" tabIndex={-1}>Server configuration</h2></div></div>
        {loading ? <div className="loading-state" aria-live="polite"><span /> Loading servers…</div> : !canIssue ? <div className="agent-permission"><ShieldCheck /><strong>Restricted access</strong><p>Only administrators of the organization can generate or replace the agent’s credentials.</p></div> : !servers.length ? <div className="agent-permission"><Server /><strong>No active server on this page</strong><p>Select another page or register a server.</p><Link className="secondary-button" href={`/org/${slug}/servers/new`}>Register Server</Link></div> : <form className="agent-config-form" onSubmit={issueCredential}>
          <label><span>Active server</span><select id="agent-server" value={selectedServerId} onChange={event => { const server = servers.find(value => value.id === event.target.value); setSelectedServerId(event.target.value); const inferred = inferAgentPlatform(server?.operatingSystem); if (inferred) setPlatform(inferred); setServices(""); clearCredential(); }} required><option value="">Select the server that will receive the agent</option>{servers.map(server => <option value={server.id} key={server.id}>{server.name}{server.hostname ? ` · ${server.hostname}` : ""}</option>)}</select><small>{!selectedServer ? "The platform will identify Windows or Linux from the host registration." : selectedServer.agentCredentialPrefix ? `Current credentials: ${selectedServer.agentCredentialPrefix}` : detectedPlatform ? `Registered system: ${detectedPlatform === "windows" ? "Windows" : "Linux"}.` : "Operating system unknown. Confirm the package manually."}</small></label>
          {platformMismatch && <p className="agent-rotation-warning" role="alert"><AlertTriangle /> This package does not match the operating system registered on the server. {detectedPlatform === "windows" ? "Windows" : "Linux"}.</p>}
          <label><span>Services {platform === "linux" ? "systemd" : "Windows"} monitored <b>optional</b></span><textarea rows={3} value={services} onChange={event => setServices(event.target.value)} placeholder={platform === "linux" ? "nginx.service, postgresql.service" : "MSSQLSERVER, Spooler"} maxLength={2048} /><small>Enter up to 64 comma-separated names. Use the exact name shown {platform === "linux" ? "by systemd" : "in the Name column of Get-Service"}.</small></label>
          {selectedServer?.agentCredentialPrefix && <p className="agent-rotation-warning"><AlertTriangle /> Generating again immediately invalidates the credentials installed on this server.</p>}
          <small id="agent-credential-note">Copy the credential when generating the configuration. It will be displayed only once.</small>
          <button className="primary-button" aria-describedby="agent-credential-note" disabled={issuing || platformMismatch}>{issuing ? "Generating…" : selectedServer?.agentCredentialPrefix ? "Replace credential" : "Generate configuration"}</button>
        </form>}
        {!loading && canIssue && serverPages > 1 && <div className="agent-server-pagination"><button type="button" disabled={serverPage === 0} onClick={() => { clearCredential(); setLoading(true); setServerPage(value => value - 1); }}>← Previous</button><span>Servers · page {serverPage + 1} of {serverPages}</span><button type="button" disabled={serverPage + 1 >= serverPages} onClick={() => { clearCredential(); setLoading(true); setServerPage(value => value + 1); }}>Next →</button></div>}

        {credential && <div className="agent-one-time-secret" role="status">
          <header><div><CheckCircle2 /><span><strong>Configuration ready</strong><small>Copy before closing. The secret will not be displayed again.</small></span></div><button type="button" className="icon-button" aria-label="Close configuration" onClick={clearCredential}><X /></button></header>
          <pre><code>{configuration}</code></pre>
          <button type="button" className="secondary-button" onClick={copyConfiguration}><Clipboard /> {copied ? "Configuration copied" : "Copy configuration"}</button>
          <small>Automatic collection: every {Math.round(credential.collectionIntervalSeconds / 3600)} hours. The agent checks for update requests every minute.</small>
        </div>}
      </section>
    </div>

    <section className="agent-support" aria-label="Compatibility and diagnosis"><Terminal /><div><strong>Current Compatibility</strong><p>X86_64 packages for Linux with systemd and Windows 10/11 or Server 2016+. ARM64 does not yet have approved package.</p></div><Link href={`/org/${slug}/servers`}>View servers</Link></section>
  </AppShell>;
}

function normalizeServices(raw: string): { value: string[]; error?: string } {
  const value = [...new Set(raw.split(",").map(item => item.trim()).filter(Boolean))];
  if (value.length > 64) return { value: [], error: "Enter up to 64 services." };
  const invalid = value.find(item => item.length > 160 || !SERVICE_NAME.test(item));
  if (invalid) return { value: [], error: `The service name “${invalid}“ is invalid. Use letters, numbers, @, _, dot, two-point or hyphen.` };
  return { value };
}
