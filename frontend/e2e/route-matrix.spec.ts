import AxeBuilder from "@axe-core/playwright";
import { expect, Page, test } from "@playwright/test";

const organizationBase = { id: "org-1", slug: "demoworks", displayName: "DemoWorks", status: "ACTIVE" };
const environment = { id: "environment-1", systemId: "system-1", name: "Produção", type: "PRODUCTION", enabled: true };
const longRuntime = "Java 21 / Spring Boot 4 / PostgreSQL 16 / Redis 7 / Apache Kafka 4 / OpenTelemetry";
const system = { id: "system-1", name: "Catálogo", slug: "catalog", description: "API principal", criticality: "HIGH", kind: "API", servicePorts: [8080], runtime: longRuntime, tags: ["produção"], status: "ACTIVE", environments: [environment] };
const server = { id: "server-1", name: "Servidor Catálogo", hostname: "srv-catalog", operatingSystem: "Ubuntu", operatingSystemVersion: "24.04", serverType: "VPS", tags: ["produção"], monitoringMethod: "AGENT", agentVersion: "0.2.1", lastSeenAt: "2026-08-26T12:00:00Z", telemetryCollectedAt: "2026-08-26T12:00:00Z", telemetryReceivedAt: "2026-08-26T12:00:01Z", cpuUsagePercent: 12, memoryTotalBytes: 8_000_000_000, memoryAvailableBytes: 5_000_000_000, diskTotalBytes: 100_000_000_000, diskAvailableBytes: 70_000_000_000, uptimeSeconds: 86_400, disks: [{ mountPoint: "/", filesystem: "ext4", totalBytes: 100_000_000_000, availableBytes: 70_000_000_000 }], services: [{ name: "catalog.service", status: "active" }], status: "ACTIVE" };
const pageOf = <T>(content: T[]) => ({ content, totalElements: content.length, totalPages: content.length ? 1 : 0, number: 0 });
const eventPage = { items: [], hasMore: false, from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z" };
const dashboardSummary = { generatedAt: "2026-08-26T12:00:00Z", organizations: [{ ...organizationBase, systems: 1, servers: 1, openIssues: 0, openIncidents: 0, retainedOccurrences: 0, monitorsTotal: 0, monitorsDown: 0, monitorsDegraded: 0, signalCoverage: { total: 2, fresh: 2, stale: 0, missing: 0, latestSignalAt: "2026-08-26T12:00:00Z", state: "CURRENT" } }], topIssues: [], topMonitors: [], topIncidents: [] };
const operationalSummary = { period: "24h", from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z", state: "HEALTHY", availabilityPercent: 100, errorEventRatePercent: 0, totalEvents: 2, errorEvents: 0, activeIncidents: 0, monitors: { total: 1, up: 1, degraded: 0, down: 0, noData: 0 }, historyState: "AVAILABLE", points: [{ timestamp: "2026-08-26T11:00:00Z", monitorChecks: 3, availabilityPercent: 100, eventCount: 2, errorCount: 0, latencyMs: 42 }], recentErrors: [] };
const metricHistory = { period: "24h", from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z", state: "AVAILABLE", points: [] };

type RoleProfile = { platformAdmin: boolean; tenantRole: "ADMIN" | "OPERATOR" | "VIEWER" };

async function mockCompleteApi(page: Page, role: RoleProfile = { platformAdmin: true, tenantRole: "ADMIN" }) {
  const profile = { id: "user-1", name: "Administrador", email: "admin@example.test", platformRole: role.platformAdmin ? "PLATFORM_ADMIN" : undefined, passwordChangeRequired: false };
  const organization = { ...organizationBase, role: role.tenantRole, platformEntry: role.platformAdmin };
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/v1/auth/csrf") return route.fulfill({ json: { token: "e2e-csrf-token" } });
    if (path === "/api/v1/me") return route.fulfill({ json: profile });
    if (path === "/api/v1/me/organizations") return route.fulfill({ json: [organization] });
    if (path === "/api/v1/me/sessions") return route.fulfill({ json: [] });
    if (path === "/api/v1/me/dashboard-summary" || path === "/api/v1/orgs/demoworks/dashboard-summary") return route.fulfill({ json: dashboardSummary });
    if (path === "/api/v1/orgs/demoworks") return route.fulfill({ json: organization });
    if (path === "/api/v1/platform/organizations") return route.fulfill({ json: pageOf([organizationBase]) });
    if (path === "/api/v1/platform/users") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/systems") return route.fulfill({ json: pageOf([system]) });
    if (path === "/api/v1/orgs/demoworks/systems/system-1") return route.fulfill({ json: system });
    if (path === "/api/v1/orgs/demoworks/servers") return route.fulfill({ json: pageOf([server]) });
    if (path === "/api/v1/orgs/demoworks/servers/server-1/active-incidents") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/servers/server-1") return route.fulfill({ json: server });
    if (path === "/api/v1/orgs/demoworks/systems/system-1/operational-summary") return route.fulfill({ json: operationalSummary });
    if (path === "/api/v1/orgs/demoworks/servers/server-1/metrics") return route.fulfill({ json: metricHistory });
    if (path === "/api/v1/orgs/demoworks/environments/environment-1/deployments") return route.fulfill({ json: [] });
    if (path === "/api/v1/orgs/demoworks/environments/environment-1/keys") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/events") return route.fulfill({ json: eventPage });
    if (path === "/api/v1/orgs/demoworks/issues") return route.fulfill({ json: { content: [], page: 0, size: 25, totalPages: 0, totalElements: 0 } });
    if (path === "/api/v1/orgs/demoworks/monitors/http") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/monitors/tcp") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/monitors/heartbeats") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/investigation") return route.fulfill({ json:makeInvestigation() });
    if (path === "/api/v1/orgs/demoworks/incidents") return route.fulfill({ json: pageOf([]) });
    if (path === "/api/v1/orgs/demoworks/alerts/channels" || path === "/api/v1/orgs/demoworks/alerts/rules") return route.fulfill({ json: [] });
    if (path === "/api/v1/orgs/demoworks/alerts/notifications") return route.fulfill({ json: pageOf([]) });
    return route.fulfill({ status: 404, json: { message: `Mock ausente para ${path}` } });
  });
}

const routes = [
  "/", "/login", "/account/setup#recoveryToken=test-token", "/dashboard", "/platform", "/settings",
  "/org/demoworks", "/org/demoworks/investigation", "/org/demoworks/operations", "/org/demoworks/events", "/org/demoworks/errors",
  "/org/demoworks/monitors", "/org/demoworks/agents", "/org/demoworks/systems", "/org/demoworks/systems/new",
  "/org/demoworks/systems/system-1", "/org/demoworks/servers", "/org/demoworks/servers/new", "/org/demoworks/servers/server-1",
];

