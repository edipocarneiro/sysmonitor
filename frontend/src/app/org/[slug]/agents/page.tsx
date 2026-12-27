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
    title: "Agente Linux · x86_64",
    version: "0.2.3",
    url: "/downloads/agents/monitor-agent-linux-amd64.tar.gz",
    format: "tar.gz",
    privilege: "root apenas na instalação",
    description: "Linux com systemd. CPU média de dois minutos e inodes livres por volume.",
  },
  windows: {
    title: "Agente Windows · x86_64",
    version: "0.2.1",
    url: "/downloads/agents/monitor-agent-windows-amd64.zip",
    format: "zip",
    privilege: "Administrador apenas na instalação",
    description: "Windows 10/11 e Server 2016 ou superior. Serviço executado como LocalService.",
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
      if (active) setError(reason instanceof Error ? reason.message : "Não foi possível carregar a organização.");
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
        if (active) setError(reason instanceof Error ? reason.message : "Não foi possível carregar os servidores.");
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
    if (!selectedServer) { setError("Selecione um servidor ativo."); return; }
    if (platformMismatch) { setError(`O servidor selecionado está cadastrado como ${detectedPlatform === "windows" ? "Windows" : "Linux"}. Selecione o pacote compatível antes de gerar a configuração.`); return; }
    const normalizedServices = normalizeServices(services);
    if (normalizedServices.error) { setError(normalizedServices.error); return; }
    if (selectedServer.agentCredentialPrefix && !await confirmAction({
      title: "Substituir credencial do agente?",
      description: `O servidor ${selectedServer.name} já possui uma credencial. A substituição invalidará imediatamente o agente instalado.`,
      confirmLabel: "Substituir credencial",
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
      setError(reason instanceof Error ? reason.message : "Não foi possível emitir a credencial.");
    } finally {
      setIssuing(false);
    }
  }

  async function copyConfiguration() {
    try {
      await navigator.clipboard.writeText(configuration);
      setCopied(true);
    } catch {
      setError("O navegador não permitiu copiar. Selecione o bloco de configuração manualmente.");
    }
  }

  function clearCredential() {
    setCredential(null);
    setConfiguration("");
    setCopied(false);
  }

  return <AppShell platformAdmin={me?.platformRole === "PLATFORM_ADMIN"} tenantSlug={slug}>
    <header className="page-header agent-page-header"><div><h1>Agentes</h1></div><span className="environment-badge"><RadioTower /> Coleta a cada 6 horas</span></header>
    {error && <p className="form-error" role="alert">{error}</p>}

    <nav className="agent-platform-tabs" aria-label="Sistema operacional do agente">
      <button type="button" aria-pressed={platform === "linux"} onClick={() => { setPlatform("linux"); setServices(""); clearCredential(); }}><Terminal /> Linux</button>
      <button type="button" aria-pressed={platform === "windows"} onClick={() => { setPlatform("windows"); setServices(""); clearCredential(); }}><Laptop /> Windows</button>
    </nav>

    <section className="agent-release" aria-labelledby="agent-package-title">
      <div className="agent-release-main"><span className="agent-release-icon"><PackageCheck /></span><div><span className={`status-label ${platform === "windows" ? "warning" : "active"}`}>{platform === "windows" ? "Distribuição controlada" : "Disponível"}</span><h2 id="agent-package-title">{agentPackage.title}</h2><p>{agentPackage.description}</p></div></div>
      <dl><div><dt>Versão</dt><dd>{agentPackage.version}</dd></div><div><dt>Formato</dt><dd>{agentPackage.format}</dd></div><div><dt>Privilégio</dt><dd>{agentPackage.privilege}</dd></div></dl>
      <div className="agent-release-actions"><a className="primary-button" href={agentPackage.url} download><Download /> Baixar agente</a><a className="secondary-button" href={`${agentPackage.url}.sha256`} download>SHA-256</a></div>
    </section>

    {platform === "windows" && <aside className="agent-signing-warning" aria-label="Limitação de assinatura do agente Windows">
      <AlertTriangle />
      <div><strong>Pacote sem assinatura pública confiável</strong><p>O Windows pode bloquear novas versões do executável. Verifique o SHA-256 e instale apenas em equipamentos cuja política corporativa permita uma regra por hash no WDAC ou AppLocker. Não desative o Smart App Control, o Microsoft Defender nem outras proteções do equipamento.</p></div>
    </aside>}

    <div className="agent-workspace">
      <section className="agent-installation" aria-labelledby="installation-title">
        <div className="section-heading"><div><h2 id="installation-title">Instalar no servidor</h2></div></div>
        {platform === "linux" ? <ol className="agent-steps">
          <li><span>1</span><div><strong>Baixe e extraia o pacote</strong><code>tar -xzf monitor-agent-linux-amd64.tar.gz &amp;&amp; cd monitor-agent-linux-amd64</code></div></li>
          <li><span>2</span><div><strong>Gere a configuração</strong><p><a href={canIssue && servers.length ? "#agent-server" : "#configuration-title"}>Selecionar servidor</a>. Salve o bloco exibido como <code>agent.env</code> nesta pasta.</p></div></li>
          <li><span>3</span><div><strong>Instale o serviço</strong><code>sudo ./install-monitor-agent.sh ./monitor-agent ./agent.env</code></div></li>
          <li><span>4</span><div><strong>Confirme a conexão</strong><code>sudo systemctl status monitor-agent --no-pager</code><p>Logs: <code>sudo journalctl -u monitor-agent -n 50</code></p></div></li>
        </ol> : <ol className="agent-steps">
          <li><span>1</span><div><strong>Baixe e extraia o pacote</strong><code>Expand-Archive .\monitor-agent-windows-amd64.zip; Set-Location .\monitor-agent-windows-amd64</code></div></li>
          <li><span>2</span><div><strong>Gere a configuração</strong><p><a href={canIssue && servers.length ? "#agent-server" : "#configuration-title"}>Selecionar servidor</a>. Salve o bloco exibido como <code>agent.env</code> nesta pasta.</p></div></li>
          <li><span>3</span><div><strong>Instale o serviço como Administrador</strong><code>.\install-monitor-agent-windows.ps1 -BinaryPath .\monitor-agent.exe -ConfigurationPath .\agent.env</code></div></li>
          <li><span>4</span><div><strong>Confirme a conexão</strong><code>Get-Service MonitorAgent</code><p>Logs: <code>{"Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='MonitorAgent'} -MaxEvents 50"}</code></p></div></li>
        </ol>}
        <div className="agent-security-note"><ShieldCheck /><div><strong>Execução isolada</strong><p>{platform === "linux" ? "O serviço usa um usuário próprio e coleta somente métricas do host, discos persistentes e serviços systemd informados." : "O serviço usa a conta LocalService e mantém a credencial protegida por ACL no ProgramData; coleta métricas do host, discos fixos e serviços Windows informados."}</p></div></div>
        <div className="agent-security-note"><RefreshCw /><div><strong>Atualização e remoção previsíveis</strong><p>Execute novamente o instalador para atualizar. Para remover o serviço preservando a configuração, use <code>{platform === "linux" ? "sudo ./uninstall-monitor-agent.sh" : ".\\uninstall-monitor-agent-windows.ps1 -Confirm:$false"}</code>. A opção de purge deve ser usada somente quando a credencial também precisar ser eliminada.</p></div></div>
      </section>

      <section className="agent-configuration" aria-labelledby="configuration-title">
        <div className="form-section-heading"><FileKey2 /><div><h2 id="configuration-title" tabIndex={-1}>Configuração do servidor</h2></div></div>
        {loading ? <div className="loading-state" aria-live="polite"><span /> Carregando servidores…</div> : !canIssue ? <div className="agent-permission"><ShieldCheck /><strong>Emissão restrita</strong><p>Somente administradores da organização podem gerar ou substituir a credencial do agente.</p></div> : !servers.length ? <div className="agent-permission"><Server /><strong>Nenhum servidor ativo nesta página</strong><p>Selecione outra página ou cadastre um servidor.</p><Link className="secondary-button" href={`/org/${slug}/servers/new`}>Cadastrar servidor</Link></div> : <form className="agent-config-form" onSubmit={issueCredential}>
          <label><span>Servidor ativo</span><select id="agent-server" value={selectedServerId} onChange={event => { const server = servers.find(value => value.id === event.target.value); setSelectedServerId(event.target.value); const inferred = inferAgentPlatform(server?.operatingSystem); if (inferred) setPlatform(inferred); setServices(""); clearCredential(); }} required><option value="">Selecione o servidor que receberá o agente</option>{servers.map(server => <option value={server.id} key={server.id}>{server.name}{server.hostname ? ` · ${server.hostname}` : ""}</option>)}</select><small>{!selectedServer ? "A plataforma identificará Windows ou Linux a partir do cadastro do host." : selectedServer.agentCredentialPrefix ? `Credencial atual: ${selectedServer.agentCredentialPrefix}` : detectedPlatform ? `Sistema cadastrado: ${detectedPlatform === "windows" ? "Windows" : "Linux"}.` : "Sistema operacional não identificado; confirme o pacote manualmente."}</small></label>
          {platformMismatch && <p className="agent-rotation-warning" role="alert"><AlertTriangle /> Este pacote não corresponde ao sistema operacional cadastrado no servidor. Selecione {detectedPlatform === "windows" ? "Windows" : "Linux"}.</p>}
          <label><span>Serviços {platform === "linux" ? "systemd" : "Windows"} acompanhados <b>opcional</b></span><textarea rows={3} value={services} onChange={event => setServices(event.target.value)} placeholder={platform === "linux" ? "nginx.service, postgresql.service" : "MSSQLSERVER, Spooler"} maxLength={2048} /><small>Separe por vírgulas. Até 64 nomes; use o nome exato exibido {platform === "linux" ? "pelo systemd" : "na coluna Name do Get-Service"}.</small></label>
          {selectedServer?.agentCredentialPrefix && <p className="agent-rotation-warning"><AlertTriangle /> Gerar novamente invalida imediatamente a credencial instalada neste servidor.</p>}
          <small id="agent-credential-note">Copie a credencial ao gerar a configuração. Ela será exibida uma única vez.</small>
          <button className="primary-button" aria-describedby="agent-credential-note" disabled={issuing || platformMismatch}>{issuing ? "Gerando…" : selectedServer?.agentCredentialPrefix ? "Substituir credencial" : "Gerar configuração"}</button>
        </form>}
        {!loading && canIssue && serverPages > 1 && <div className="agent-server-pagination"><button type="button" disabled={serverPage === 0} onClick={() => { clearCredential(); setLoading(true); setServerPage(value => value - 1); }}>← Anterior</button><span>Servidores · página {serverPage + 1} de {serverPages}</span><button type="button" disabled={serverPage + 1 >= serverPages} onClick={() => { clearCredential(); setLoading(true); setServerPage(value => value + 1); }}>Próxima →</button></div>}

        {credential && <div className="agent-one-time-secret" role="status">
          <header><div><CheckCircle2 /><span><strong>Configuração pronta</strong><small>Copie antes de fechar. O segredo não será exibido novamente.</small></span></div><button type="button" className="icon-button" aria-label="Fechar configuração" onClick={clearCredential}><X /></button></header>
          <pre><code>{configuration}</code></pre>
          <button type="button" className="secondary-button" onClick={copyConfiguration}><Clipboard /> {copied ? "Configuração copiada" : "Copiar configuração"}</button>
          <small>Coleta automática: a cada {Math.round(credential.collectionIntervalSeconds / 3600)} horas. O agente consulta pedidos de atualização a cada minuto.</small>
        </div>}
      </section>
    </div>

    <section className="agent-support" aria-label="Compatibilidade e diagnóstico"><Terminal /><div><strong>Compatibilidade atual</strong><p>Pacotes x86_64 para Linux com systemd e Windows 10/11 ou Server 2016+. ARM64 ainda não possui pacote homologado.</p></div><Link href={`/org/${slug}/servers`}>Ver servidores</Link></section>
  </AppShell>;
}

function normalizeServices(raw: string): { value: string[]; error?: string } {
  const value = [...new Set(raw.split(",").map(item => item.trim()).filter(Boolean))];
  if (value.length > 64) return { value: [], error: "Informe no máximo 64 serviços." };
  const invalid = value.find(item => item.length > 160 || !SERVICE_NAME.test(item));
  if (invalid) return { value: [], error: `O nome de serviço “${invalid}” é inválido. Use letras, números, @, _, ponto, dois-pontos ou hífen.` };
  return { value };
}
