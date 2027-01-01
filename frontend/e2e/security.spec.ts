import { expect, test } from "@playwright/test";

const org = { id: "one", slug: "demo", displayName: "Demo organization", role: "VIEWER", platformEntry: false };
const other = { ...org, id: "two", slug: "other", displayName: "Other organization" };
const findings = [
  ["Portal", "Sessions", "critical", "101"], ["Orders", "Integrations", "critical", "100"],
  ["Orders", "Catalog", "high", "111"], ["Billing", "Reports", "high", "110"],
  ["Portal", "Attachments", "medium", "111"], ["Billing", "Export", "low", "100"],
].map(([system, component, severity, states], index) => ({
  id: String(index), cve: "CVE-2099-000" + (index + 1), system, component, severity,
  history: [...states].map((value, stage) => ({
    timestamp: `2027-01-0${stage + 1}T12:00:00Z`, active: value === "1",
    open: index < 4 && value === "1", episode: index >= 4 ? 0 : stage === 2 && index === 0 ? 2 : 1,
    alert: index >= 4 || value === states[stage - 1] ? null : value === "1" ? "TRIGGER" : "RECOVERY",
  })),
}));

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: { name: "Example" } });
    if (path.endsWith("/me/organizations")) return route.fulfill({ json: [org, other] });
    if (path.endsWith("/auth/csrf")) return route.fulfill({ json: { token: "simulation" } });
    if (path.endsWith("/me/dashboard-summary")) return route.fulfill({ json: {
      generatedAt: "2027-01-01T12:00:00Z", organizations: [], topIssues: [], topIncidents: [], topMonitors: [],
    } });
    if (path.endsWith("/demo")) return route.fulfill({ json: org });
    if (path.endsWith("/other")) return route.fulfill({ json: other });
    if (path.endsWith("/demo/security/simulation")) return route.fulfill({ json: { simulated: true, findings } });
    return route.fulfill({ status: 403, json: {} });
  });
});

test("cvENGINE connection validates, paginates and disconnects without mixing simulated rows", async ({ page }, info) => {
  let connected = false;
  let reads = 0;
  const connection = { origin: "https://reports.example.test", project: "demo", revision: "ref", verifiedAt: "2027-01-01T12:00:00Z" };
  await page.route("**/demo/security/cvengine**", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/collection/EXTERNAL")) return route.fulfill({ json: { minutes: 0 } });
    if (req.method() === "PUT") {
      if (req.postDataJSON().project !== "demo") return route.fulfill({ status: 422, json: { detail: "Invalid project." } });
      connected = true;
      return route.fulfill({ status: 204 });
    }
    if (req.method() === "DELETE") {
      connected = false;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.endsWith("/findings")) {
      const number = Number(url.searchParams.get("page"));
      if (++reads === 3) return route.fulfill({ status: 502, json: {} });
      return route.fulfill({ json: { page: number, hasMore: number === 1, total: 21, queriedAt: connection.verifiedAt,
        items: [{ id: number, cve: "CVE-2099-123" + number, severity: "critical", diff: number === 1 ? null : "changed" }] } });
    }
    return route.fulfill({ json: { canManage: true, connection: connected ? connection : null } });
  });
  await page.goto("/org/demo/security");
  await page.getByRole("button", { name: "Query cvENGINE" }).click();
  await expect(page.locator("main summary")).toHaveCount(0);
  await page.getByRole("button", { name: "Connect instance" }).click();
  await page.getByLabel("Instance HTTPS address").fill(connection.origin);
  await page.getByLabel("Project ID").fill("outro");
  const secret = page.getByLabel("Read-only credential");
  await secret.fill("sample");
  await page.getByRole("button", { name: "Validate and save" }).click();
  await expect(page.getByText("Invalid project.")).toBeVisible();
  await expect(secret).toHaveValue("");
  if (info.project.name === "desktop-chromium") {
    for (const width of [320, 390, 580, 581, 768, 1024, 1366, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator("main").evaluate((node, scale) => { node.style.zoom = scale; }, width === 1366 ? "2" : "1");
      expect(await page.locator("main, form, form label, main button").evaluateAll(nodes =>
        nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.tagName)), String(width)).toEqual([]);
      if (width === 320 && process.env.SECURITY_SCREEN) {
        await page.screenshot({ path: "../.deploy-artifacts/connection-320.png", fullPage: true });
      }
    }
  }
  await page.getByLabel("Project ID").fill("demo");
  await secret.fill("sample");
  await page.getByRole("button", { name: "Validate and save" }).click();
  await page.getByRole("button", { name: "View results" }).click();
  await expect(page.getByText("No comparison")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("CVE-2099-1232")).toBeVisible();
  await page.getByRole("button", { name: "Refresh results" }).click();
  await expect(page.getByText(/Query unavailable/)).toBeVisible();
  await expect(page.getByText("CVE-2099-1232")).toHaveCount(0);
  await page.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByText("No instance connected")).toBeVisible();
});

