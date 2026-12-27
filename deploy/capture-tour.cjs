// Run only on the disposable Compose installation, after password rotation.
const { chromium } = require("../frontend/node_modules/playwright");
const fs = require("node:fs");
const assert = require("node:assert/strict");

async function capture() {
  const { email, password, snapshot, server } = JSON.parse(fs.readFileSync(0, "utf8"));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      baseURL: "http://localhost:3000", locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.locator('input[type="email"]').fill(email);
    await page.locator("#login-password").fill(password);
    await page.locator("form .primary-button").click();
    await page.waitForURL("**/dashboard");
    const org = "/org/demoworks";
    const screens = [
      ["dashboard", "/dashboard", 1330],
      ["incidents", org, 880],
      ["investigation", snapshot, 1160],
      ["impact", snapshot + "&mode=map", 1270],
      ["server", org + "/servers/" + server, 1075],
    ];
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    page.on("response", r => {
      if (r.status() >= 400 && r.url().includes("/api/")) errors.push(new URL(r.url()).pathname + " " + r.status());
    });
    fs.mkdirSync("tour", { recursive: true });
    for (const mobile of [false, true]) {
      for (const [name, path, height] of screens) {
        const id = mobile ? "mobile-" + name : name;
        await page.setViewportSize(mobile ? { width: 390, height: 816 } : { width: 1440, height });
        await page.evaluate(dark => localStorage.setItem("monitor:theme", dark ? "dark" : "light"),
          name === "server" || (mobile && name === "investigation"));
        await page.goto(path, { waitUntil: "networkidle" });
        if (name === "server") {
          const week = page.getByRole("button", { name: "7 days", exact: true });
          if (await week.isVisible()) {
            await week.click();
            await page.waitForLoadState("networkidle");
          }
        }
        await page.evaluate(() => document.fonts.ready);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        console.log(id, width);
        if (width > page.viewportSize().width + 1) errors.push(id + " overflow");
        await page.screenshot({ path: "tour/" + id + ".png", animations: "disabled" });
        if (mobile) await page.screenshot({ path: "tour/" + id + "-full.png", fullPage: true, animations: "disabled" });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

capture().catch(error => { console.error(error.message); process.exitCode = 1; });
