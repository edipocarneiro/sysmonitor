import AxeBuilder from "@axe-core/playwright";
import { expect, Page, test } from "@playwright/test";

const organization = { id: "org-1", slug: "demoworks", displayName: "DemoWorks", role: "ADMIN", platformEntry: false };
type SessionProfile = { id: string; name: string; email: string; platformRole?: "PLATFORM_ADMIN"; passwordChangeRequired: boolean };
const profile: SessionProfile = { id: "user-1", name: "Administrador", email: "admin@example.test", platformRole: "PLATFORM_ADMIN", passwordChangeRequired: false };
const emptySummary = { generatedAt: "2026-08-26T12:00:00Z", organizations: [], topIssues: [], topMonitors: [], topIncidents: [] };
const platformUser = { id: "user-2", name: "Operador Diário", email: "operator@example.test", enabled: true, passwordChangeRequired: false, memberships: [{ organizationId: organization.id, organizationName: organization.displayName, organizationSlug: organization.slug, organizationStatus: "ACTIVE", role: "OPERATOR", status: "ACTIVE" }] };

async function mockMonitorApi(page: Page, delaySession = false,
  sessionProfile: SessionProfile = profile, linkedOrganizations = [organization]) {
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (delaySession && (path === "/api/v1/me" || path === "/api/v1/me/organizations")) await new Promise(resolve => setTimeout(resolve, 650));
    if (path === "/api/v1/auth/csrf") return route.fulfill({ json: { token: "test-csrf-token" } });
    if (path === "/api/v1/me") return route.fulfill({ json: sessionProfile });
    if (path === "/api/v1/me/organizations") return route.fulfill({ json: linkedOrganizations });
    if (path === "/api/v1/me/sessions") return route.fulfill({ json: [] });
    if (path === "/api/v1/platform/organizations") return route.fulfill({ json: { content: [{ ...organization, status: "ACTIVE" }], totalElements: 1, totalPages: 1, number: 0 } });
    if (path === "/api/v1/platform/organizations/org-1" && route.request().method() === "PATCH") {
      const payload = route.request().postDataJSON() as { status: "ACTIVE" | "SUSPENDED" };
      return route.fulfill({ json: { ...organization, status: payload.status } });
    }
    if (path === "/api/v1/platform/organizations/org-1" && route.request().method() === "DELETE") return route.fulfill({ status: 204 });
    if (path === "/api/v1/platform/users") return route.fulfill({ json: { content: [platformUser], totalElements: 1, totalPages: 1, number: 0 } });
    if (path === "/api/v1/orgs/demoworks/systems") {
      const query = new URL(route.request().url()).searchParams.get("q") ?? "";
      const systems = query.toLocaleLowerCase("pt-BR").includes("chec") ? [{ id: "system-2", name: "Checkout", environments: [{ id: "environment-2", name: "Produção" }] }] : [{ id: "system-1", name: "Catálogo", environments: [{ id: "environment-1", name: "Produção" }] }];
      return route.fulfill({ json: { content: systems, totalElements: query ? systems.length : 21, totalPages: query ? 1 : 2, number: 0 } });
    }
    if (path === "/api/v1/orgs/demoworks/events") return route.fulfill({ json: { items: [], hasMore: false, from: "2026-08-25T12:00:00Z", to: "2026-08-26T12:00:00Z" } });
    if (path === "/api/v1/me/dashboard-summary" || path === "/api/v1/orgs/demoworks/dashboard-summary") return route.fulfill({ json: emptySummary });
    if (path === "/api/v1/orgs/demoworks") return route.fulfill({ json: organization });
    return route.fulfill({ status: 404, json: { message: `Mock ausente para ${path}` } });
  });
}