for (const path of routes) {
  test(`route ${path} remains accessible and contained`, async ({ page }) => {
    await mockCompleteApi(page);
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    if (["/", "/dashboard"].includes(path)) await expect(page).toHaveURL(/\/org\/demoworks$/);
    if (!["/login", "/account/setup#recoveryToken=test-token"].includes(path)) {
      await expect(page.getByLabel("Selecionar organização")).toBeEnabled();
      await expect(page.locator(".loading-state")).toHaveCount(0);
      await expect(page.locator(".form-error")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("event filters reflow inside the tablet landscape workspace", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "tablet-landscape-chromium", "Regressão específica da largura útil com sidebar.");
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/events");

  const form = page.locator(".event-filters");
  const advanced = page.getByRole("button", { name: "Filtros avançados" });
  const clear = page.getByRole("button", { name: "Limpar", exact: true });
  await expect(form).toBeVisible();
  await expect(advanced).toBeVisible();
  await expect(clear).toBeVisible();

  const bounds = await page.locator(".event-filters, .event-advanced-toggle, .event-filter-actions").evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right };
    }));
  expect(bounds[1].left).toBeGreaterThanOrEqual(bounds[0].left);
  expect(bounds[2].right).toBeLessThanOrEqual(bounds[0].right + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

for (const access of [
  { name: "platform admin", platformAdmin: true, tenantRole: "ADMIN" as const, canCreate: true, canDelete: true, seesPlatform: true },
  { name: "tenant admin", platformAdmin: false, tenantRole: "ADMIN" as const, canCreate: true, canDelete: true, seesPlatform: false },
  { name: "operator", platformAdmin: false, tenantRole: "OPERATOR" as const, canCreate: true, canDelete: false, seesPlatform: false },
  { name: "viewer", platformAdmin: false, tenantRole: "VIEWER" as const, canCreate: false, canDelete: false, seesPlatform: false },
]) {
  test(`${access.name} sees only authorized inventory actions`, async ({ page }) => {
    await mockCompleteApi(page, access);
    await page.goto("/org/demoworks/systems/system-1");
    await expect(page.getByLabel("Selecionar organização")).toBeEnabled();
    const mobileMore = page.getByRole("button", { name: "Abrir mais destinos" });
    if (await mobileMore.isVisible()) await mobileMore.click();
    await expect(page.getByRole("link", { name: "Plataforma" })).toHaveCount(access.seesPlatform ? 1 : 0);
    await expect(page.getByRole("button", { name: "Editar sistema" })).toHaveCount(access.canCreate ? 1 : 0);
    const destructiveActions = page.locator("summary").filter({ hasText: "Mais ações" });
    await expect(destructiveActions).toHaveCount(access.canDelete ? 1 : 0);
    if (access.canDelete) {
      await destructiveActions.evaluate(summary => {
        (summary.parentElement as HTMLDetailsElement).open = true;
      });
    }
    await expect(page.getByRole("button", { name: "Remover do inventário" })).toHaveCount(access.canDelete ? 1 : 0);
  });
}

test("wide workspaces keep filters aligned and systems in four readable columns", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-wide-chromium", "Validação específica do workspace largo.");
  await mockCompleteApi(page);
  const systems = Array.from({ length: 5 }, (_, index) => ({
    ...system,
    id: `system-${index + 1}`,
    name: `Northwind API Cliente ${index + 1}`,
    slug: `northwind-api-cliente-${index + 1}`,
    servicePorts: [8383 + index],
    httpReading: { count: 1, state: "UP", latencyMs: 123, checkedAt: "2026-12-09T15:00:00Z" },
    environments: [{ ...environment, id: `environment-${index + 1}`, systemId: `system-${index + 1}` }],
  }));
  await page.route("**/api/v1/orgs/demoworks/systems?**", route => route.fulfill({ json: pageOf(systems) }));

  await page.goto("/org/demoworks/systems");
  const cards = page.locator(".system-card-grid > li");
  await expect(cards).toHaveCount(5);
  await expect(cards.first().getByText("Disponível", {exact:true})).toBeVisible();
  await expect(cards.first()).toContainText("123 ms");
  await expect(cards.first()).toContainText("Criticidade alta");
  await expect(cards.first()).not.toContainText(longRuntime);
  const positions = await cards.evaluateAll(items => items.map(item => {
    const box = item.getBoundingClientRect();
    return { x: Math.round(box.x), y: Math.round(box.y) };
  }));
  expect(new Set(positions.slice(0, 4).map(position => position.y)).size).toBe(1);
  expect(positions[4].x).toBe(positions[0].x);
  expect(positions[4].y).toBeGreaterThan(positions[0].y);

  await page.goto("/org/demoworks/monitors");
  const monitorTops = await page.locator(".monitor-filter-bar > .remote-inventory-select, .monitor-filter-bar > label").evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().top)));
  expect(new Set(monitorTops).size).toBe(1);

  await page.goto("/org/demoworks/errors");
  const issueTops = await page.locator(".issue-filters > .event-search-field input, .issue-filters > label select, .issue-filters > .event-filter-actions .primary-button").evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().top)));
  expect(Math.max(...issueTops) - Math.min(...issueTops)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("consolidated dashboard separates collection gaps from registered problems", async ({ page }, testInfo) => {
  await mockCompleteApi(page);
  const first = { ...organizationBase, role: "ADMIN" };
  const second = { ...first, id: "org-2", slug: "northwind", displayName: "Northwind" };
  const third = { ...first, id: "org-3", slug: "xyz", displayName: "XYZ" };
  const fourth = { ...first, id: "org-4", slug: "delta", displayName: "Delta" };
  const base = dashboardSummary.organizations[0];
  const current = { ...base.signalCoverage, latestSignalAt: new Date().toISOString() };
  const summary = { ...dashboardSummary, generatedAt: new Date().toISOString(), organizations: [
    { ...base, ...first, signalCoverage: { ...current, total: 8, fresh: 7, stale: 1, state: "PARTIAL" } },
    { ...base, ...second, signalCoverage: { ...current, total: 15, fresh: 15 } },
    { ...base, ...third, signalCoverage: { ...current, total: 10, fresh: 10 } },
    { ...base, ...fourth, signalCoverage: { total: 0, fresh: 0, stale: 0, missing: 0, state: "NO_DATA" } },
  ] };
  await page.route("**/api/v1/me/organizations", route => route.fulfill({ json: [first, second, third, fourth] }));
  await page.route("**/api/v1/me/dashboard-summary", route => route.fulfill({ json: summary }));
  await page.goto("/dashboard");
  const list = page.locator(".directory-list");
  const coverage = page.getByRole("region", { name: "Cobertura da coleta" });
  await expect(coverage).toContainText("de 33 fontes com sinal em dia");
  await expect(coverage).toContainText("1 atrasada");
  await expect(list.getByRole("link")).toHaveCount(4);
  await expect(list.getByRole("link", { name: /DemoWorks/ })).toContainText("Nenhuma pendência");
  await expect(list.getByRole("link", { name: /Delta/ })).toContainText("Sem fontes configuradas");
  await expect(page.getByRole("button", {name:"Com ocorrências 0"})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect((await new AxeBuilder({page}).include(".consolidated-view").analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("consolidada.png"), fullPage:true });
  await page.getByRole("button", {name:"Coleta incompleta 2"}).click();
  await expect(page).toHaveURL(/focus=coverage/);
  await expect(list.getByRole("link")).toHaveCount(2);
  await page.getByRole("button", {name:/Incidentes ativos/}).click();
  await expect(list.getByRole("link")).toHaveCount(0);
  await page.getByRole("button", {name:"Limpar filtro"}).click();
  summary.organizations[2].openIncidents = 1;
  await page.getByRole("button", {name:"Atualizar"}).click();
  await expect(list.getByRole("link").first()).toContainText("XYZ");
  await page.getByRole("button", {name:/Incidentes ativos/}).click();
  await expect(list.getByRole("link")).toHaveCount(1);
  await page.route("**/api/v1/me/dashboard-summary", route => route.fulfill({ status:503, json:{} }));
  await page.getByRole("button", {name:"Atualizar"}).click();
  await expect(list.getByRole("link")).toHaveCount(4);
  await expect(list.getByText("1 incidente ativo")).toHaveCount(0);
});

test("system detail reveals one layer of operational evidence at a time", async ({ page }) => {
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/systems/system-1");

  await expect(page.locator(".system-trend-view")).toHaveCount(1);
  await page.getByRole("button", { name: "Eventos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Eventos e erros" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Ver fontes", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ver fontes", exact: true }).click();
  await expect(page.locator(".system-sources-state")).toContainText("Nenhuma fonte configurada");

  await page.locator(".system-profile-disclosure summary").click();
  await expect(page.getByText("API principal", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("system KPIs keep values and explanations visually separated on mobile", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Regressão específica da composição móvel.");
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/systems/system-1");

  const metric = page.locator(".period-readings dd").first();
  const value = metric.locator(".system-kpi-value");
  const help = metric.locator("small");
  await expect(value).toBeVisible();
  await expect(help).toBeVisible();
  const [valueBox, helpBox] = await Promise.all([value.boundingBox(), help.boundingBox()]);
  expect(valueBox).not.toBeNull();
  expect(helpBox).not.toBeNull();
  expect(helpBox!.y).toBeGreaterThanOrEqual(valueBox!.y + valueBox!.height);
});

test("administrators edit and archive alert channels and rules without exposing secrets", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Fluxo funcional coberto uma vez no desktop.");
  await mockCompleteApi(page);
  let channelExists = true;
  let ruleExists = true;
  let channelUpdate: Record<string, unknown> | null = null;
  let ruleUpdate: Record<string, unknown> | null = null;
  const channel = {
    id: "channel-1", name: "Alertas Monitor", type: "TELEGRAM", destination: "-1000000000000",
    secretConfigured: true, callMeBotEnabled: true, callMeBotConfigured: true,
    callMeBotPhoneHint: "••••6813", enabled: true,
  };
  const rule = {
    id: "rule-1", channelId: channel.id, name: "Indisponibilidade urgente", sourceType: "HTTP_MONITOR",
    minimumOccurrences: 2, cooldownSeconds: 300, notifyRecovery: true, enabled: true,
  };
  await page.route("**/api/v1/orgs/demoworks/alerts/channels**", async route => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method === "GET" && path.endsWith("/channels")) return route.fulfill({ json: channelExists ? [channel] : [] });
    if (method === "PUT") { channelUpdate = route.request().postDataJSON(); return route.fulfill({ json: { ...channel, ...channelUpdate } }); }
    if (method === "DELETE") { channelExists = false; return route.fulfill({ status: 204 }); }
    return route.fallback();
  });
  await page.route("**/api/v1/orgs/demoworks/alerts/rules**", async route => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method === "GET" && path.endsWith("/rules")) return route.fulfill({ json: ruleExists ? [rule] : [] });
    if (method === "PUT") { ruleUpdate = route.request().postDataJSON(); return route.fulfill({ json: { ...rule, ...ruleUpdate } }); }
    if (method === "DELETE") { ruleExists = false; return route.fulfill({ status: 204 }); }
    return route.fallback();
  });

  await page.goto("/org/demoworks/operations?tab=alerts&alert=channels");
  await expect(page.getByText("WhatsApp via CallMeBot")).toBeVisible();
  await page.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByRole("heading", { name: "Editar canal" })).toBeVisible();
  await expect(page.getByLabel("Chave de API")).toHaveValue("");
  await page.getByLabel("Canal ativo").uncheck();
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(() => channelUpdate).not.toBeNull();
  expect(channelUpdate).toMatchObject({ enabled: false, callMeBotEnabled: true, callMeBotApiKey: null });

  await page.getByRole("button", { name: /^Regras/ }).click();
  await expect(page.getByRole("heading", { name: "Condições de disparo" })).toBeVisible();
  const ruleActions = page.getByLabel(`Ações da regra ${rule.name}`);
  await ruleActions.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByRole("heading", { name: "Editar regra" })).toBeVisible();
  await page.getByLabel("Nome da regra").fill("Indisponibilidade crítica");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(() => ruleUpdate).not.toBeNull();
  expect(ruleUpdate).toMatchObject({ name: "Indisponibilidade crítica", notifyRecovery: true });

  page.once("dialog", dialog => dialog.accept());
  await ruleActions.getByRole("button", { name: "Excluir" }).click();
  await expect(page.getByText("Regra excluída; o histórico de entregas foi preservado.")).toBeVisible();
  await page.getByRole("button", { name: /^Canais/ }).click();
  await expect(page.getByRole("heading", { name: "Destinos configurados" })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByLabel(`Ações do canal ${channel.name}`).getByRole("button", { name: "Excluir" }).click();
  await expect(page.getByText("Canal excluído; o histórico de entregas foi preservado.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("organization overview identifies a collection gap and keeps inventory usable on refresh failure", async ({page}, info) => {
  await mockCompleteApi(page);
  const base = dashboardSummary.organizations[0];
  await page.route("**/orgs/demoworks/dashboard-summary", route => route.fulfill({json:{
    ...dashboardSummary, generatedAt:new Date().toISOString(),
    organizations:[{...base, systems:3, servers:2, monitorsTotal:2,
      signalCoverage:{...base.signalCoverage, latestSignalAt:new Date().toISOString(), total:4,fresh:3,stale:1,state:"PARTIAL"}}],
    sourceGroups:[
      {kind:"AGENT",configured:2,gaps:1,down:0,degraded:0,pendingSources:[{id:"server-1",name:"Servidor de aplicação",lastObservedAt:"2026-12-08T18:00:00Z"}]},
      {kind:"HTTP",configured:1,gaps:0,down:0,degraded:0,pendingSources:[]},
      {kind:"TCP",configured:1,gaps:0,down:0,degraded:0,pendingSources:[]},
    ],
  }}));
  await page.goto("/org/demoworks");
  const coverage = page.getByRole("region",{name:"Cobertura da coleta"});
  await expect(coverage).toContainText("de 4 fontes com sinal em dia");
  await expect(coverage).toContainText("1 atrasada");
  await expect(page.getByRole("link",{name:/Servidor de aplicação.*Coleta atrasada/})).toHaveAttribute("href","/org/demoworks/servers/server-1");
  await expect(page.locator(".org-evidence")).toHaveCount(0);
  const inventory = page.getByRole("navigation",{name:"Inventário da organização"});
  await expect(inventory.getByRole("link",{name:/Monitores HTTP/})).toContainText("1");
  await expect(inventory.getByRole("link",{name:/Monitores TCP/})).toHaveAttribute("href","/org/demoworks/operations?tab=tcp");
  if (info.project.name === "mobile-chromium") {
    const bounds = await inventory.getByRole("link",{name:/Monitores HTTP/}).evaluate(link => {
      const label = link.querySelector("span")!.getBoundingClientRect();
      const count = link.querySelector("b")!.getBoundingClientRect();
      return { right:label.right, left:count.left };
    });
    expect(bounds.right).toBeLessThan(bounds.left);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect((await new AxeBuilder({page}).include(".org-overview").analyze()).violations).toEqual([]);
  await page.screenshot({path:info.outputPath("organizacao.png"),fullPage:true});
  await page.route("**/orgs/demoworks/dashboard-summary", route => route.fulfill({status:503,json:{}}));
  await page.getByRole("button",{name:"Atualizar",exact:true}).click();
  await expect(inventory.getByRole("link",{name:"Servidores",exact:true})).toBeVisible();
  await expect(coverage).toHaveCount(0);
  await expect(page.getByText("Servidor de aplicação")).toHaveCount(0);
});

test("an isolated incident appears in the attention list and links to its timeline", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/orgs/demoworks/dashboard-summary", route => route.fulfill({ json: {
    ...dashboardSummary,
    organizations: [{ ...dashboardSummary.organizations[0], openIncidents: 1 }],
    topIncidents: [{ id: "incident-1", title: "webadmin indisponível", severity: "CRITICAL", status: "OPEN", startedAt: "2026-12-09T12:00:00Z" }],
  }}));
  await page.goto("/org/demoworks");
  await expect(page.getByRole("link", { name: /webadmin indisponível/ })).toHaveAttribute("href", "/org/demoworks/operations?tab=incidents&incident=incident-1");
  await expect(page.getByText("Nenhuma falha aberta nos dados disponíveis")).toHaveCount(0);
});

