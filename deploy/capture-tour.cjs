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
      ["security", org + "/security", 1160],
      ["incidents", org, 1240],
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
        await page.evaluate(() => document.fonts.ready);
        const body = await page.locator("body").innerText();
        const evidence = {
          security: ["Security center", "Simulation", "CVE-2099-"],
          dashboard: ["Northwind", "Invoice queue unavailable", "DemoWorks", "No sources configured"],
          incidents: ["Orders database unavailable", "6 min 41 s", "Collection by source"],
          investigation: ["8 of 14 checks failed", "Orders database", "Order portal"],
          impact: ["Impact map", "Catalog server", "Order portal"],
          server: ["webadmin.service", "3.5%", "Resource usage over time"],
        };
        for (const phrase of evidence[name]) {
          if (!body.toLowerCase().includes(phrase.toLowerCase())) errors.push(id + " missing " + phrase);
        }
        if (name === "server") {
          const week = page.getByRole("button", { name: "7 days", exact: true });
          if (await week.getAttribute("aria-pressed") !== "true") errors.push(id + " history period");
        }
        if (name === "investigation") {
          const board = page.locator(".replay");
          assert.equal(await board.getByRole("slider", { name: "Investigation time" }).inputValue(), "6");
          const visible = await board.locator(".status-band, .laneName").evaluateAll(nodes =>
            nodes.filter(node => {
              const r = node.getBoundingClientRect();
              return r.width && r.height && r.top >= 0 && r.bottom <= innerHeight;
            }).map(node => node.matches(".status-band") ? "chart" : node.textContent));
          for (const label of ["chart", "Orders database", "Order portal"]) {
            if (!visible.some(text => text.includes(label))) errors.push(id + " outside viewport: " + label);
          }
        }
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        console.log(id, width);
        if (width > page.viewportSize().width + 1) errors.push(id + " overflow");
        await page.screenshot({ path: "tour/" + id + ".png", animations: "disabled" });
        if (mobile || name === "server" || name === "incidents") await page.screenshot({ path: "tour/" + id + "-full.png", fullPage: true, animations: "disabled" });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

capture().catch(error => { console.error(error.message); process.exitCode = 1; });
