import AxeBuilder from "@axe-core/playwright";
import { expect, Page, test } from "@playwright/test";

const organizationBase = { id: "org-1", slug: "demoworks", displayName: "DemoWorks", status: "ACTIVE" };
const environment = { id: "environment-1", systemId: "system-1", name: "Production", type: "PRODUCTION", enabled: true };
const longRuntime = "Java 21 / Spring Boot 4 / PostgreSQL 16 / Redis 7 / Apache Kafka 4 / OpenTelemetry";
const system = { id: "system-1", name: "Catalog", slug: "catalog", description: "API principal", criticality: "HIGH", kind: "API", servicePorts: [8080], runtime: longRuntime, tags: ["production"], status: "ACTIVE", environments: [environment] };
const server = { id: "server-1", name: "Catalog server", hostname: "srv-catalog", operatingSystem: "Ubuntu", operatingSystemVersion: "24.04", serverType: "VPS", tags: ["production"], monitoringMethod: "AGENT", agentVersion: "0.2.1", lastSeenAt: "2026-08-26T12:00:00Z", telemetryCollectedAt: "2026-08-26T12:00:00Z", telemetryReceivedAt: "2026-08-26T12:00:01Z", cpuUsagePercent: 12, memoryTotalBytes: 8_000_000_000, memoryAvailableBytes: 5_000_000_000, diskTotalBytes: 100_000_000_000, diskAvailableBytes: 70_000_000_000, uptimeSeconds: 86_400, disks: [{ mountPoint: "/", filesystem: "ext4", totalBytes: 100_000_000_000, availableBytes: 70_000_000_000 }], services: [{ name: "catalog.service", status: "active" }], status: "ACTIVE" };
const pageOf = <T>(content: T[]) => ({ content, totalElements: content.length, totalPages: content.length ? 1 : 0, number: 0 });
const eventPage = { items: [], hasMore: false, from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z" };
const dashboardSummary = { generatedAt: "2026-08-26T12:00:00Z", organizations: [{ ...organizationBase, systems: 1, servers: 1, openIssues: 0, openIncidents: 0, retainedOccurrences: 0, monitorsTotal: 0, monitorsDown: 0, monitorsDegraded: 0, signalCoverage: { total: 2, fresh: 2, stale: 0, missing: 0, latestSignalAt: "2026-08-26T12:00:00Z", state: "CURRENT" } }], topIssues: [], topMonitors: [], topIncidents: [] };
const operationalSummary = { period: "24h", from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z", state: "HEALTHY", availabilityPercent: 100, errorEventRatePercent: 0, totalEvents: 2, errorEvents: 0, activeIncidents: 0, monitors: { total: 1, up: 1, degraded: 0, down: 0, noData: 0 }, historyState: "AVAILABLE", points: [{ timestamp: "2026-08-26T11:00:00Z", monitorChecks: 3, availabilityPercent: 100, eventCount: 2, errorCount: 0, latencyMs: 42 }], recentErrors: [] };
const metricHistory = { period: "24h", from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z", state: "AVAILABLE", points: [] };

type RoleProfile = { platformAdmin: boolean; tenantRole: "ADMIN" | "OPERATOR" | "VIEWER" };

async function mockCompleteApi(page: Page, role: RoleProfile = { platformAdmin: true, tenantRole: "ADMIN" }) {
  const profile = { id: "user-1", name: "Admin", email: "admin@example.test", platformRole: role.platformAdmin ? "PLATFORM_ADMIN" : undefined, passwordChangeRequired: false };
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
    return route.fulfill({ status: 404, json: { message: `Missing mock for ${path}` } });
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
      await expect(page.getByLabel("Select organization")).toBeEnabled();
      await expect(page.locator(".loading-state")).toHaveCount(0);
      await expect(page.locator(".form-error")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("event filters reflow inside the tablet landscape workspace", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "tablet-landscape-chromium", "Specific return of useful width with sidebar.");
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/events");

  const form = page.locator(".event-filters");
  const advanced = page.getByRole("button", { name: "Advanced filters" });
  const clear = page.getByRole("button", { name: "Clear", exact: true });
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
    await expect(page.getByLabel("Select organization")).toBeEnabled();
    const mobileMore = page.getByRole("button", { name: "Open more options" });
    if (await mobileMore.isVisible()) await mobileMore.click();
    await expect(page.getByRole("link", { name: "Platform" })).toHaveCount(access.seesPlatform ? 1 : 0);
    await expect(page.getByRole("button", { name: "Edit System" })).toHaveCount(access.canCreate ? 1 : 0);
    const destructiveActions = page.locator("summary").filter({ hasText: "More actions" });
    await expect(destructiveActions).toHaveCount(access.canDelete ? 1 : 0);
    if (access.canDelete) {
      await destructiveActions.evaluate(summary => {
        (summary.parentElement as HTMLDetailsElement).open = true;
      });
    }
    await expect(page.getByRole("button", { name: "Remove from inventory" })).toHaveCount(access.canDelete ? 1 : 0);
  });
}

test("wide workspaces keep filters aligned and systems in four readable columns", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-wide-chromium", "Wide workspace specific validation.");
  await mockCompleteApi(page);
  const systems = Array.from({ length: 5 }, (_, index) => ({
    ...system,
    id: `system-${index + 1}`,
    name: `Northwind Customer API ${index + 1}`,
    slug: `northwind-api-cliente-${index + 1}`,
    servicePorts: [8383 + index],
    httpReading: { count: 1, state: "UP", latencyMs: 123, checkedAt: "2026-12-09T15:00:00Z" },
    environments: [{ ...environment, id: `environment-${index + 1}`, systemId: `system-${index + 1}` }],
  }));
  await page.route("**/api/v1/orgs/demoworks/systems?**", route => route.fulfill({ json: pageOf(systems) }));

  await page.goto("/org/demoworks/systems");
  const cards = page.locator(".system-card-grid > li");
  await expect(cards).toHaveCount(5);
  await expect(cards.first().getByText("Available", {exact:true})).toBeVisible();
  await expect(cards.first()).toContainText("123 ms");
  await expect(cards.first()).toContainText("High criticality");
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
  const coverage = page.getByRole("region", { name: "Signal coverage" });
  await expect(coverage).toContainText("of 33 sources reporting");
  await expect(coverage).toContainText("1 delayed");
  await expect(list.getByRole("link")).toHaveCount(4);
  await expect(list.getByRole("link", { name: /DemoWorks/ })).toContainText("No open problems");
  await expect(list.getByRole("link", { name: /Delta/ })).toContainText("No sources configured");
  await expect(page.getByRole("button", {name:"Needs attention 0"})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect((await new AxeBuilder({page}).include(".consolidated-view").analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("consolidada.png"), fullPage:true });
  await page.getByRole("button", {name:"Coverage gaps 2"}).click();
  await expect(page).toHaveURL(/focus=coverage/);
  await expect(list.getByRole("link")).toHaveCount(2);
  await page.getByRole("button", {name:/Active incidents/}).click();
  await expect(list.getByRole("link")).toHaveCount(0);
  await page.getByRole("button", {name:"Clear Filter"}).click();
  summary.organizations[2].openIncidents = 1;
  await page.getByRole("button", {name:"Refresh"}).click();
  await expect(list.getByRole("link").first()).toContainText("XYZ");
  await page.getByRole("button", {name:/Active incidents/}).click();
  await expect(list.getByRole("link")).toHaveCount(1);
  await page.route("**/api/v1/me/dashboard-summary", route => route.fulfill({ status:503, json:{} }));
  await page.getByRole("button", {name:"Refresh"}).click();
  await expect(list.getByRole("link")).toHaveCount(4);
  await expect(list.getByText("1 active incident")).toHaveCount(0);
});

test("system detail reveals one layer of operational evidence at a time", async ({ page }) => {
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/systems/system-1");

  await expect(page.locator(".system-trend-view")).toHaveCount(1);
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Events and issues" })).toBeVisible();

  await expect(page.getByRole("button", { name: "View sources", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "View sources", exact: true }).click();
  await expect(page.locator(".system-sources-state")).toContainText("No sources configured");

  await page.locator(".system-profile-disclosure summary").click();
  await expect(page.getByText("API principal", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("system KPIs keep values and explanations visually separated on mobile", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Specific return of mobile composition.");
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
  test.skip(testInfo.project.name !== "desktop-chromium", "Functional flow covered once on the desktop.");
  await mockCompleteApi(page);
  let channelExists = true;
  let ruleExists = true;
  let channelUpdate: Record<string, unknown> | null = null;
  let ruleUpdate: Record<string, unknown> | null = null;
  const channel = {
    id: "channel-1", name: "Monitor Alerts", type: "TELEGRAM", destination: "-1000000000000",
    secretConfigured: true, callMeBotEnabled: true, callMeBotConfigured: true,
    callMeBotPhoneHint: "••••6813", enabled: true,
  };
  const rule = {
    id: "rule-1", channelId: channel.id, name: "Urgent unavailability", sourceType: "HTTP_MONITOR",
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
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit Channel" })).toBeVisible();
  await expect(page.getByLabel("API Key")).toHaveValue("");
  await page.getByLabel("Active channel").uncheck();
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect.poll(() => channelUpdate).not.toBeNull();
  expect(channelUpdate).toMatchObject({ enabled: false, callMeBotEnabled: true, callMeBotApiKey: null });

  await page.getByRole("button", { name: /^Rules/ }).click();
  await expect(page.getByRole("heading", { name: "Trigger conditions" })).toBeVisible();
  const ruleActions = page.getByLabel(`Rule actions ${rule.name}`);
  await ruleActions.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit Rule" })).toBeVisible();
  await page.getByLabel("Rule name").fill("Critical unavailability");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect.poll(() => ruleUpdate).not.toBeNull();
  expect(ruleUpdate).toMatchObject({ name: "Critical unavailability", notifyRecovery: true });

  page.once("dialog", dialog => dialog.accept());
  await ruleActions.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Rule deleted. Delivery history was preserved.")).toBeVisible();
  await page.getByRole("button", { name: /^Channels/ }).click();
  await expect(page.getByRole("heading", { name: "Configured Destinations" })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByLabel(`Channel actions ${channel.name}`).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Channel deleted. Delivery history was preserved.")).toBeVisible();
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
      {kind:"AGENT",configured:2,gaps:1,down:0,degraded:0,pendingSources:[{id:"server-1",name:"Application server",lastObservedAt:"2026-12-08T18:00:00Z"}]},
      {kind:"HTTP",configured:1,gaps:0,down:0,degraded:0,pendingSources:[]},
      {kind:"TCP",configured:1,gaps:0,down:0,degraded:0,pendingSources:[]},
    ],
  }}));
  await page.goto("/org/demoworks");
  const coverage = page.getByRole("region",{name:"Signal coverage"});
  await expect(coverage).toContainText("of 4 sources reporting");
  await expect(coverage).toContainText("1 delayed");
  await expect(page.getByRole("link",{name:/Application server.*Collection delayed/})).toHaveAttribute("href","/org/demoworks/servers/server-1");
  await expect(page.locator(".org-evidence")).toHaveCount(0);
  const inventory = page.getByRole("navigation",{name:"Organization inventory"});
  await expect(inventory.getByRole("link",{name:/HTTP monitors/})).toContainText("1");
  await expect(inventory.getByRole("link",{name:/TCP monitors/})).toHaveAttribute("href","/org/demoworks/operations?tab=tcp");
  if (info.project.name === "mobile-chromium") {
    const bounds = await inventory.getByRole("link",{name:/HTTP monitors/}).evaluate(link => {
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
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  await expect(inventory.getByRole("link",{name:"Servers",exact:true})).toBeVisible();
  await expect(coverage).toHaveCount(0);
  await expect(page.getByText("Application server")).toHaveCount(0);
});

test("an isolated incident appears in the attention list and links to its timeline", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/orgs/demoworks/dashboard-summary", route => route.fulfill({ json: {
    ...dashboardSummary,
    organizations: [{ ...dashboardSummary.organizations[0], openIncidents: 1 }],
    topIncidents: [{ id: "incident-1", title: "webadmin unavailable", severity: "CRITICAL", status: "OPEN", startedAt: "2026-12-09T12:00:00Z" }],
  }}));
  await page.goto("/org/demoworks");
  await expect(page.getByRole("link", { name: /webadmin unavailable/ })).toHaveAttribute("href", "/org/demoworks/operations?tab=incidents&incident=incident-1");
  await expect(page.getByText("No open failures in the available data")).toHaveCount(0);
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
  await expect(page.getByRole("heading", { name: "Active sources" })).toBeVisible();
  await expect(page.getByText("No availability readings", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await expect(page.getByText("No application events in this period")).toBeVisible();
  await page.getByRole("button", { name: "7 days" }).click();
  await expect(page).toHaveURL(/period=7d/);
  await expect(page.getByText("History unavailable", { exact: true })).toBeVisible();
  await expect(page.getByText("Application events", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Active sources" })).toBeVisible();
});

test("delivery history distinguishes heartbeat recovery from the result of sending", async ({ page }) => {
  await mockCompleteApi(page);
  const delivery = { id: "1", kind: "RECOVERY", title: "Recovered: Missing heartbeat: High memory — 90% for 5 minutes",
    deliveryProvider: "TELEGRAM", channelName: "Demo Monitor", resourceName: "XYZ Infraestrutura", status: "DELIVERED",
    createdAt: "2026-12-09T22:40:00Z", deliveredAt: "2026-12-09T22:40:02Z", attempts: 1, incidentId: "inc-1" };
  await page.route("**/alerts/notifications?*", route => route.fulfill({ json: pageOf([delivery,
    { ...delivery, id: "2", kind: "TRIGGER", title: "Missing heartbeat: High CPU — 90% for 5 minutes", status: "DEAD_LETTER", deliveredAt: "", lastError: "Channel unavailable" }].filter(item => !new URL(route.request().url()).searchParams.has("status") || item.status === new URL(route.request().url()).searchParams.get("status"))) }));
  await page.route("**/monitors/tcp?*", route => route.fulfill({ json: pageOf([{ id: "tcp-1", enabled: true, state: "UP" }]) }));
  await page.goto("/org/demoworks/operations?tab=alerts&alert=deliveries");
  await expect(page.getByLabel("Organization Collection")).toContainText("2 of 2 sources");
  const recovery = page.locator(".dispatch-item summary").filter({ hasText: "Recovery" });
  await expect(recovery).toContainText("Heartbeat restored");
  await expect(recovery).toContainText("Delivered");
  await expect(recovery).not.toContainText("Missing heartbeat");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await recovery.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "View incident" })).toHaveAttribute("href", /incident=inc-1$/);
  await page.getByLabel("Delivery result").selectOption("DEAD_LETTER");
  const failure = page.locator(".dispatch-item summary");
  await expect(failure).toHaveCount(1);
  await failure.click();
  await expect(page.getByText("Channel unavailable", { exact: true })).toBeVisible();
  await page.getByLabel("Delivery result").selectOption("PENDING");
  await page.getByRole("button", { name: "See all results" }).click();
  await expect(page.locator(".dispatch-item")).toHaveCount(2);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("server inventory reports search totals and distinguishes missing readings from zero", async ({ page }) => {
  await mockCompleteApi(page);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ json: {
    ...pageOf([{ ...server, cpuUsagePercent: null, memoryAvailableBytes: null }]), totalElements: 35, totalPages: 2,
  } }));
  await page.goto("/org/demoworks/servers");
  await expect(page.getByText("35 servers in inventory")).toBeVisible();
  await expect(page.locator(".server-card-metrics").getByText("No reading", { exact: true })).toHaveCount(2);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ status: 503, json: { detail: "Inventory not available" } }));
  await page.getByRole("search", { name: "Search servers" }).getByRole("textbox").fill("srv-01");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Inventory not available");
  await expect(page.locator(".inventory-context, .server-card-metrics, .empty-state-bordered")).toHaveCount(0);
  await page.route("**/api/v1/orgs/demoworks/servers?*", route => route.fulfill({ json: pageOf([{ ...server, cpuUsagePercent: 0 }]) }));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("1 server in search")).toBeVisible();
  await expect(page.locator(".server-card-metrics")).toContainText("0%");
});