test("both XYZ monitors show their response times in the first mobile viewport", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-chromium");
  await mockCompleteApi(page);
  await page.route("**/monitors/http?**", route => route.fulfill({ json: pageOf(["webadmin","webportal"].map((name, index) => ({
    id: name, name, enabled: true, state: "UP", systemId: system.id, environmentId: environment.id,
    lastCheckedAt: "2026-12-09T12:00:00Z", lastResponseTimeMs: 100 + index,
  }))) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/org/demoworks/monitors");
  for (const latency of ["100 ms", "101 ms"]) await expect(page.getByText(latency, { exact: true })).toBeInViewport({ratio:1});
});

test("system overview separates current signals from historical measurements", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/operational-summary?*", route => {
    const period = new URL(route.request().url()).searchParams.get("period");
    return route.fulfill({ json: { ...operationalSummary, period, availabilityPercent: null, points: [], totalEvents: 0,
      monitors: { total: 4, up: 4, down: 0, degraded: 0, noData: 0 },
      historyState: period === "7d" ? "UNAVAILABLE" : "AVAILABLE" } });
  });
  await page.goto("/org/demoworks/systems/system-1");
  await expect(page.getByRole("heading", { name: "Fontes em operação" })).toBeVisible();
  await expect(page.getByText("Sem medições de disponibilidade", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Eventos", exact: true }).click();
  await expect(page.getByText("Nenhum evento da aplicação neste período")).toBeVisible();
  await page.getByRole("button", { name: "7 dias" }).click();
  await expect(page).toHaveURL(/period=7d/);
  await expect(page.getByText("Histórico indisponível", { exact: true })).toBeVisible();
  await expect(page.getByText("Eventos da aplicação", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Fontes em operação" })).toBeVisible();
});

test("delivery history distinguishes heartbeat recovery from the result of sending", async ({ page }) => {
  await mockCompleteApi(page);
  const delivery = { id: "1", kind: "RECOVERY", title: "Recuperado: Heartbeat ausente: Memória alta — 90% por 5 minutos",
    deliveryProvider: "TELEGRAM", channelName: "Demo Monitor", resourceName: "XYZ Infraestrutura", status: "DELIVERED",
    createdAt: "2026-12-09T22:40:00Z", deliveredAt: "2026-12-09T22:40:02Z", attempts: 1, incidentId: "inc-1" };
  await page.route("**/alerts/notifications?*", route => route.fulfill({ json: pageOf([delivery,
    { ...delivery, id: "2", kind: "TRIGGER", title: "Heartbeat ausente: CPU alta — 90% por 5 minutos", status: "DEAD_LETTER", deliveredAt: "", lastError: "Canal indisponível" }].filter(item => !new URL(route.request().url()).searchParams.has("status") || item.status === new URL(route.request().url()).searchParams.get("status"))) }));
  await page.route("**/monitors/tcp?*", route => route.fulfill({ json: pageOf([{ id: "tcp-1", enabled: true, state: "UP" }]) }));
  await page.goto("/org/demoworks/operations?tab=alerts&alert=deliveries");
  await expect(page.getByLabel("Coleta da organização")).toContainText("2 de 2 fontes");
  const recovery = page.locator(".dispatch-item summary").filter({ hasText: "Recuperação" });
  await expect(recovery).toContainText("Sinal de heartbeat restabelecido");
  await expect(recovery).toContainText("Entregue");
  await expect(recovery).not.toContainText("Heartbeat ausente");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await recovery.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Ver incidente" })).toHaveAttribute("href", /incident=inc-1$/);
  await page.getByLabel("Resultado do envio").selectOption("DEAD_LETTER");
  const failure = page.locator(".dispatch-item summary");
  await expect(failure).toHaveCount(1);
  await failure.click();
  await expect(page.getByText("Canal indisponível", { exact: true })).toBeVisible();
  await page.getByLabel("Resultado do envio").selectOption("PENDING");
  await page.getByRole("button", { name: "Ver todos os resultados" }).click();
  await expect(page.locator(".dispatch-item")).toHaveCount(2);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("server inventory reports search totals and distinguishes missing readings from zero", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ json: {
    ...pageOf([{ ...server, cpuUsagePercent: null, memoryAvailableBytes: null }]), totalElements: 35, totalPages: 2,
  } }));
  await page.goto("/org/demoworks/servers");
  await expect(page.getByText("35 servidores no inventário")).toBeVisible();
  await expect(page.locator(".server-card-metrics").getByText("Sem leitura", { exact: true })).toHaveCount(2);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ status: 503, json: { detail: "Inventário indisponível" } }));
  await page.getByRole("search", { name: "Buscar servidores" }).getByRole("textbox").fill("srv-01");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Inventário indisponível");
  await expect(page.locator(".inventory-context, .server-card-metrics, .empty-state-bordered")).toHaveCount(0);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ json: pageOf([{ ...server, cpuUsagePercent: 0 }]) }));
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("1 servidor na busca")).toBeVisible();
  await expect(page.locator(".server-card-metrics")).toContainText("0%");
});