test("hard reload keeps the shell neutral until the session is known", async ({ page }) => {
  await mockMonitorApi(page, true);
  await page.goto("/dashboard");

  const organizationSelect = page.getByLabel("Selecionar organização");
  await expect(organizationSelect).toBeDisabled();
  await expect(organizationSelect).toContainText("Carregando organizações…");
  await expect(page.getByRole("button", { name: "Abrir menu da conta" })).toContainText("Carregando conta…");

  await expect(organizationSelect).toBeEnabled();
  await expect(organizationSelect).toContainText("DemoWorks");
  await expect(page.getByRole("button", { name: "Abrir menu da conta" })).toContainText("Administrador");

  // Single-organization sessions replace the dashboard shell after authentication.
  await expect(page).toHaveURL(/\/org\/demoworks$/);
  await expect(page.getByRole("heading", { level: 1, name: "DemoWorks" })).toBeVisible();
  const help = page.getByRole("button", { name: "Ajuda" });
  await help.focus();
  await expect(help).toBeFocused();
  await expect(help).toHaveCSS("outline-color", "rgb(23, 107, 77)");
});

test("single-organization navigation removes redundant consolidated destinations", async ({ page }) => {
  await mockMonitorApi(page);
  await page.goto("/org/demoworks");

  await expect(page.getByRole("link", { name: "Visão consolidada" })).toHaveCount(0);
  await expect(page.getByLabel("Selecionar organização").locator("option", { hasText: "Todas as organizações" })).toHaveCount(0);
  await expect(page.getByLabel("Selecionar organização")).toHaveValue("demoworks");
});

test("non-administrators cannot see or open account administration", async ({ page }) => {
  const operatorProfile = { ...profile, platformRole: undefined, name: "Operador" };
  const operatorOrganization = { ...organization, role: "OPERATOR" as const };
  await mockMonitorApi(page, false, operatorProfile, [operatorOrganization]);
  await page.goto("/org/demoworks");

  const mobileMore = page.getByRole("button", { name: "Abrir mais destinos" });
  if (await mobileMore.isVisible()) await mobileMore.click();
  await expect(page.getByRole("link", { name: "Conta e sessões" })).toHaveCount(0);

  await page.goto("/settings");
  await expect(page).toHaveURL(/\/org\/demoworks$/);
  await expect(page.getByRole("heading", { name: "DemoWorks" })).toBeVisible();
});