test("critical triage survives a failed delivery ledger and restores keyboard focus", async ({ page }) => {
  await mockCompleteApi(page);
  const other = { ...organizationBase, id: "org-2", slug: "other", displayName: "Other operations", role: "VIEWER" };
  const main = { ...organizationBase, role: "OPERATOR" };
  const incident = { id: "inc-critical", severity: "CRITICAL", status: "OPEN", title: "webadmin unavailable", startedAt: "2026-12-10T11:03:00Z", sourceType: "HTTP_MONITOR" };
  const summary = { ...dashboardSummary, organizations: [{ ...dashboardSummary.organizations[0], openIncidents: 1, signalCoverage: { ...dashboardSummary.organizations[0].signalCoverage, fresh: 1, stale: 1, state: "PARTIAL" } }],
    topIncidents: [{ ...incident, organizationId: main.id, organizationName: main.displayName }] };
  await page.route("**/api/v1/me/organizations", route => route.fulfill({ json: [main, other] }));
  await page.route("**/dashboard-summary", route => route.fulfill({ json: summary }));
  await page.route("**/incidents?*", route => route.fulfill({ json: pageOf(incident.status === "RESOLVED" ? [] : [incident]) }));
  const timeline: { id: string; type: string; message: string; occurredAt: string }[] = [];
  const changes: {status: string; cause: string | null}[] = [];
  let healthy = false;
  await page.route("**/alerts/notifications?*", route => route.fulfill(healthy ? { json: pageOf([]) } : { status: 503, json: {detail: "Delivery query failed"} }));
  await page.route("**/incidents/inc-critical", route => route.fulfill({ json: { incident, timeline } }));
  await page.route("**/incidents/inc-critical/status", route => {
    const change = route.request().postDataJSON();
    changes.push(change); incident.status = change.status;
    timeline.push({ id: String(changes.length), type: change.status, message: change.cause ?? "Acknowledged", occurredAt: incident.startedAt });
    return route.fulfill({ json: { incident, timeline } });
  });
  for (const path of ["/dashboard", "/org/demoworks"]) {
    await page.goto(path);
    const highlight = page.getByRole("link", { name: /Critical incident.*webadmin unavailable/ });
    await expect(highlight).toContainText("Open Incident");
    const box = await highlight.boundingBox();
    expect(box!.y + box!.height).toBeLessThan(page.viewportSize()!.height);
    await expect(page.getByRole("heading", {name:"Signal coverage"}).locator("..").getByText("1 delayed", {exact:true})).toBeVisible();
  }
  await page.locator(".critical-incident").focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("heading", { name: incident.title });
  await expect(title).toBeFocused();
  await page.getByRole("button", { name: "Acknowledge", exact: true }).click();
  await expect(page.getByText("Incident acknowledged.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Acknowledge", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close Timeline" }).click();
  await expect(page.locator("#incident-row-inc-critical")).toBeFocused();
  await page.keyboard.press("Enter"); await expect(title).toBeFocused();
  await page.getByRole("link", { name: "Alerts", exact: true }).click();
  await page.getByRole("button", { name: /Deliveries/ }).click();
  await expect(page.getByText("Unavailable delivery history")).toBeVisible();
  healthy = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No notifications recorded")).toBeVisible();
  await page.goto("/org/demoworks/operations?tab=incidents&incident=inc-critical");
  await expect(title).toBeFocused();
  await page.getByRole("button", { name: "Close manually" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(changes).toHaveLength(1);
  await page.getByRole("button", { name: "Close manually" }).click();
  await page.getByLabel("Cause (optional)").fill("Maintainer completed");
  await page.getByRole("button", { name: "Confirm closing" }).click();
  await expect(page.getByText("Manual closure", { exact: true })).toBeVisible();
  expect(changes).toEqual([{ status:"ACKNOWLEDGED", cause:null }, { status:"RESOLVED", cause:"Maintainer completed" }]);
});

for (const role of ["VIEWER", "OPERATOR"] as const) for (const count of [1, 2]) {
  test(`personal password change for ${role} with ${count} memberships`, async ({ page }) => {
    await mockCompleteApi(page, { tenantRole: role, platformAdmin: false });
    await page.route("**/api/v1/me", r => r.fulfill({ json: { name: "Timeline", passwordChangeRequired: true } }));
    await page.route("**/api/v1/me/organizations", r => r.fulfill({ json: Array.from({length:count}, (_,i) => ({ ...organizationBase, id: "org-"+i, slug:"org-"+i, role })) }));
    await page.route("**/api/v1/auth/password/change", r => r.fulfill({ status: 204 }));
    await page.goto(count === 2 ? "/dashboard?investigation=%2Forg%2Forg-0%2Finvestigation" : "/dashboard");
    await expect(page.getByRole("heading", {name:"Change my password"})).toBeVisible();
    await expect(page.getByRole("link", {name:"Platform", exact:true})).toHaveCount(0);
    await page.getByLabel("Current password", { exact:true }).fill("test-current-password");
    await page.getByLabel("New password", { exact:true }).fill("test-new-password-123!");
    await page.getByRole("button",{name:"Update password"}).click();
    await expect(page).toHaveURL(/\/login\?password=changed$/);
    await expect(page.getByRole("main").getByRole("status")).toHaveText("Password changed. Sign in with your new password.");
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
  const failure = page.getByRole("link", { name: /webadmin.service.*Failed/ });
  await expect(failure).toBeVisible();
  expect((await failure.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height);
  await expect(page.locator(".sample-heading")).toContainText("Collection delayed");
  await expect(page.locator(".inode-reading")).toContainText("3.5%");
  const cursor = page.getByRole("slider", {name:"Interval of 1 h"});
  await cursor.focus(); await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".chart-cursor dd").first()).toHaveText("—");
  await page.getByText("View data table", { exact: true }).click();
  await expect(page.locator(".chart-table tbody tr")).toHaveCount(3);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("region", {name: "Readings by interval of 1 h"})).toBeFocused();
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
  const delivery = { id:"old", kind:"RECOVERY", title:"Resolved: webadmin unavailable", channelName:"Timeline", deliveryProvider:"TELEGRAM", status:"DELIVERED", attempts:1, createdAt:"2026-01-01T02:00:00Z" };
  await page.route("**/api/v1/orgs/*/alerts/notifications?*", route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("status") === "DELIVERED") return route.fulfill({json:pageOf([delivery])});
    const second = q.get("page") === "1";
    return route.fulfill({ json:{ content:[{ ...delivery, id:second?"old":"new", title:second?delivery.title:"Recent service" }], totalElements:51, totalPages:2, number:second?1:0 } });
  });
  await page.goto("/org/demoworks/operations?tab=alerts&alert=deliveries");
  await page.getByRole("button", {name:"Next", exact: true }).click();
  await expect(page.locator(".dispatch-kind")).toHaveText("Manual closure");
  await page.getByLabel("Delivery result").selectOption("DELIVERED");
  await page.getByText("Destination and period", {exact:true}).click();
  await page.getByLabel("Channel Name").fill("Timeline");
  await page.getByLabel("From",{exact:true}).fill("2026-01-01");
  await page.getByLabel("Until",{exact:true}).fill("2026-01-31");
  const requested = page.waitForRequest(r => r.url().includes("/alerts/notifications?") && new URL(r.url()).searchParams.get("destination")==="Timeline");
  await page.getByRole("button",{name:"Apply Filters"}).click();
  const q = new URL((await requested).url()).searchParams;
  expect(q.get("from")).toMatch(/^2026-01-01T/); expect(q.get("to")).toMatch(/^2026-02-01T/);
  await page.getByLabel("Select organization").selectOption("northwind");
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
  await page.getByLabel("Automatic update").selectOption("0");
  await expect(page.getByRole("button",{name:"Refresh",exact:true})).toBeEnabled();
  const manual=reads;
  await page.clock.fastForward(900000);
  await expect(page.locator(".live-controls time")).toContainText("Out-of-date summary");
  expect(reads).toBe(manual);
  await page.getByRole("button",{name:"Full screen",exact:true}).click();
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.getByRole("button",{name:"Quit full screen"}).click();
  await expect(page.locator(".sidebar")).toBeVisible();
});

test("incident 101 is accessible and filters reset the server page",async ({page})=>{
  await mockCompleteApi(page);
  await page.route("**/incidents?*", route=>{
    const params=new URL(route.request().url()).searchParams;
    if (params.get("active")!=="true" || params.get("size")!=="25") return route.fulfill({status:400});
    const n=Number(params.get("page"))*25+1;
    const filtered=params.get("severity")==="CRITICAL" && params.get("q")==="Payment" && params.get("order")==="OLDEST";
    return route.fulfill({json:{...pageOf([{id:"inc-"+n,title:filtered ? "Payment interrupted" : "Incident "+n,
      status:"OPEN",severity:"CRITICAL",sourceType:"TCP_MONITOR",startedAt:new Date().toISOString()}]),totalElements:filtered?1:101}});
  });
  await page.goto("/org/demoworks/operations?tab=incidents&page=3");
  await page.getByRole("button",{name:"Next", exact: true }).click();
  await expect(page.getByText("Incident 101",{exact:true})).toBeVisible();
  await page.locator(".queue-disclosure summary").click();
  await page.getByLabel("Search incident").fill("Payment");
  await page.getByRole("combobox",{name:"Severity",exact:true}).selectOption("CRITICAL");
  await page.getByLabel("Sort By").selectOption("OLDEST");
  await page.getByRole("button",{name:"Filter",exact:true}).click();
  await expect(page.getByText("Payment interrupted")).toBeVisible();
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
});

test("quick find, recent resources and display preferences stay usable",async ({page})=>{
  await mockCompleteApi(page);
  await page.goto("/org/demoworks");
  await expect(page.getByRole("region", { name:"Signal coverage" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search Resources").fill("Catalog");
  await page.getByRole("link",{name:"Catalog server Server",exact:true}).click();
  await expect(page).toHaveURL(/servers\/server-1$/);
  await page.getByRole("button",{name:"Quick search"}).click();
  await expect(page.getByRole("link",{name:"Catalog server Recent"})).toBeVisible();
  expect((await new AxeBuilder({page}).include(".app-frame").analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByLabel("Open account menu").click();
  await page.getByRole("button",{name:"Dark theme"}).click();
  await page.getByRole("button",{name:"Compact mode"}).click();
  await page.goto("/org/demoworks");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await expect(page.locator("html")).toHaveAttribute("data-density","compact");
  await expect(page.getByRole("region", { name:"Signal coverage" })).toBeVisible();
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
  await page.getByRole("combobox",{name:"Coverage",exact:true}).selectOption("STALE");
  await page.getByLabel("Sort By").selectOption("DISK");
  await expect(page.locator(".server-card")).toContainText("Last known sample");
  await expect(page.locator(".server-card-metrics")).toContainText("Disk");
  await expect(page.locator(".server-card")).toContainText("1 active service");
});

test("monitors outside the selected page can be opened by ID",async ({page})=>{
  await mockCompleteApi(page);
  await page.route("**/monitors/tcp/remote",route=>route.fulfill({json:{id:"remote",name:"External port",enabled:true,host:"example.org",port:443,state:"DOWN"}}));
  await page.goto("/org/demoworks/operations?tab=tcp&state=DOWN&tcp=remote");
  await expect(page.locator("#tcp-remote")).toBeFocused();
  await expect(page.locator("#tcp-remote")).toContainText("External port");
  await expect(page.getByRole("combobox",{name:"Status",exact:true})).toHaveValue("DOWN");
});

test("event empty range expands to seven days and filter tags remove the applied constraint",async ({page})=>{
  await mockCompleteApi(page);
  await page.goto("/org/demoworks/events");
  await page.getByRole("button",{name:"See last 7 days"}).click();
  await expect(page).toHaveURL(/range=7d/);
  await page.getByRole("button",{name:"Remove filter 7d"}).click();
  await expect(page.getByRole("button",{name:"See last 7 days"})).toBeVisible();
  expect(new URL(page.url()).searchParams.has("range")).toBe(false);
});

test("event inspection keeps seconds, audit details and keyboard return", async ({page})=>{
  await mockCompleteApi(page);
  const row={id:"evt-1",timestamp:"2026-12-09T15:01:37Z",message:"Access observation",level:"WARN",source:"security.login.failures",environment,system};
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
  await page.getByRole("button",{name:"Close Details"}).click();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

function makeInvestigation(){
  const start=Date.parse("2026-12-11T15:00:00Z");
  const fields={environment:"Production",environmentId:"environment-1",system:"Catalog",systemId:"system-1",enabled:true};
  const sources=[
    {id:"tcp-1",kind:"TCP",name:"Orders database",...fields},
    {id:"http-1",kind:"HTTP",name:"Order portal",...fields},
    {id:"environment-1",kind:"EVENT",name:"Production",...fields},
    {id:"server-1",kind:"SERVER",name:"Primary server",enabled:true}
  ];
  return {
    window:{from:new Date(start).toISOString(),to:new Date(start+900000).toISOString(),stepSeconds:60,slots:15},
    sources,page:0,hasNext:false,moreDeployments:false,moreIncidents:false,historyAvailable:true,
    deployments:[{...fields,serverId:"server-1",server:"Primary server"}],
    samples:sources.flatMap((s,k)=>Array.from({length:15},(_,slot)=>{
      const bad=k<=1&&slot>=3+2*k&&slot<11;
      return {slot,kind:s.kind,sourceId:s.id,value:bad?315:20,count:1,failures:bad?1:0,
        firstFailureMs:bad?start+slot*60000+1100:null,lastMs:start+slot*60000+1100};
    }).filter(v=>v.slot!==2)),
    incidents:[{id:"incident-1",sourceId:"tcp-1",systemId:"system-1",severity:"CRITICAL",title:"Order failed",startedAt:new Date(start+320000).toISOString()}]
  };
}

test("investigation keeps the clock across duty, impact, evidence and replay",async({page})=>{
  await mockCompleteApi(page);
  const result=makeInvestigation();
  await page.route("**/orgs/demoworks/investigation?*",route=>route.fulfill({json:result}));
  await page.goto("/org/demoworks/investigation?period=15m");
  const board=page.getByRole("region",{name:"Investigation timeline"});
  const range=board.getByRole("slider",{name:"Investigation time"});
  await expect(range).toHaveValue("14");
  const times = board.getByRole("button", { name: "Times", exact: true });
  if (await times.isVisible()) await times.click();
  await expect(board.locator(".failure-span")).toContainText("8 of 8 records failed");
  await expect(board.locator(".failure-span")).toContainText("8 intervals of 1 min");
  await expect(board.locator(".failure-span")).toContainText("Passing ·");
  await expect(board.locator(".lane-warning")).toHaveCount(2);
  await board.getByRole("button",{name:/Last failure/}).click();
  await expect(range).toHaveValue("3");
  await expect(board.locator(".signal-reading")).toContainText("315 ms");
  await board.getByRole("button",{name:"First failure"}).click();
  await expect(range).toHaveValue("3");
  await expect(board.locator(".reading")).toHaveText("315 ms");
  await expect(board.getByRole("link",{name:/Catalog · System/})).toHaveAttribute("href","/org/demoworks/systems/system-1");
  await board.getByRole("button",{name:/Compare with/}).click();
  await expect(board.locator(".previous")).toContainText("20 ms");
  await board.getByRole("button",{name:"Timeline", exact: true }).click();
  await board.getByRole("slider",{name:/Time for Orders/}).press("ArrowLeft");
  await expect(range).toHaveValue("2");
  await expect(board.locator(".signal-reading")).toContainText("No data");
  await expect(board.locator(".facts")).toContainText("No data");
  await board.getByRole("button",{name:"Sequence"}).click();
  await expect(board.getByRole("link",{name:"Incident",exact:true})).toHaveAttribute("href",/incident=incident-1/);
  await board.getByRole("button",{name:/Order failed/}).click();
  await expect(range).toHaveValue("5");
  await board.getByRole("button",{name:"Play timeline"}).click();
  await expect(range).not.toHaveValue("5");
  await board.getByRole("button",{name:"Pause playback"}).click();
  await expect(board.getByRole("button",{name:"Play timeline"})).toBeVisible();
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
  const slider = board.getByRole("slider", {name: "Investigation time"});
  await expect(slider).toBeVisible();
  const times = board.getByRole("button", { name: "Times", exact: true });
  if (await times.isVisible()) await times.click();
  await board.getByRole("button", {name: "Back to first failure"}).click();
  await expect(slider).toHaveValue("3");
  await expect(board.locator(".failure-span")).toContainText("3 of 3 records");
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await expect(board.locator(".failure-span")).toContainText("No data ·");
  await board.getByRole("button", {name: "Go to next failure"}).click();
  await expect(slider).toHaveValue("7");
  await expect(board.locator(".failure-span")).toContainText("4 of 4 records");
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
  const times = board.getByRole("button", {name:"Times", exact: true });
  const slider = board.getByRole("slider", {name:"Investigation time"});
  await expect(times).toHaveAttribute("aria-expanded","false");
  await expect(slider).toHaveValue("6");
  await page.evaluate(() => document.fonts.ready);
  await expect(board.locator(".window-summary")).toContainText("7 of 13 checks");
  await expect(board.locator(".sample-gaps")).toBeVisible();
  await expect(board.locator(".sample-gaps")).toContainText("intervals missing data");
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
  await board.getByRole("button",{name:"Evidence", exact:true}).press("Enter");
  await expect(board.locator(".inspector")).toBeFocused();
  await expect(board.locator(".reading")).toBeInViewport();
  await board.getByRole("button",{name:"Back to chart"}).press("Enter");
  await expect(board.locator(".track")).toBeFocused();
  await expect(slider).toBeInViewport();
  await expect(slider).toHaveValue("6");
  await times.press("Enter");
  await expect(board.locator(".failure-span")).toBeVisible();
  await expect(board.getByRole("button",{name:/Closed ·/})).toBeVisible();
  await expect(board.getByRole("button",{name:/Peak/})).toBeVisible();
  await times.click();
  await expect(slider).toHaveValue("6");
  await expect(board.locator(".rail")).toBeVisible();
  await page.setViewportSize({width:320,height:740});
  await page.evaluate(() => window.scrollTo(0,0));
  await expect(times).toBeVisible();
  await expect(board.locator(".status-band")).toBeInViewport();
  await expect(board.getByRole("button",{name:"Hide chart"})).toBeVisible();
  await expect(board.locator(".rail")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({path:info.outputPath("expanded320.png"), scale:"css"});
  await expect(board.locator(".laneName").first()).toBeInViewport({ratio:1});
  // Reserve 10 px for a desktop browser scrollbar in phone emulation.
  await page.setViewportSize({width:310,height:740});
  await expect(board.locator(".laneName").first()).toBeInViewport({ratio:1});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.setViewportSize({width:1366,height:768});
  await expect(board.locator(".sample-gaps")).toHaveText("2 of 15 intervals missing data",{useInnerText:true});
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
  fixture.sources[0].name = "Synchronization of international requests and conciliation";
  fixture.samples = fixture.samples.map(s => ({
    ...s, lastMs:start + s.slot * 7200000 + 1100,
    firstFailureMs:s.failures ? start + s.slot * 7200000 + 1100 : null,
  }));
  await page.route("**/orgs/demoworks/investigation?*", route => route.fulfill({json:fixture}));
  await page.goto("/org/demoworks/investigation?period=7d&slot=2");
  const board = page.locator(".replay");
  const button = (name: string | RegExp) => board.getByRole("button", {name, exact: name === "Timeline"});
  const filters = button(/Filters/);
  await expect(board.locator(".signal-reading")).toContainText("No data");
  await expect(board.locator(".signal-heading")).toContainText(fixture.sources[0].name);
  await page.evaluate(() => document.fonts.ready);
  const play = await board.locator(".play").boundingBox();
  const steps = await board.locator(".steps").boundingBox();
  expect(Math.abs(play!.y - steps!.y)).toBeLessThan(6);
  await filters.click();
  await button("Failures on this page").click();
  await board.getByLabel("Group sources").selectOption("system");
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
  const picker = board.getByLabel("Selected source");
  await picker.selectOption(fixture.sources[1].id);
  await expect(pickerLabel).toContainText(fixture.sources[1].name);
  await picker.selectOption(fixture.sources[0].id);
  for (const mode of ["Timeline", "Impact", "Sequence"]) {
    await button(mode).click();
    await expect(board.getByRole("slider",{name:"Investigation time"})).toHaveValue("2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await button("Timeline").click();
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
  const button = (name: string | RegExp) => board.getByRole("button", {name, exact: name === "Timeline"});
  await expect(board.locator(".window-summary")).toContainText("8 of 14 checks");
  await expect(board.locator(".status-band [data-health=fail]")).toHaveCount(8);
  await expect(board.locator(".incident-tick")).toHaveCount(1);
  await button(/Pin Orders/).click();
  await button("Next sources").click();
  await button(/Pin Order portal/).click();
  const filters = button("Filters");
  if (await filters.isVisible()) {
    await expect(board.locator(".fixed-count")).toHaveText("2/4 pinned");
    await expect(board.locator(".fixed-count")).toBeVisible();
    await filters.click();
  }
  await button("Failures on this page").click();
  await expect(board.locator(".lane")).toHaveCount(2);
  await expect(board.locator(".pin-source[aria-pressed=true]")).toHaveCount(2);
  await button("Hide chart").click();
  await expect(board.locator(".rail")).toBeHidden();
  await expect(board.locator(".window-summary")).toBeVisible();
  await button("Show chart").click();
  await button(/Unpin Order portal/).click();
  await board.getByLabel("Group sources").selectOption("kind");
  await expect(board.locator(".source-group").filter({hasText:"HTTP"})).toBeVisible();
  await button("Previous sources").click();
  await expect(board.locator(".pin-source[aria-pressed=true]")).toHaveCount(1);
  await button("Return to now").click();
  await expect(button(/Pin Orders/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("investigation keeps incidents and registered links when samples are unavailable",async({page})=>{
  await mockCompleteApi(page);
  await page.route("**/orgs/demoworks/investigation?*",route=>route.fulfill({json:{
    ...makeInvestigation(),historyAvailable:false,samples:[]
  }}));
  await page.goto("/org/demoworks");
  await expect(page.locator(".replay")).toHaveCount(0);
  await page.getByRole("link",{name:"Timeline",exact:true}).click();
  const board=page.locator(".replay");
  await expect(board.getByRole("status")).toContainText("History unavailable");
  await expect(board.locator(".failure-span")).toHaveCount(0);
  await expect(board.locator(".lane[data-health=ok]")).toHaveCount(0);
  await board.getByRole("button",{name:"Impact",exact:true}).click();
  await expect(board.getByRole("button",{name:/Primary server/})).toBeVisible();
  await expect(board.getByRole("link",{name:/Critical incident in this interval/})).toHaveAttribute("href",/incident=incident-1/);
  await board.getByRole("button",{name:"Sequence"}).click();
  await expect(board.locator(".stream").getByText("Order failed",{exact:true})).toBeVisible();
});

test("investigation renders an independent server without artificial links", async ({ page }) => {
  await mockCompleteApi(page);
  const data = makeInvestigation();
  await page.route("**/orgs/demoworks/investigation?*", route => route.fulfill({ json: {
    ...data, sources: data.sources.filter(s => s.kind === "SERVER"), deployments: [], incidents: [],
  } }));
  await page.goto("/org/demoworks/investigation?mode=map&serverId=server-1&focus=server-1&slot=3&period=15m");
  const board = page.getByRole("region", { name: "Investigation timeline" });
  await expect(board.getByText(/No linked deployment/)).toBeVisible();
  await expect(board.locator(".station")).toHaveCount(1);
  await expect(board.locator(".wire")).toHaveCount(0);
  await expect(board.getByRole("link", { name: "Open server" })).toHaveAttribute("href", "/org/demoworks/servers/server-1");
  await expect(board.getByRole("slider", { name: "Investigation time" })).toHaveValue("3");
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
  await page.getByRole("link", { name: "Sign in to continue" }).click();
  await page.getByLabel("E-mail").fill("test@example.test");
  await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Impact map" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Investigation time" })).toHaveValue("3");
  await expect(page.getByLabel("Selected source")).toHaveValue("tcp-1");
  expect(new URL(page.url()).searchParams.get("end")).toBe("2026-12-11T15:15:00.000Z");
});

test("incident overview separates current state and severity, then opens one selected occurrence", async ({page})=>{
  await mockCompleteApi(page);
  const now=Date.now();
  const at=(ms:number)=>new Date(now-ms).toISOString();
  const latest={id:"latest",title:"Order sync delayed",startedAt:at(96000),resolvedAt:at(80000),status:"RESOLVED"};
  const earlier={...latest,id:"earlier",startedAt:at(3660000),resolvedAt:at(3656000)};
  const problem={organizationId:"org-1",systemId:"system-1",systemName:"Applications",sourceId:"tcp-1",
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
        problems:activeOnly?[]:pageNumber?[{...problem,latest:{...latest,id:"extra",title:"Other origin"}}]:[problem]}}});
  });
  await page.goto("/org/demoworks");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(page.getByRole("heading",{name:"No active incidents"})).toBeVisible();
  await expect(page.getByText("2 incidents, all resolved")).toBeVisible();
  await expect(page.locator(".report-synopsis")).toContainText("16 s");
  await expect(page.getByText("2 critical",{exact:true})).toBeVisible();
  await expect(page.locator(".replay")).toHaveCount(0);
  expect(reads).toBe(0);
  const row=page.getByRole("button",{name:/Order sync delayed/});
  await expect(row).toContainText("2 times");
  await row.click();
  const detail=page.locator(".problem-history");
  await expect(detail.getByRole("link",{name:"Open Incident"})).toHaveAttribute("href",/incident=latest$/);
  await page.getByLabel("Occurrence start").selectOption("earlier");
  await expect(detail.getByRole("link",{name:"Open Incident"})).toHaveAttribute("href",/incident=earlier$/);
  const link=detail.getByRole("link",{name:"Impact map"});
  const destination=new URL((await link.getAttribute("href"))!,page.url());
  expect(destination.searchParams.get("focus")).toBe("tcp-1");
  expect(destination.searchParams.get("end")).toBe(at(3660000-480000));
  expect(destination.searchParams.get("mode")).toBe("map");
  expect((await new AxeBuilder({page}).include(".incident-overview").analyze()).violations).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByLabel("Filter incidents").selectOption("active");
  await expect(page.getByText("No incidents on this filter.")).toBeVisible();
  await expect(page.getByText("2 incidents, all resolved")).toBeVisible();
  await page.getByLabel("Summary period").selectOption("7d");
  await expect(page.getByText("9 incidents, all resolved")).toBeVisible();
  await page.getByRole("button",{name:"Next problems"}).click();
  await expect(page.getByText("Other origin")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Other origin")).toBeVisible();
  await expect(page.getByLabel("Summary period")).toHaveValue("7d");
});

test("an active critical incident has a direct link in the unified overview",async({page})=>{
  await mockCompleteApi(page);
  const first={...organizationBase,role:"OPERATOR"};
  const second={...first,slug:"other",displayName:"Others",id:"org-2"};
  const now=new Date().toISOString();
  const latest={id:"severe",title:"Sync failure",severity:"CRITICAL",organizationId:second.id,organizationName:second.displayName,status:"OPEN",startedAt:now};
  await page.route("**/api/v1/me/organizations",route=>route.fulfill({json:[first,second]}));
  await page.route("**/api/v1/me/dashboard-summary",route=>route.fulfill({json:{
    ...dashboardSummary,generatedAt:now,organizations:[dashboardSummary.organizations[0],{...dashboardSummary.organizations[0],...second,openIncidents:1}],
    topIncidents:[latest],review:{from:new Date(Date.now()-86400000).toISOString(),to:now,total:1,active:1,critical:1,activeCritical:1,errors:0,
      longestCriticalMs:60000,groupCount:1,page:0,pageSize:5,problems:[{organizationId:second.id,systemName:"Extracts",
        sourceType:"HEARTBEAT",sourceId:"hb-1",severity:"CRITICAL",latest,occurrences:1,longestMs:60000}]}
  }}));
  await page.goto("/dashboard");
  const summary=page.locator(".report-now");
  await expect(summary.getByRole("heading",{name:"1 active critical incident"})).toBeVisible();
  const action=summary.getByRole("link",{name:/Others.*Sync failure/});
  await expect(action).toHaveAttribute("href","/org/other/operations?tab=incidents&incident=severe");
  await expect(action).toBeInViewport();
  await page.getByLabel("Investigate").selectOption("other");
  await expect(summary.getByRole("link",{name:"Timeline", exact: true })).toHaveAttribute("href","/org/other/investigation?mode=duty");
  await expect(page.locator(".problem-toggle")).toContainText("Active");
  expect((await new AxeBuilder({page}).include(".incident-overview").analyze()).violations).toEqual([]);
});