test("critical triage survives a failed delivery ledger and restores keyboard focus", async ({ page }) => {
  await mockCompleteApi(page);
  const other = { ...organizationBase, id: "org-2", slug: "other", displayName: "Outras operações", role: "VIEWER" };
  const main = { ...organizationBase, role: "OPERATOR" };
  const incident = { id: "inc-critical", severity: "CRITICAL", status: "OPEN", title: "webadmin indisponível", startedAt: "2026-12-10T11:03:00Z", sourceType: "HTTP_MONITOR" };
  const summary = { ...dashboardSummary, organizations: [{ ...dashboardSummary.organizations[0], openIncidents: 1, signalCoverage: { ...dashboardSummary.organizations[0].signalCoverage, fresh: 1, stale: 1, state: "PARTIAL" } }],
    topIncidents: [{ ...incident, organizationId: main.id, organizationName: main.displayName }] };
  await page.route("**/api/v1/me/organizations", route => route.fulfill({ json: [main, other] }));
  await page.route("**/dashboard-summary", route => route.fulfill({ json: summary }));
  await page.route("**/incidents?*", route => route.fulfill({ json: pageOf(incident.status === "RESOLVED" ? [] : [incident]) }));
  const timeline: { id: string; type: string; message: string; occurredAt: string }[] = [];
  const changes: {status: string; cause: string | null}[] = [];
  let healthy = false;
  await page.route("**/alerts/notifications?*", route => route.fulfill(healthy ? { json: pageOf([]) } : { status: 503, json: {detail: "Falha de consulta de entregas"} }));
  await page.route("**/incidents/inc-critical", route => route.fulfill({ json: { incident, timeline } }));
  await page.route("**/incidents/inc-critical/status", route => {
    const change = route.request().postDataJSON();
    changes.push(change); incident.status = change.status;
    timeline.push({ id: String(changes.length), type: change.status, message: change.cause ?? "Reconhecido", occurredAt: incident.startedAt });
    return route.fulfill({ json: { incident, timeline } });
  });
  for (const path of ["/dashboard", "/org/demoworks"]) {
    await page.goto(path);
    const highlight = page.getByRole("link", { name: /Incidente crítico.*webadmin indisponível/ });
    await expect(highlight).toContainText("Abrir incidente");
    const box = await highlight.boundingBox();
    expect(box!.y + box!.height).toBeLessThan(page.viewportSize()!.height);
    await expect(page.getByRole("heading", {name:"Cobertura da coleta"}).locator("..").getByText("1 atrasada", {exact:true})).toBeVisible();
  }
  await page.locator(".critical-incident").focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("heading", { name: incident.title });
  await expect(title).toBeFocused();
  await page.getByRole("button", { name: "Reconhecer" }).click();
  await expect(page.getByText("Incidente reconhecido.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconhecer" })).toHaveCount(0);
  await page.getByRole("button", { name: "Fechar linha do tempo" }).click();
  await expect(page.locator("#incident-row-inc-critical")).toBeFocused();
  await page.keyboard.press("Enter"); await expect(title).toBeFocused();
  await page.getByRole("link", { name: "Alertas", exact: true }).click();
  await page.getByRole("button", { name: /Entregas/ }).click();
  await expect(page.getByText("Histórico de entregas indisponível")).toBeVisible();
  healthy = true;
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("Nenhuma notificação registrada")).toBeVisible();
  await page.goto("/org/demoworks/operations?tab=incidents&incident=inc-critical");
  await expect(title).toBeFocused();
  await page.getByRole("button", { name: "Encerrar manualmente" }).click();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  expect(changes).toHaveLength(1);
  await page.getByRole("button", { name: "Encerrar manualmente" }).click();
  await page.getByLabel("Causa (opcional)").fill("Manutenção concluída");
  await page.getByRole("button", { name: "Confirmar encerramento" }).click();
  await expect(page.getByText("Encerramento manual", { exact: true })).toBeVisible();
  expect(changes).toEqual([{ status:"ACKNOWLEDGED", cause:null }, { status:"RESOLVED", cause:"Manutenção concluída" }]);
});

for (const role of ["VIEWER", "OPERATOR"] as const) for (const count of [1, 2]) {
  test(`personal password change for ${role} with ${count} memberships`, async ({ page }) => {
    await mockCompleteApi(page, { tenantRole: role, platformAdmin: false });
    await page.route("**/api/v1/me", r => r.fulfill({ json: { name: "Plantão", passwordChangeRequired: true } }));
    await page.route("**/api/v1/me/organizations", r => r.fulfill({ json: Array.from({length:count}, (_,i) => ({ ...organizationBase, id: "org-"+i, slug:"org-"+i, role })) }));
    await page.route("**/api/v1/auth/password/change", r => r.fulfill({ status: 204 }));
    await page.goto(count === 2 ? "/dashboard?investigation=%2Forg%2Forg-0%2Finvestigation" : "/dashboard");
    await expect(page.getByRole("heading", {name:"Alterar minha senha"})).toBeVisible();
    await expect(page.getByRole("link", {name:"Plataforma", exact:true})).toHaveCount(0);
    await page.getByLabel("Senha atual", { exact:true }).fill("test-current-password");
    await page.getByLabel("Nova senha", { exact:true }).fill("test-new-password-123!");
    await page.getByRole("button",{name:"Atualizar senha"}).click();
    await expect(page).toHaveURL(/\/login\?password=changed$/);
    await expect(page.getByRole("main").getByRole("status")).toHaveText("Senha alterada. Entre com a nova senha.");
  });
}

test("inventory links restore the applied search, page and view", async ({ page }) => {
  await mockCompleteApi(page);
  for (const [resource, id] of [["systems","system-1"], ["servers","server-1"]]) {
    await page.goto(`/org/demoworks/${resource}?q=xyz&page=1&view=list`);
    await page.locator(`a.inventory-row[href*="/${id}"]`).click();
    await page.locator("a.back-link").click();
    await expect(page.getByRole("search").getByRole("textbox")).toHaveValue("xyz");
    await expect(page.locator(".inventory-list")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("page")).toBe("1");
  }
});

