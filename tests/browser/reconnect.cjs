// Optional integration test. No live LinkedIn traffic or Chrome profile needed.
const { chromium } = require("playwright");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

test("popup reconnects to an existing feed and highlights list items", async t => {
  const root = path.resolve(__dirname, "../..");
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), "metis-test-"));
  t.after(() => fs.rmSync(ext, { recursive: true, force: true }));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json")));
  const [script] = manifest.content_scripts;
  for (const file of [...script.js, ...script.css, "icons", "popup.html", "popup.js", "popup.css", "background.js"]) {
    fs.cpSync(path.join(root, file), path.join(ext, file), { recursive: true });
  }
  // Simulate a tab that was already open when the extension was installed.
  script.matches = ["https://www.linkedin.com/never/*"];
  fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await worker.evaluate(() => chrome.storage.local.set({ selected: ["Hawabaaji", "Job openings"], images: false }));
    const page = context.pages()[0];
    await page.route("https://www.linkedin.com/**", route => route.fulfill({
      contentType: "text/html",
      body: `<main><div data-testid="mainFeed" role="list">
        <div role="listitem"><div data-testid="expandable-text-box">Comment YES for my playbook</div></div>
        <div role="listitem"><div data-testid="expandable-text-box">New release</div>
          <div class="comments-comment-item"><div data-testid="expandable-text-box">Apply now</div></div>
        </div>
        <div role="listitem"><button aria-label="Open control menu for post"></button>
          <p>We are hiring developers. Apply now.</p></div>
        </div></main>`,
    }));
    await page.goto("https://www.linkedin.com/feed/foryou/");
    assert.equal(await page.locator(".metis-row").count(), 0);
    const tab = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    const popup = await context.newPage();
    // Headless Chromium displays the popup in its own tab. Preserve the target tab.
    await popup.addInitScript(id => { chrome.tabs.query = async () => [{ id }]; }, tab);
    await popup.goto("chrome-extension://" + new URL(worker.url()).host + "/popup.html");
    await popup.getByText(/3 posts checked · 2 hidden/).waitFor({ timeout: 6000 });
    // Race a second injection against an already connected tab.
    const cdp = await context.newCDPSession(page);
    const exceptions = [];
    cdp.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
      exceptions.push(exceptionDetails.exception?.description || exceptionDetails.text);
    });
    await cdp.send("Runtime.enable");
    await worker.evaluate(async tabId => {
      const files = chrome.runtime.getManifest().content_scripts[0].js;
      await chrome.scripting.executeScript({ target: { tabId }, files });
    }, tab);
    await popup.locator("#highlight").click();
    await page.locator(".metis-highlight").first().waitFor();
    assert.deepEqual(exceptions, []);
    assert.equal(await page.locator(".metis-highlight").count(), 3);
    assert.equal(await page.locator(".metis-row").count(), 2);
    assert.equal(await page.getByText("New release").isVisible(), true);

    // LinkedIn switches views with history navigation, without reloading Metis.
    const navigate = url => page.evaluate(path => history.pushState({}, "", path), url);
    await navigate("/feed/update/urn:li:activity:123");
    await page.locator(".metis-row").first().waitFor({ state: "detached", timeout: 3000 });
    for (const route of ["/feed/network/", "/feed", "/feed/following", "/feed/foryou/?trk=home"]) {
      await navigate(route);
      await page.locator(".metis-row").nth(1).waitFor({ timeout: 3000 });
      await navigate("/in/example/");
      await page.locator(".metis-row").first().waitFor({ state: "detached", timeout: 3000 });
    }

    await worker.evaluate(() => chrome.storage.local.set({ selected: ["Marketing", "Sales"] }));
    await navigate("/feed/foryou/");
    await page.evaluate(() => document.querySelector("main").insertAdjacentHTML("beforeend",
      '<article><span>Promoted</span><a>iPhone 18 Pro | Pro further</a><button>Learn more</button></article>' +
      '<article><div data-testid="expandable-text-box">A helpful tutorial</div><button>Learn more</button></article>'));
    await page.getByText("Metis · Hidden for Marketing").waitFor({ timeout: 3000 });
    assert.equal(await page.locator(".metis-row").count(), 1);
    await page.getByRole("button", { name: "Show post" }).click();
    assert.equal(await page.getByText("iPhone 18 Pro | Pro further").isVisible(), true);
  } finally {
    await context.close();
  }
});