test("cvENGINE viewer sees no administration controls or fabricated findings", async ({ page }) => {
  await page.route("**/demo/security/cvengine", route =>
    route.fulfill({ json: { canManage: false, connection: null } }));
  await page.goto("/org/demo/security");
  await page.getByRole("button", { name: "Query cvENGINE" }).click();
  await expect(page.getByText("No instance connected")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect instance" })).toHaveCount(0);
  await expect(page.locator("main dd, main summary")).toHaveCount(0);
});

test("collection is opt-in, scoped to the binding and managed by admins", async ({ page }, info) => {
  let minutes = 0;
  let ran = false;
  let admin = true;
  let failed = true;
  await page.route("**/demo/security/cvengine**", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/managed")) return route.fulfill({ json: { enabled: true, revision: "r1" } });
    if (!url.pathname.endsWith("/collection/MANAGED")) {
      return route.fulfill({ json: { managedAvailable: true, canManage: admin, connection: null } });
    }
    if (failed) {
      return route.fulfill({ status: 503, json: {} });
    }
    if (req.method() === "PUT") {
      expect(req.postDataJSON().revision).toBe("r1");
      minutes = req.postDataJSON().minutes;
      return route.fulfill({ status: 204 });
    }
    expect(url.searchParams.get("revision")).toBe("r1");
    if (req.method() === "POST") {
      ran = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { minutes, nextAt: minutes ? "2030-01-01T02:00:00Z" : null,
      collectedAt: ran ? "2027-01-01T01:00:00Z" : null, total: 23, eligible: 2, opened: 1 } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/org/demo/security");
  await button("Query cvENGINE").click();
  await expect(button("Refresh status")).toBeVisible();
  failed = false;
  await button("Refresh status").click();
  await expect(button("Collect now")).toHaveCount(0);
  await page.getByLabel("Collection interval").selectOption("15");
  await page.getByLabel("Collection interval").focus();
  await page.keyboard.press("Tab");
  await expect(button("Enable collection")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Active every 15 minutes")).toBeVisible();
  await button("Collect now").click();
  await expect(page.getByText(/New incidents 1/)).toBeVisible();
  await expect(page.getByRole("link", { name: /active cvENGINE incidents/ })).toHaveAttribute("href",
    "/org/demo/operations?tab=incidents&q=cvENGINE");
  if (info.project.name === "desktop-chromium") {
    for (const width of [320, 390, 580, 581, 768, 1024, 1366, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator("main").evaluate((n, zoom) => { n.style.zoom = zoom; }, width === 1366 ? "2" : "1");
      expect(await page.locator("main, section[aria-label='Automatic collection'] *").evaluateAll(nodes =>
        nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => n.tagName)), String(width)).toEqual([]);
    }
  }
  await page.getByLabel("Collection interval").selectOption("360");
  await button("Save interval").click();
  await expect(page.getByText("Active every 6 hours")).toBeVisible();
  await button("Pause collection").click();
  await expect(button("Enable collection")).toBeVisible();
  expect(minutes).toBe(0);
  admin = false;
  await page.reload();
  await button("Query cvENGINE").click();
  await expect(page.getByText(/New incidents 1/)).toBeVisible();
  await expect(button("Enable collection")).toHaveCount(0);
});

test("managed reports require a preview, confirmation and organization admin", async ({ page }, info) => {
  let enabled = false;
  let imported = false;
  let admin = true;
  await page.route("**/demo/systems?*", route => route.fulfill({ json: { totalPages: 1,
    content: [{ name: "Portal", environments: [{ name: "Test", enabled: true, id: "env" }] }] } }));
  await page.route("**/demo/security/cvengine**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/collection/MANAGED")) return route.fulfill({ json: { minutes: 0 } });
    if (path.endsWith("/managed")) {
      if (req.method() === "POST") {
        enabled = req.postDataJSON().action !== "revoke";
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: { enabled, revision: enabled ? "r1" : null, project: enabled ? "portal" : null,
        changedAt: "2026-12-20T12:00:00Z" } });
    }
    if (path.endsWith("/reports")) {
      const form = req.postDataJSON();
      expect(form.environmentId).toBe("env");
      expect(form.format).toBe("csv");
      imported = form.proof === "proof";
      return route.fulfill({ json: { system: "Portal", environment: "Test", proof: "proof",
        active: 1, new: 1, changed: 0, unchanged: 0, resolved: 0, duplicates: 0 } });
    }
    return route.fulfill({ json: { managedAvailable: true, canManage: admin, connection: null } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/org/demo/security");
  await button("Query cvENGINE").click();
  await button("Enable integration").click();
  await button("Import report").click();
  await page.getByLabel("System and environment").selectOption("env");
  await page.getByLabel(/Collection date and time/).fill("2026-12-19T12:30");
  await page.getByLabel("Report file").setInputFiles({ name: "sample.csv", mimeType: "text/csv",
    buffer: Buffer.from("asset,cve,severity\ndemo,CVE-2099-0001,low") });
  if (info.project.name === "desktop-chromium") {
    for (const width of [320, 390, 580, 581, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator("main").evaluate((n, zoom) => { n.style.zoom = zoom; }, width === 1366 ? "2" : "1");
      expect(await page.locator("main, main form, main label, main button").evaluateAll(nodes =>
        nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.tagName)), String(width)).toEqual([]);
    }
  }
  await button("Review preview").click();
  await expect(page.getByText(/duplicates ignored/)).toBeVisible();
  await button("Confirm import").click();
  expect(imported).toBe(false);
  await page.getByLabel(/I confirm that/).check();
  await button("Confirm import").click();
  await expect(page.getByText(/Report imported/)).toBeVisible();
  expect(imported).toBe(true);
  await page.getByText("Manage credential").click();
  await button("Disable integration").click();
  await button("Revoke and disable").click();
  await expect(button("Enable integration")).toBeVisible();
  admin = false;
  await page.reload();
  await button("Query cvENGINE").click();
  await expect(page.getByText(/An administrator can enable/)).toBeVisible();
  await expect(button("Enable integration")).toHaveCount(0);
  await expect(button("Audit")).toHaveCount(0);
});

test("security simulation resumes only for an authorized organization after login", async ({ page }) => {
  let signedIn = false;
  await page.route("**/api/v1/auth/login", route => {
    signedIn = true;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/demo/security/simulation", route => signedIn
    ? route.fallback() : route.fulfill({ status: 401, json: {} }));
  await page.goto("/org/demo/security");
  await expect(page).toHaveTitle("Security center — Monitor");
  await page.getByRole("link", { name: "Sign in to continue" }).click();
  await page.getByLabel("E-mail").fill("demo@example.test");
  await page.locator("#login-password").fill("simulated");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("main summary")).toHaveCount(6);
  await expect(page).toHaveURL(/org\/demo\/security/);
  await page.goto("/dashboard?securityOrg=outside");
  await expect(page.getByRole("heading", { name: "Fleet overview", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/dashboard\?securityOrg=outside/);
});

test("security simulation filters, history, keyboard and organization boundary", async ({ page }) => {
  await page.goto("/org/demo/security");
  const values = page.locator("main dd");
  await expect(values).toHaveText(["3", "1", "2", "2"]);
  const first = page.locator("main summary").filter({ hasText: "CVE-2099-0001" });
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Incident 2 · Open")).toBeVisible();
  const history = page.locator("main details[open]");
  await expect(history.getByText("Recovery alert")).toBeVisible();
  await page.getByRole("button", { name: /Detection/ }).click();
  await expect(values).toHaveText(["6", "2", "4", "4"]);
  await expect(history.getByText("Recovery alert")).not.toBeVisible();
  await page.getByRole("button", { name: /Remediation/ }).click();
  await expect(values).toHaveText(["3", "0", "2", "2"]);
  const filters = page.getByRole("button", { name: "Filters", exact: true });
  if (await filters.isVisible()) await filters.click();
  await page.getByRole("combobox", { name: "System", exact: true }).selectOption("Portal");
  await page.getByRole("combobox", { name: "Severity" }).selectOption("critical");
  await expect(values).toHaveText(["0", "0", "0", "1"]);
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("Recurring");
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.locator("main summary")).toHaveCount(6);
  await page.getByLabel("Select organization").selectOption("other");
  await expect(page).toHaveURL(/org\/other\/security/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Access denied");
  await expect(page.locator("main summary")).toHaveCount(0);
});

test("security simulation adapts to narrow and wide layouts", async ({ page }, info) => {
  const desktop = info.project.name === "desktop-chromium";
  await page.goto("/org/demo/security");
  await page.locator("main summary").first().click();
  for (const width of desktop ? [1366, 320, 390, 494, 495, 768, 1024, 1920] : [page.viewportSize()!.width]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(page.getByText("Incident 2 · Open")).toBeVisible();
    expect(await page.locator("main, main section, main summary, main button, main li, main dl, main select")
      .evaluateAll(nodes => nodes.filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map(node => node.tagName + ":" + node.clientWidth)), String(width)).toEqual([]);
    if (process.env.SECURITY_SCREEN && [1366, 320].includes(width)) {
      await page.screenshot({ path: `../.deploy-artifacts/security-${width}.png`, fullPage: true });
    }
  }
});

test("security simulation retries a failed read and distinguishes missing data", async ({ page }) => {
  let retry = false;
  await page.route("**/demo/security/simulation", route => {
    if (retry) return route.fulfill({ json: { simulated: true, findings: [] } });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto("/org/demo/security");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Could not");
  retry = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/No scenarios/)).toBeVisible();
  await expect(page.locator("main dd")).toHaveCount(0);
});