test("server exceptions and inode evidence precede history and chart buckets support the keyboard", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/api/v1/orgs/demoworks/servers/server-1", r => r.fulfill({ json: { ...server, services:[{ name:"webadmin.service", status:"failed" }], disks:[{...server.disks[0], totalInodes:800000, freeInodes:28000}] } }));
  await page.route("**/api/v1/orgs/demoworks/servers/server-1/metrics?*", r => r.fulfill({ json: {period:"7d", from:"2026-12-01T00:00:00Z", to:"2026-12-01T02:00:00Z", bucketSeconds:3600,
    points: [0,2].map(i => ({timestamp:`2026-12-01T0${i}:00:00Z`,cpuUsagePercent:92, memoryUsagePercent:90, sampleCount:4, uptimeSeconds:4000})) } }));
  await page.goto("/org/demoworks/servers/server-1");
  const failure = page.getByRole("link", { name: /webadmin.service.*Falhou/ });
  await expect(failure).toBeVisible();
  expect((await failure.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height);
  await expect(page.locator(".sample-heading")).toContainText("Coleta atrasada");
  await expect(page.locator(".inode-reading")).toContainText("3,5%");
  const cursor = page.getByRole("slider", {name:"Intervalo de 1 h"});
  await cursor.focus(); await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".chart-cursor dd").first()).toHaveText("—");
  await page.getByText("Ver tabela por horário", { exact: true }).click();
  await expect(page.locator(".chart-table tbody tr")).toHaveCount(3);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("region", {name: "Leituras por intervalo de 1 h"})).toBeFocused();
  const chart = page.locator(".metric-history-plot");
  const layout = await chart.evaluate(card => {
    const rect = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
    const bounds = card.getBoundingClientRect();
    const plot = rect("svg"), firstDate = rect(".metric-chart-x span:first-child"), lastDate = rect(".metric-chart-x span:last-child");
    const controls = [".chart-cursor input", ".chart-cursor dl", "summary", ".chart-table"];
    return {
      closestEdge: Math.min(...controls.flatMap(selector => {
        const box = rect(selector);
        return [box.left - bounds.left, bounds.right - box.right];
      })),
      axisGap: firstDate.top - plot.bottom,
      axisOffset: Math.max(Math.abs(firstDate.left - plot.left), Math.abs(lastDate.right - plot.right)),
      spaceBeforeSelection: rect(".chart-cursor label").top - firstDate.bottom,
      sliderHeight: rect(".chart-cursor input").height,
    };
  });
  expect(layout.closestEdge).toBeGreaterThanOrEqual(16);
  expect(layout.axisGap).toBeGreaterThanOrEqual(0);
  expect(layout.axisGap).toBeLessThanOrEqual(8);
  expect(layout.axisOffset).toBeLessThanOrEqual(1);
  expect(layout.spaceBeforeSelection).toBeGreaterThanOrEqual(16);
  expect(layout.sliderHeight).toBeGreaterThanOrEqual(44);
  await failure.click();
  await expect(page).toHaveURL(/#service-webadmin\.service$/);
});

test("delivery search covers older pages and preserves compatible filters across organizations", async ({ page }) => {
  await mockCompleteApi(page);
  const names = ["demoworks", "northwind"];
  await page.route("**/api/v1/me/organizations", route => route.fulfill({ json: names.map(slug => ({...organizationBase, id:slug, displayName:slug, role:"VIEWER", slug})) }));
  const delivery = { id:"old", kind:"RECOVERY", title:"Resolvido: webadmin indisponível", channelName:"Plantão", deliveryProvider:"TELEGRAM", status:"DELIVERED", attempts:1, createdAt:"2026-01-01T02:00:00Z" };
  await page.route("**/api/v1/orgs/*/alerts/notifications?*", route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("status") === "DELIVERED") return route.fulfill({json:pageOf([delivery])});
    const second = q.get("page") === "1";
    return route.fulfill({ json:{ content:[{ ...delivery, id:second?"old":"new", title:second?delivery.title:"Serviço recente" }], totalElements:51, totalPages:2, number:second?1:0 } });
  });
  await page.goto("/org/demoworks/operations?tab=alerts&alert=deliveries");
  await page.getByRole("button", {name:"Próxima"}).click();
  await expect(page.locator(".dispatch-kind")).toHaveText("Encerramento manual");
  await page.getByLabel("Resultado do envio").selectOption("DELIVERED");
  await page.getByText("Destino e período", {exact:true}).click();
  await page.getByLabel("Nome do canal").fill("Plantão");
  await page.getByLabel("De",{exact:true}).fill("2026-01-01");
  await page.getByLabel("Até",{exact:true}).fill("2026-01-31");
  const requested = page.waitForRequest(r => r.url().includes("/alerts/notifications?") && new URL(r.url()).searchParams.get("destination")==="Plantão");
  await page.getByRole("button",{name:"Aplicar filtros"}).click();
  const q = new URL((await requested).url()).searchParams;
  expect(q.get("from")).toMatch(/^2026-01-01T/); expect(q.get("to")).toMatch(/^2026-02-01T/);
  await page.getByLabel("Selecionar organização").selectOption("northwind");
  await expect(page).toHaveURL(/\/org\/northwind\/operations\?/);
  const switched = new URL(page.url()).searchParams;
  expect(switched.get("alert")).toBe("deliveries"); expect(switched.get("result")).toBe("DELIVERED");
  expect(switched.get("from")).toBe("2026-01-01"); expect(switched.has("destination")).toBe(false);
});

test("automatic refresh ages the snapshot, resumes and supports manual display", async ({page})=>{
  await mockCompleteApi(page);
  await page.clock.install();
  let reads=0;
  await page.route("**/orgs/demoworks/dashboard-summary",route=>{
    reads++;
    return route.fulfill({json:{...dashboardSummary,generatedAt:new Date().toISOString()}});
  });
  await page.goto("/org/demoworks");
  await expect(page.locator(".live-controls time")).toBeVisible();
  const first=reads;
  await page.clock.fastForward(31000);
  await expect.poll(()=>reads).toBeGreaterThan(first);
  await page.getByLabel("Atualização automática").selectOption("0");
  await expect(page.getByRole("button",{name:"Atualizar",exact:true})).toBeEnabled();
  const manual=reads;
  await page.clock.fastForward(900000);
  await expect(page.locator(".live-controls time")).toContainText("Resumo desatualizado");
  expect(reads).toBe(manual);
  await page.getByRole("button",{name:"Tela cheia",exact:true}).click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.getByRole("button",{name:"Sair da tela cheia"}).click();
  await expect(page.locator(".sidebar")).toBeVisible();
});

test("incident 101 is accessible and filters reset the server page",async ({page})=>{
  await mockCompleteApi(page);
  await page.route("**/incidents?*", route=>{
    const params=new URL(route.request().url()).searchParams;
    if (params.get("active")!=="true" || params.get("size")!=="25") return route.fulfill({status:400});
    const n=Number(params.get("page"))*25+1;
    const filtered=params.get("severity")==="CRITICAL" && params.get("q")==="Pagamento" && params.get("order")==="OLDEST";
    return route.fulfill({json:{...pageOf([{id:"inc-"+n,title:filtered ? "Pagamento interrompido" : "Incidente "+n,
      status:"OPEN",severity:"CRITICAL",sourceType:"TCP_MONITOR",startedAt:new Date().toISOString()}]),totalElements:filtered?1:101}});
  });
  await page.goto("/org/demoworks/operations?tab=incidents&page=3");
  await page.getByRole("button",{name:"Próxima"}).click();
  await expect(page.getByText("Incidente 101",{exact:true})).toBeVisible();
  await page.locator(".queue-disclosure summary").click();
  await page.getByLabel("Buscar incidente").fill("Pagamento");
  await page.getByRole("combobox",{name:"Severidade",exact:true}).selectOption("CRITICAL");
  await page.getByLabel("Ordenar por").selectOption("OLDEST");
  await page.getByRole("button",{name:"Filtrar",exact:true}).click();
  await expect(page.getByText("Pagamento interrompido")).toBeVisible();
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
});