test("platform lifecycle actions are explicit and protected by confirmation", async ({ page }, testInfo) => {
  await mockMonitorApi(page);
  await page.goto("/platform");
  await page.getByLabel("Ações de DemoWorks").click();
  await expect(page.getByRole("button", { name: "Desativar" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("platform-lifecycle.png"), fullPage: true });

  await page.getByRole("button", { name: "Desativar" }).click();
  const suspendDialog = page.getByRole("dialog", { name: "Desativar DemoWorks?" });
  await expect(suspendDialog).toBeVisible();
  await suspendDialog.getByRole("button", { name: "Desativar plataforma" }).click();
  await expect(page.getByText("Suspensa", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reativar" }).click();
  await expect(page.getByText("Ativa", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remover" }).click();
  const removeDialog = page.getByRole("dialog", { name: "Remover DemoWorks?" });
  await expect(removeDialog).toBeVisible();
  await removeDialog.getByRole("button", { name: "Remover plataforma" }).click();
  await expect(page.locator(".platform-organization-row")).toHaveCount(0);
});

test("account workspace uses the available wide-screen column", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-wide-chromium", "Validação específica do workspace largo.");
  await mockMonitorApi(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Minha conta" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("settings-wide.png"), fullPage: true });

  const widths = await page.locator(".settings-layout, .settings-workspace-panel").evaluateAll(elements =>
    elements.map(element => Math.round(element.getBoundingClientRect().width)));
  expect(widths[0]).toBeGreaterThan(1400);
  expect(widths[1]).toBeGreaterThan(1050);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("mobile More is regular navigation and Escape restores focus", async ({ page }, testInfo) => {
  const viewportWidth = testInfo.project.use.viewport?.width;
  test.skip(!viewportWidth || viewportWidth > 850, "Comportamento específico do shell compacto.");
  await mockMonitorApi(page);
  await page.goto("/org/demoworks");

  const trigger = page.getByRole("button", { name: "Abrir mais destinos" });
  await trigger.click();
  await expect(page.getByRole("navigation", { name: "Mais destinos" })).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Mais destinos" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("user administration separates access changes from password reset", async ({ page }, testInfo) => {
  await mockMonitorApi(page);
  const organizations = Array.from({ length: 20 }, (_, i) => ({
    ...organization, status: "ACTIVE", id: `org-${i + 1}`,
    displayName: i === 0 ? organization.displayName : `Organização ${i + 1}`,
    slug: i === 0 ? organization.slug : `org-${i + 1}`,
  }));
  await page.route("**/api/v1/platform/organizations?**", route => route.fulfill({
    json: { content: organizations, totalElements: organizations.length, totalPages: 1, number: 0 },
  }));
  await page.goto("/settings#users");
  await page.getByRole("button", { name: "Editar" }).click();

  const dialog = page.getByRole("dialog", { name: "Editar Operador Diário" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "Conta e acessos" })).toHaveAttribute("aria-selected", "true");
  const body = dialog.getByRole("tabpanel");
  const save = dialog.getByRole("button", { name: "Salvar alterações" });
  await expect(body.getByRole("checkbox", { name: /Organização 20/ })).toBeAttached();
  await expect(save).toBeDisabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  const outerScroll = await dialog.evaluate(el => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
  expect(outerScroll).toEqual([0, 0]);
  await body.getByRole("checkbox", { name: /Organização 20/ }).check();
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(body.getByRole("combobox", { name: /em Organização 20$/ })).toHaveValue("VIEWER");
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Fechar edição do usuário" })).toBeInViewport({ ratio: 1 });
  await body.getByRole("checkbox", { name: /Organização 20/ }).uncheck();
  await expect(body.getByRole("combobox", { name: /em Organização 20$/ })).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Nome", exact: true }).fill("Operador Plantão");
  await expect(dialog.getByText("1 alteração pendente")).toBeVisible();
  await body.evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath("user-access.png") });
  await page.route("**/api/v1/platform/users/user-2", route => route.fulfill({
    status: 409, json: { message: "A conta foi alterada. Revise os dados." },
  }));
  await save.click();
  await expect(dialog.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("tab", { name: "Conta e acessos" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Redefinir senha" })).toBeFocused();
  await expect(dialog.getByText("Todas as sessões atuais serão encerradas")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("user-editor.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Editar" })).toBeFocused();
});

test("inventory relationship picker searches beyond the first page", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("desktop"), "Consulta remota coberta uma vez no layout desktop.");
  await mockMonitorApi(page);
  await page.goto("/org/demoworks/events?advanced=1");

  const picker = page.locator(".remote-inventory-select").filter({ hasText: "Sistema" });
  await picker.getByPlaceholder("Buscar sistema").fill("Chec");
  await picker.getByRole("button", { name: "Buscar" }).click();
  await picker.locator("select").selectOption("system-2");
  await expect(page.getByLabel("Ambiente").locator("option", { hasText: "Produção · Checkout" })).toHaveCount(1);
  expect((await new AxeBuilder({ page }).include(".event-advanced-filters").analyze()).violations).toEqual([]);
});

test("critical shell and administrative surfaces pass automated accessibility checks", async ({ page }) => {
  await mockMonitorApi(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/org\/demoworks$/);
  await expect(page.getByLabel("Selecionar organização")).toBeEnabled();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.goto("/settings#users");
  await page.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByRole("dialog", { name: "Editar Operador Diário" })).toBeVisible();
  expect((await new AxeBuilder({ page }).include(".platform-user-editor-dialog").analyze()).violations).toEqual([]);
});
