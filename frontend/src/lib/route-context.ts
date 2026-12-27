export type SettingsView = "account" | "sessions" | "access" | "organizations" | "users";

export type RouteUiContext = {
  helpTitle: string;
  helpText: string;
  helpAction: string;
  helpHref: string;
};

const settingsViews: SettingsView[] = ["account", "sessions", "access", "organizations", "users"];

export function settingsViewFromHash(hash: string): SettingsView | null {
  const value = hash.replace(/^#/, "") as SettingsView;
  return settingsViews.includes(value) ? value : null;
}

export function routeUiContext(pathname: string): RouteUiContext {
  if (pathname === "/login") return context("Entrar", "Acesso ao Monitor", "Use sua identidade global. Após entrar, você verá apenas as organizações às quais está vinculado.", "Voltar ao login", "/login");
  if (pathname === "/account/setup") return context("Configurar acesso", "Ativação segura", "Defina sua senha pelo convite ou link de recuperação. O token é de uso único.", "Abrir configuração", "/account/setup");
  if (pathname === "/dashboard") return context("Visão consolidada", "Visão consolidada", "Use os indicadores para filtrar organizações e entre no tenant para chegar à evidência operacional.", "Revisar conta e acessos", "/settings#access");
  if (pathname === "/platform") return context("Plataforma", "Governança global", "Crie organizações aqui; identidades, vínculos e papéis são mantidos na administração de acessos.", "Gerenciar pessoas e acessos", "/settings#access");
  if (pathname === "/settings") return context("Conta e sessões", "Conta e acessos", "Gerencie senha, sessões e, conforme sua permissão, identidades e organizações.", "Voltar à visão consolidada", "/dashboard");

  const match = pathname.match(/^\/org\/([^/]+)(?:\/(.*))?$/);
  if (!match) return context("Operações", "Ajuda do Monitor", "Selecione uma organização e comece pelo sinal que precisa de atenção.", "Abrir visão consolidada", "/dashboard");

  const slug = match[1];
  const section = match[2] ?? "";
  const base = `/org/${slug}`;
  if (!section) return context("Visão da organização", "Estado da organização", "Confirme a cobertura das fontes antes de interpretar os indicadores e abra a evidência exata a partir da fila de atenção.", "Abrir centro de operações", `${base}/operations`);
  if (section === "investigation") return context("Investigação", "Investigação temporal", "Escolha um instante no Plantão, inspecione vínculos em Impacto e abra os registros na Sequência. A comparação usa o primeiro intervalo do período.", "Voltar à organização", base);
  if (section === "operations") return context("Centro de operações", "Resposta operacional", "Acompanhe incidentes e configure TCP, heartbeats e alertas. Cada aba mantém sua tarefa e estado no endereço.", "Abrir incidentes", `${base}/operations?tab=incidents`);
  if (section === "events") return context("Eventos", "Consulta de eventos", "Aplique busca, período e níveis antes de abrir a evidência. A ausência de eventos não confirma saúde.", "Ver erros agrupados", `${base}/errors`);
  if (section === "errors") return context("Erros agrupados", "Investigação de erros", "Abra um padrão para consultar ocorrências recentes e alterar seu estado somente após revisar a evidência.", "Consultar eventos", `${base}/events`);
  if (section === "monitors") return context("Monitores HTTP", "Disponibilidade externa", "O estado resulta de leituras consecutivas. Abra um monitor para conferir a sequência que confirmou queda ou recuperação.", "Abrir centro de operações", `${base}/operations`);
  if (section === "agents") return context("Agentes", "Coleta de infraestrutura", "Baixe o pacote homologado, gere uma credencial para um servidor e copie a configuração exibida uma única vez.", "Ver servidores", `${base}/servers`);
  if (section === "systems") return context("Sistemas", "Inventário de sistemas", "Compare aplicações e serviços lógicos. Abra um item para revisar ambientes, integrações e situação operacional.", "Cadastrar sistema", `${base}/systems/new`);
  if (section === "systems/new") return context("Novo sistema", "Cadastro de sistema", "Descreva finalidade, responsabilidade e criticidade antes de criar os ambientes e integrações.", "Voltar para sistemas", `${base}/systems`);
  if (section.startsWith("systems/")) return context("Detalhe do sistema", "Sistema selecionado", "Revise ambientes, chaves, implantação e sinais operacionais sem perder o contexto da organização.", "Voltar para sistemas", `${base}/systems`);
  if (section === "servers") return context("Servidores", "Inventário de servidores", "Compare atualidade da coleta, CPU e memória antes de abrir o runbook de um host.", "Instalar ou configurar agente", `${base}/agents`);
  if (section === "servers/new") return context("Novo servidor", "Cadastro de servidor", "Registre a identidade do host e o método de monitoramento. Sistemas e servidores são inventários independentes.", "Voltar para servidores", `${base}/servers`);
  if (section.startsWith("servers/")) return context("Detalhe do servidor", "Servidor selecionado", "Confirme a atualidade do snapshot antes de interpretar recursos, discos e serviços acompanhados.", "Voltar para servidores", `${base}/servers`);
  return context("Operações", "Ajuda da organização", "Use a visão da organização para localizar o sinal mais relevante e seguir até sua evidência.", "Abrir visão da organização", base);
}

function context(_title: string, helpTitle: string, helpText: string, helpAction: string, helpHref: string): RouteUiContext {
  return { helpTitle, helpText, helpAction, helpHref };
}

export function organizationDestination(pathname: string, query: URLSearchParams, slug: string) {
  const section = pathname.match(/^\/org\/[^/]+\/([^/]+)/)?.[1];
  const allowed: Record<string, string[]> = {
    investigation: ["period", "mode"],
    operations: ["tab", "alert", "result", "from", "to", "severity", "status", "state", "order", "q"],
    events: ["q", "range", "level"], errors: ["q", "status"], monitors: ["state"],
    systems: ["q", "view"], servers: ["q", "view", "order", "collection"], agents: [],
  };
  const base = `/org/${encodeURIComponent(slug)}`;
  if (!section || !Object.hasOwn(allowed, section)) return base;
  const next = new URLSearchParams();
  for (const field of allowed[section]) for (const value of query.getAll(field)) next.append(field, value);
  return base + "/" + section + (next.size ? "?" + next : "");
}