test("quick find, recent resources and display preferences stay usable",async ({page})=>{
  await mockCompleteApi(page);
  await page.goto("/org/demoworks");
  await expect(page.getByRole("region", { name:"Cobertura da coleta" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Pesquisar recursos").fill("Catálogo");
  await page.getByRole("link",{name:"Servidor Catálogo Servidor",exact:true}).click();
  await expect(page).toHaveURL(/servers\/server-1$/);
  await page.getByRole("button",{name:"Busca rápida"}).click();
  await expect(page.getByRole("link",{name:"Servidor Catálogo Recente"})).toBeVisible();
  expect((await new AxeBuilder({page}).include(".app-frame").analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByLabel("Abrir menu da conta").click();
  await page.getByRole("button",{name:"Tema escuro"}).click();
  await page.getByRole("button",{name:"Modo compacto"}).click();
  await page.goto("/org/demoworks");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await expect(page.locator("html")).toHaveAttribute("data-density","compact");
  await expect(page.getByRole("region", { name:"Cobertura da coleta" })).toBeVisible();
  expect((await new AxeBuilder({page}).include(".app-frame").analyze()).violations).toEqual([]);
});

test("server collection filter, ordering and stale samples",async ({page})=>{
  await mockCompleteApi(page);
  await page.route("**/api/v1/orgs/demoworks/servers?*",route=>{
    const params=new URL(route.request().url()).searchParams;
    return route.fulfill({json:pageOf(params.get("order")==="DISK" && params.get("collection")==="STALE" ?
      [{...server,telemetryCollectedAt:new Date(Date.now()-13*3600000).toISOString()}]:[])});
  });
  await page.goto("/org/demoworks/servers");
  await page.getByRole("combobox",{name:"Coleta",exact:true}).selectOption("STALE");
  await page.getByLabel("Ordenar por").selectOption("DISK");
  await expect(page.locator(".server-card")).toContainText("Última amostra conhecida");
  await expect(page.locator(".server-card-metrics")).toContainText("Disco");
  await expect(page.locator(".server-card")).toContainText("1 serviço ativo");
});

test("monitors outside the selected page can be opened by ID",async ({page})=>{
  await mockCompleteApi(page);
  await page.route("**/monitors/tcp/remote",route=>route.fulfill({json:{id:"remote",name:"Porta externa",enabled:true,host:"example.org",port:443,state:"DOWN"}}));
  await page.goto("/org/demoworks/operations?tab=tcp&state=DOWN&tcp=remote");
  await expect(page.locator("#tcp-remote")).toBeFocused();
  await expect(page.locator("#tcp-remote")).toContainText("Porta externa");
  await expect(page.getByRole("combobox",{name:"Estado",exact:true})).toHaveValue("DOWN");
});

test("event empty range expands to seven days and filter tags remove the applied constraint",async ({page})=>{
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/events");
  await page.getByRole("button",{name:"Ver últimos 7 dias"}).click();
  await expect(page).toHaveURL(/range=7d/);
  await page.getByRole("button",{name:"Remover filtro 7d"}).click();
  await expect(page.getByRole("button",{name:"Ver últimos 7 dias"})).toBeVisible();
  expect(new URL(page.url()).searchParams.has("range")).toBe(false);
});

test("event inspection keeps seconds, audit details and keyboard return", async ({page})=>{
  await mockCompleteApi(page);
  const row={id:"evt-1",timestamp:"2026-12-09T15:01:37Z",message:"Observação de acessos",level:"WARN",source:"security.login.failures",environment,system};
  await page.route("**/orgs/demoworks/events?*",route=>route.fulfill({json:{...eventPage,items:[row]}}));
  await page.route("**/orgs/demoworks/events/evt-1?*",route=>route.fulfill({json:{
    ...row, receivedAt:row.timestamp, expiresAt:"2027-01-01T00:00:00Z",
    metadata:{failedAttempts:2,audit:{auditedAttempts:2,distinctAccounts:1,distinctIps:1,attemptsWithoutIp:0,distinctPairs:1,
      groups:[{account:"teste",ip:"192.0.2.1",attempts:2}]}}
  }}));
  await page.addInitScript(() => localStorage.setItem("monitor:theme", "dark"));
  await page.goto("/org/demoworks/events");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  const trigger=page.getByRole("button",{name:row.message});
  await expect(page.locator(".event-stream time:visible")).toContainText(":37");
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("192.0.2.1")).toBeVisible();
  await expect(page.locator("#event-detail")).toBeFocused();
  expect((await new AxeBuilder({page}).include("#event-detail").analyze()).violations).toEqual([]);
  await page.getByRole("button",{name:"Fechar detalhes"}).click();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

function makeInvestigation(){
  const start=Date.parse("2026-12-11T15:00:00Z");
  const fields={environment:"Produção",environmentId:"environment-1",system:"Catálogo",systemId:"system-1",enabled:true};
  const sources=[
    {id:"tcp-1",kind:"TCP",name:"Banco de pedidos",...fields},
    {id:"http-1",kind:"HTTP",name:"Portal de pedidos",...fields},
    {id:"environment-1",kind:"EVENT",name:"Produção",...fields},
    {id:"server-1",kind:"SERVER",name:"Servidor principal",enabled:true}
  ];
  return {
    window:{from:new Date(start).toISOString(),to:new Date(start+900000).toISOString(),stepSeconds:60,slots:15},
    sources,page:0,hasNext:false,moreDeployments:false,moreIncidents:false,historyAvailable:true,
    deployments:[{...fields,serverId:"server-1",server:"Servidor principal"}],
    samples:sources.flatMap((s,k)=>Array.from({length:15},(_,slot)=>{
      const bad=k<=1&&slot>=3+2*k&&slot<11;
      return {slot,kind:s.kind,sourceId:s.id,value:bad?315:20,count:1,failures:bad?1:0,
        firstFailureMs:bad?start+slot*60000+1100:null,lastMs:start+slot*60000+1100};
    }).filter(v=>v.slot!==2)),
    incidents:[{id:"incident-1",sourceId:"tcp-1",systemId:"system-1",severity:"CRITICAL",title:"Falha no pedido",startedAt:new Date(start+320000).toISOString()}]
  };
}

test("investigation keeps the clock across duty, impact, evidence and replay",async({page})=>{
  await mockCompleteApi(page);
  const result=makeInvestigation();
  await page.route("**/orgs/demoworks/investigation?*",route=>route.fulfill({json:result}));
  await page.goto("/org/demoworks/investigation?period=15m");
  const board=page.getByRole("region",{name:"Investigação temporal"});
  const range=board.getByRole("slider",{name:"Horário da investigação"});
  await expect(range).toHaveValue("14");
  const times = board.getByRole("button", { name: "Horários" });
  if (await times.isVisible()) await times.click();
  await expect(board.locator(".failure-span")).toContainText("8 de 8 registros com falha");
  await expect(board.locator(".failure-span")).toContainText("8 intervalos de 1 min");
  await expect(board.locator(".failure-span")).toContainText("Sem falha ·");
  await expect(board.locator(".lane-warning")).toHaveCount(2);
  await board.getByRole("button",{name:/Última falha/}).click();
  await expect(range).toHaveValue("3");
  await expect(board.locator(".signal-reading")).toContainText("315 ms");
  await board.getByRole("button",{name:"Primeiro desvio"}).click();
  await expect(range).toHaveValue("3");
  await expect(board.locator(".reading")).toHaveText("315 ms");
  await expect(board.getByRole("link",{name:/Catálogo · Sistema/})).toHaveAttribute("href","/org/demoworks/systems/system-1");
  await board.getByRole("button",{name:/Comparar com/}).click();
  await expect(board.locator(".previous")).toContainText("20 ms");
  await board.getByRole("button",{name:"Plantão"}).click();
  await board.getByRole("slider",{name:/Horário de Banco/}).press("ArrowLeft");
  await expect(range).toHaveValue("2");
  await expect(board.locator(".signal-reading")).toContainText("Sem amostra");
  await expect(board.locator(".facts")).toContainText("Sem amostra");
  await board.getByRole("button",{name:"Sequência"}).click();
  await expect(board.getByRole("link",{name:"Incidente",exact:true})).toHaveAttribute("href",/incident=incident-1/);
  await board.getByRole("button",{name:/Falha no pedido/}).click();
  await expect(range).toHaveValue("5");
  await board.getByRole("button",{name:"Reproduzir período"}).click();
  await expect(range).not.toHaveValue("5");
  await board.getByRole("button",{name:"Pausar reprodução"}).click();
  await expect(board.getByRole("button",{name:"Reproduzir período"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect((await new AxeBuilder({page}).include(".replay").analyze()).violations).toEqual([]);
});

test("investigation distinguishes a gap after failure and navigates between runs", async ({page}) => {
  await mockCompleteApi(page);
  const result = makeInvestigation();
  result.samples = result.samples.filter(s => s.slot !== 6);
  await page.route("**/orgs/demoworks/investigation?*", route => route.fulfill({ json: result }));
  await page.goto("/org/demoworks/investigation?period=15m");
  const board = page.locator(".replay");
  const slider = board.getByRole("slider", {name: "Horário da investigação"});
  await expect(slider).toBeVisible();
  const times = board.getByRole("button", { name: "Horários" });
  if (await times.isVisible()) await times.click();
  await board.getByRole("button", {name: "Voltar à primeira falha"}).click();
  await expect(slider).toHaveValue("3");
  await expect(board.locator(".failure-span")).toContainText("3 de 3 registros");
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await expect(board.locator(".failure-span")).toContainText("Sem amostra ·");
  await board.getByRole("button", {name: "Avançar para outra falha"}).click();
  await expect(slider).toHaveValue("7");
  await expect(board.locator(".failure-span")).toContainText("4 de 4 registros");
  await slider.click({position:{x: 3, y: 15}});
  await expect(slider).toHaveValue("0");
});

test("mobile investigation keeps the expanded graph and first source in view", async ({page}, info) => {
  test.skip(info.project.name !== "mobile-chromium");
  await mockCompleteApi(page);
  const fixture = makeInvestigation();
  fixture.samples = fixture.samples.filter(s => s.slot !== 7);
  const incident = { ...fixture.incidents[0], resolvedAt: new Date(Date.parse(fixture.window.from) + 660000).toISOString() };
  await page.route("**/orgs/demoworks/investigation?*", route =>
    route.fulfill({json:{...fixture, incidents:[incident]}}));
  await page.setViewportSize({width:390, height:844});
  await page.goto("/org/demoworks/investigation?period=15m&slot=6&end=" + encodeURIComponent(fixture.window.to));
  const board = page.locator(".replay");
  const times = board.getByRole("button", {name:"Horários"});
  const slider = board.getByRole("slider", {name:"Horário da investigação"});
  await expect(times).toHaveAttribute("aria-expanded","false");
  await expect(slider).toHaveValue("6");
  await page.evaluate(() => document.fonts.ready);
  await expect(board.locator(".window-summary")).toContainText("7 de 13 verificações");
  await expect(board.locator(".sample-gaps")).toBeVisible();
  await expect(board.locator(".sample-gaps")).toContainText("intervalos sem amostra");
  await expect(board.locator(".ratio-slash")).toHaveText("2/15");
  await expect(board.locator(".ratio-slash")).toBeVisible();
  await expect(board.locator(".status-band")).toBeInViewport();
  await expect(board.locator(".laneName").first()).toBeInViewport({ratio:1});
  await expect(board.locator(".laneInput").first()).toBeInViewport();
  await expect(board.locator(".milestones")).toBeHidden();
  await expect(board.locator(".incident-times")).toBeHidden();
  await expect(board.locator(".failure-span")).toBeHidden();
  await page.screenshot({path:info.outputPath("expanded390.png"), scale:"css"});
  await expect(board.locator(".laneName").nth(1)).toBeInViewport({ratio:1});
  await board.getByRole("button",{name:"Evidência", exact:true}).press("Enter");
  await expect(board.locator(".inspector")).toBeFocused();
  await expect(board.locator(".reading")).toBeInViewport();
  await board.getByRole("button",{name:"Voltar ao gráfico"}).press("Enter");
  await expect(board.locator(".track")).toBeFocused();
  await expect(slider).toBeInViewport();
  await expect(slider).toHaveValue("6");
  await times.press("Enter");
  await expect(board.locator(".failure-span")).toBeVisible();
  await expect(board.getByRole("button",{name:/Encerramento ·/})).toBeVisible();
  await expect(board.getByRole("button",{name:/Pico de/})).toBeVisible();
  await times.click();
  await expect(slider).toHaveValue("6");
  await expect(board.locator(".rail")).toBeVisible();
  await page.setViewportSize({width:320,height:740});
  await page.evaluate(() => window.scrollTo(0,0));
  await expect(times).toBeVisible();
  await expect(board.locator(".status-band")).toBeInViewport();
  await expect(board.getByRole("button",{name:"Recolher gráfico"})).toBeVisible();
  await expect(board.locator(".rail")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({path:info.outputPath("expanded320.png"), scale:"css"});
  await expect(board.locator(".laneName").first()).toBeInViewport({ratio:1});
  // Reserve 10 px for a desktop browser scrollbar in phone emulation.
  await page.setViewportSize({width:310,height:740});
  await expect(board.locator(".laneName").first()).toBeInViewport({ratio:1});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.setViewportSize({width:1366,height:768});
  await expect(board.locator(".sample-gaps")).toHaveText("2 de 15 intervalos sem amostra",{useInnerText:true});
  await expect(times).toBeHidden();
  await expect(board.locator(".failure-span")).toBeVisible();
  await expect(board.locator(".incident-times")).toBeVisible();
});

test("mobile investigation handles long names, missing readings and active filters in dark mode", async ({page}, info) => {
  test.skip(info.project.name !== "mobile-chromium");
  await mockCompleteApi(page);
  await page.addInitScript(() => localStorage.setItem("monitor:theme", "dark"));
  await page.setViewportSize({width:320, height:740});
  const fixture = makeInvestigation();
  const start = Date.parse(fixture.window.from);
  fixture.window = {...fixture.window, to:new Date(start + 7 * 86400000).toISOString(), stepSeconds:7200, slots:84};
  fixture.sources[0].name = "Sincronização de pedidos internacionais e conciliação";
  fixture.samples = fixture.samples.map(s => ({
    ...s, lastMs:start + s.slot * 7200000 + 1100,
    firstFailureMs:s.failures ? start + s.slot * 7200000 + 1100 : null,
  }));
  await page.route("**/orgs/demoworks/investigation?*", route => route.fulfill({json:fixture}));
  await page.goto("/org/demoworks/investigation?period=7d&slot=2");
  const board = page.locator(".replay");
  const button = (name: string | RegExp) => board.getByRole("button", {name});
  const filters = button(/Filtros/);
  await expect(board.locator(".signal-reading")).toContainText("Sem amostra");
  await expect(board.locator(".signal-heading")).toContainText(fixture.sources[0].name);
  await page.evaluate(() => document.fonts.ready);
  const play = await board.locator(".play").boundingBox();
  const steps = await board.locator(".steps").boundingBox();
  expect(Math.abs(play!.y - steps!.y)).toBeLessThan(6);
  await filters.click();
  await button("Só falhas da página").click();
  await board.getByLabel("Agrupar fontes").selectOption("system");
  await filters.click();
  await expect(filters).toHaveAttribute("aria-expanded","false");
  await expect(filters).toContainText("2");
  await expect(board.locator(".lane")).toHaveCount(2);
  await expect(board.locator(".source-tools")).toBeHidden();
  const pickerLabel = board.locator(".source-picker > span");
  await expect(pickerLabel).toHaveText(fixture.sources[0].name);
  await expect(pickerLabel).toBeVisible();
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({path:info.outputPath("expandedDark.png"),scale:"css",fullPage:true});
  const picker = board.getByLabel("Fonte em análise");
  await picker.selectOption(fixture.sources[1].id);
  await expect(pickerLabel).toContainText(fixture.sources[1].name);
  await picker.selectOption(fixture.sources[0].id);
  for (const mode of ["Plantão", "Impacto", "Sequência"]) {
    await button(mode).click();
    await expect(board.getByRole("slider",{name:"Horário da investigação"})).toHaveValue("2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await button("Plantão").click();
  expect((await new AxeBuilder({page}).include(".replay").analyze()).violations).toEqual([]);
});

test("investigation compares pinned sources across pages in a single frozen window", async ({page}) => {
  await mockCompleteApi(page);
  const fixture = makeInvestigation();
  await page.route("**/orgs/demoworks/investigation?*", route => {
    const query = new URL(route.request().url()).searchParams;
    const index = Number(query.get("page"));
    if (index && query.get("end") !== fixture.window.to) return route.abort();
    const sources = fixture.sources.filter((_,i) => i % 2 === index);
    return route.fulfill({json:{...fixture, page:index, hasNext:!index, sources,
      samples:fixture.samples.filter(s => sources.some(source => source.id === s.sourceId))}});
  });
  await page.goto("/org/demoworks/investigation?period=15m");
  const board = page.locator(".replay");
  const button = (name: string | RegExp) => board.getByRole("button", {name});
  await expect(board.locator(".window-summary")).toContainText("8 de 14 verificações");
  await expect(board.locator(".status-band [data-health=fail]")).toHaveCount(8);
  await expect(board.locator(".incident-tick")).toHaveCount(1);
  await button(/Fixar Banco/).click();
  await button("Próximas fontes").click();
  await button(/Fixar Portal/).click();
  const filters = button("Filtros");
  if (await filters.isVisible()) {
    await expect(board.locator(".fixed-count")).toHaveText("2/4 fixadas");
    await expect(board.locator(".fixed-count")).toBeVisible();
    await filters.click();
  }
  await button("Só falhas da página").click();
  await expect(board.locator(".lane")).toHaveCount(2);
  await expect(board.locator(".pin-source[aria-pressed=true]")).toHaveCount(2);
  await button("Recolher gráfico").click();
  await expect(board.locator(".rail")).toBeHidden();
  await expect(board.locator(".window-summary")).toBeVisible();
  await button("Mostrar gráfico").click();
  await button(/Desafixar Portal/).click();
  await board.getByLabel("Agrupar fontes").selectOption("kind");
  await expect(board.locator(".source-group").filter({hasText:"HTTP"})).toBeVisible();
  await button("Fontes anteriores").click();
  await expect(board.locator(".pin-source[aria-pressed=true]")).toHaveCount(1);
  await button("Voltar ao presente").click();
  await expect(button(/Fixar Banco/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("investigation keeps incidents and registered links when samples are unavailable",async({page})=>{
  await mockCompleteApi(page);
  await page.route("**/orgs/demoworks/investigation?*",route=>route.fulfill({json:{
    ...makeInvestigation(),historyAvailable:false,samples:[]
  }}));
  await page.goto("/org/demoworks");
  await expect(page.locator(".replay")).toHaveCount(0);
  await page.getByRole("link",{name:"Plantão",exact:true}).click();
  const board=page.locator(".replay");
  await expect(board.getByRole("status")).toContainText("Histórico indisponível");
  await expect(board.locator(".failure-span")).toHaveCount(0);
  await expect(board.locator(".lane[data-health=ok]")).toHaveCount(0);
  await board.getByRole("button",{name:"Impacto",exact:true}).click();
  await expect(board.getByRole("button",{name:/Servidor principal/})).toBeVisible();
  await expect(board.getByRole("link",{name:/Incidente crítico neste intervalo/})).toHaveAttribute("href",/incident=incident-1/);
  await board.getByRole("button",{name:"Sequência"}).click();
  await expect(board.locator(".stream").getByText("Falha no pedido",{exact:true})).toBeVisible();
});

test("investigation renders an independent server without artificial links", async ({ page }) => {
  await mockCompleteApi(page);
  const data = makeInvestigation();
  await page.route("**/orgs/demoworks/investigation?*", route => route.fulfill({ json: {
    ...data, sources: data.sources.filter(s => s.kind === "SERVER"), deployments: [], incidents: [],
  } }));
  await page.goto("/org/demoworks/investigation?mode=map&serverId=server-1&focus=server-1&slot=3&period=15m");
  const board = page.getByRole("region", { name: "Investigação temporal" });
  await expect(board.getByText(/Sem implantação vinculada/)).toBeVisible();
  await expect(board.locator(".station")).toHaveCount(1);
  await expect(board.locator(".wire")).toHaveCount(0);
  await expect(board.getByRole("link", { name: "Abrir servidor" })).toHaveAttribute("href", "/org/demoworks/servers/server-1");
  await expect(board.getByRole("slider", { name: "Horário da investigação" })).toHaveValue("3");
});

test("investigation resumes at the linked source and time after signing in", async ({ page }) => {
  await mockCompleteApi(page);
  let session = false;
  await page.route("**/api/v1/auth/login", route => {
    session = true;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/orgs/demoworks/investigation?*", route => session
    ? route.fulfill({ json: makeInvestigation() })
    : route.fulfill({ status: 401, json: {} }));
  await page.goto("/org/demoworks/investigation?period=15m&mode=map&focus=tcp-1&slot=3&end=2026-12-11T15%3A15%3A00.000Z");
  await page.getByRole("link", { name: "Entrar e continuar" }).click();
  await page.getByLabel("E-mail").fill("test@example.test");
  await page.getByLabel("Senha", { exact: true }).fill(crypto.randomUUID());
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mapa de impacto" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Horário da investigação" })).toHaveValue("3");
  await expect(page.getByLabel("Fonte em análise")).toHaveValue("tcp-1");
  expect(new URL(page.url()).searchParams.get("end")).toBe("2026-12-11T15:15:00.000Z");
});

test("incident overview separates current state and severity, then opens one selected occurrence", async ({page})=>{
  await mockCompleteApi(page);
  const now=Date.now();
  const at=(ms:number)=>new Date(now-ms).toISOString();
  const latest={id:"latest",title:"Sincronização atrasada",startedAt:at(96000),resolvedAt:at(80000),status:"RESOLVED"};
  const earlier={...latest,id:"earlier",startedAt:at(3660000),resolvedAt:at(3656000)};
  const problem={organizationId:"org-1",systemId:"system-1",systemName:"Pedidos",sourceId:"tcp-1",
    sourceType:"TCP_MONITOR",severity:"CRITICAL",occurrences:2,longestMs:16000,latest};
  let reads=0;
  await page.route("**/orgs/demoworks/dashboard-summary**",route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith("/incidents/latest")){
      reads++;
      return route.fulfill({json:{page:0,hasNext:false,items:[latest,earlier]}});
    }
    const pageNumber=Number(url.searchParams.get("incidentPage"));
    const activeOnly=url.searchParams.get("incidentFilter")==="active";
    const week=url.searchParams.get("period")==="7d";
    return route.fulfill({json:{...dashboardSummary,generatedAt:at(0),
      review:{from:at(week?604800000:86400000),to:at(0),total:week?9:2,active:0,activeCritical:0,critical:2,errors:week?7:0,
        longestCriticalMs:16000,groupCount:activeOnly?0:week?6:1,page:pageNumber,pageSize:5,
        problems:activeOnly?[]:pageNumber?[{...problem,latest:{...latest,id:"extra",title:"Outra origem"}}]:[problem]}}});
  });
  await page.goto("/org/demoworks");
  await expect(page.getByRole("heading",{name:"Nenhum incidente ativo"})).toBeVisible();
  await expect(page.getByText("2 incidentes, todos resolvidos")).toBeVisible();
  await expect(page.locator(".report-synopsis")).toContainText("16 s");
  await expect(page.getByText("2 críticos",{exact:true})).toBeVisible();
  await expect(page.locator(".replay")).toHaveCount(0);
  expect(reads).toBe(0);
  const row=page.getByRole("button",{name:/Sincronização atrasada/});
  await expect(row).toContainText("2 vezes");
  await row.click();
  const detail=page.locator(".problem-history");
  await expect(detail.getByRole("link",{name:"Abrir incidente"})).toHaveAttribute("href",/incident=latest$/);
  await page.getByLabel("Início da ocorrência").selectOption("earlier");
  await expect(detail.getByRole("link",{name:"Abrir incidente"})).toHaveAttribute("href",/incident=earlier$/);
  const link=detail.getByRole("link",{name:"Mapa de impacto"});
  const destination=new URL((await link.getAttribute("href"))!,page.url());
  expect(destination.searchParams.get("focus")).toBe("tcp-1");
  expect(destination.searchParams.get("end")).toBe(at(3660000-480000));
  expect(destination.searchParams.get("mode")).toBe("map");
  expect((await new AxeBuilder({page}).include(".incident-overview").analyze()).violations).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByLabel("Filtrar incidentes").selectOption("active");
  await expect(page.getByText("Nenhum incidente neste filtro.")).toBeVisible();
  await expect(page.getByText("2 incidentes, todos resolvidos")).toBeVisible();
  await page.getByLabel("Período do resumo").selectOption("7d");
  await expect(page.getByText("9 incidentes, todos resolvidos")).toBeVisible();
  await page.getByRole("button",{name:"Problemas seguintes"}).click();
  await expect(page.getByText("Outra origem")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Outra origem")).toBeVisible();
  await expect(page.getByLabel("Período do resumo")).toHaveValue("7d");
});

test("an active critical incident has a direct link in the unified overview",async({page})=>{
  await mockCompleteApi(page);
  const first={...organizationBase,role:"OPERATOR"};
  const second={...first,slug:"other",displayName:"Outras",id:"org-2"};
  const now=new Date().toISOString();
  const latest={id:"severe",title:"Falha na sincronização",severity:"CRITICAL",organizationId:second.id,organizationName:second.displayName,status:"OPEN",startedAt:now};
  await page.route("**/api/v1/me/organizations",route=>route.fulfill({json:[first,second]}));
  await page.route("**/api/v1/me/dashboard-summary",route=>route.fulfill({json:{
    ...dashboardSummary,generatedAt:now,organizations:[dashboardSummary.organizations[0],{...dashboardSummary.organizations[0],...second,openIncidents:1}],
    topIncidents:[latest],review:{from:new Date(Date.now()-86400000).toISOString(),to:now,total:1,active:1,critical:1,activeCritical:1,errors:0,
      longestCriticalMs:60000,groupCount:1,page:0,pageSize:5,problems:[{organizationId:second.id,systemName:"Extratos",
        sourceType:"HEARTBEAT",sourceId:"hb-1",severity:"CRITICAL",latest,occurrences:1,longestMs:60000}]}
  }}));
  await page.goto("/dashboard");
  const summary=page.locator(".report-now");
  await expect(summary.getByRole("heading",{name:"1 incidente crítico ativo"})).toBeVisible();
  const action=summary.getByRole("link",{name:/Outras.*Falha na sincronização/});
  await expect(action).toHaveAttribute("href","/org/other/operations?tab=incidents&incident=severe");
  await expect(action).toBeInViewport();
  await page.getByLabel("Investigar organização").selectOption("other");
  await expect(summary.getByRole("link",{name:"Plantão"})).toHaveAttribute("href","/org/other/investigation?mode=duty");
  await expect(page.locator(".problem-toggle")).toContainText("Ativo");
  expect((await new AxeBuilder({page}).include(".incident-overview").analyze()).violations).toEqual([]);
});
