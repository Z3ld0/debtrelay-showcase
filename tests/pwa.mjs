import assert from "node:assert/strict";
import { chromium, webkit, devices } from "playwright";

const APP_URL = new URL(
  process.env.APP_URL || "http://127.0.0.1:4173/herramientas/debtrelay/",
);
const BASE_PATH = APP_URL.pathname.endsWith("/") ? APP_URL.pathname : `${APP_URL.pathname}/`;
const EXPECTED = [
  {
    file: "manifest.en-CA.webmanifest",
    locale: "en-CA",
    description: "Debt payoff simulator",
  },
  {
    file: "manifest.es-MX.webmanifest",
    locale: "es-MX",
    description: "Simulador para liquidar deudas",
  },
  {
    file: "manifest.fr-CA.webmanifest",
    locale: "fr-CA",
    description: "Simulateur de remboursement des dettes",
  },
];

function assertSecureInstallOrigin(url) {
  const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  assert.ok(
    url.protocol === "https:" || (url.protocol === "http:" && localHosts.has(url.hostname)),
    `PWA preview must use HTTPS or localhost. Received ${url.origin}`,
  );
}

function pathUrl(path) {
  return new URL(path, APP_URL.origin).href;
}

async function fetchJson(request, url) {
  const response = await request.get(url);
  assert.equal(response.status(), 200, `Expected 200 for ${url}`);
  return response.json();
}

async function checkStaticContract(page, request) {
  const templateUrl = pathUrl(`${BASE_PATH}manifest.webmanifest`);
  const defaultManifest = await fetchJson(request, templateUrl);
  const manifests = [defaultManifest];
  const ids = new Set([defaultManifest.id]);

  assert.equal(defaultManifest.name, "DebtRelay");
  assert.equal(defaultManifest.short_name, "DebtRelay");
  assert.equal(defaultManifest.description, "Debt payoff simulator");
  assert.equal(defaultManifest.lang, "en-CA");
  assert.equal(defaultManifest.display, "standalone");
  assert.equal(new URL(defaultManifest.scope, templateUrl).pathname, BASE_PATH);
  assert.equal(new URL(defaultManifest.start_url, templateUrl).pathname, BASE_PATH);

  for (const expected of EXPECTED) {
    const url = pathUrl(`${BASE_PATH}${expected.file}`);
    const manifest = await fetchJson(request, url);
    manifests.push(manifest);
    ids.add(manifest.id);
    assert.equal(manifest.name, "DebtRelay", expected.locale);
    assert.equal(manifest.lang, expected.locale);
    assert.equal(manifest.description, expected.description);
    assert.equal(manifest.display, "standalone");
    assert.equal(new URL(manifest.scope, url).pathname, BASE_PATH);
    assert.equal(new URL(manifest.start_url, url).pathname, BASE_PATH);
  }

  assert.equal(ids.size, 1, "Manifest id must remain stable across locales");
  for (const manifest of manifests) {
    const icons = manifest.icons || [];
    assert.ok(icons.some((icon) => icon.sizes === "192x192" && icon.purpose === "any"));
    assert.ok(icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "any"));
    assert.ok(icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"));
    for (const icon of icons) {
      const iconUrl = new URL(icon.src, templateUrl).href;
      const response = await request.get(iconUrl);
      assert.equal(response.status(), 200, `Missing manifest icon ${iconUrl}`);
      const image = await response.body();
      assert.ok(image.length > 24, `Empty manifest icon ${iconUrl}`);
      assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(image.readUInt32BE(16), Number(icon.sizes.slice(0, 3)));
      assert.equal(image.readUInt32BE(20), Number(icon.sizes.slice(0, 3)));
    }
  }

  const markResponse = await request.get(pathUrl(`${BASE_PATH}mark.svg`));
  assert.equal(markResponse.status(), 200);
  const mark = await markResponse.text();
  assert.match(mark, /<svg\b[^>]*fill="none"/i, "Header mark must retain a transparent background");
  assert.match(mark, /stroke="#2878FF"/i);
  assert.match(mark, /stroke-width="6\.5"/i);
  assert.equal((mark.match(/<path\b/g) || []).length, 3);

  for (const [filename, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512], ["apple-touch-icon.png", 180]]) {
    const response = await request.get(pathUrl(`${BASE_PATH}${filename}`));
    assert.equal(response.status(), 200, `Missing ${filename}`);
    const image = await response.body();
    assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(image.readUInt32BE(16), size, `${filename} width`);
    assert.equal(image.readUInt32BE(20), size, `${filename} height`);
  }

  const links = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').evaluateAll((elements) =>
    elements.map((element) => ({ rel: element.rel, href: element.href })),
  );
  assert.ok(links.some((link) => link.rel === "icon" && new URL(link.href).pathname.endsWith("/mark.svg")));
  assert.ok(links.some((link) => link.rel === "apple-touch-icon" && new URL(link.href).pathname.endsWith("/apple-touch-icon.png")));
  const currentLocale = await page.locator('select[name="locale"]').inputValue();
  const currentManifest = EXPECTED.find((manifest) => manifest.locale === currentLocale);
  assert.ok(currentManifest, `Unsupported initial locale ${currentLocale}`);
  assert.ok(links.some((link) => link.rel === "manifest" && new URL(link.href).pathname.endsWith(`/${currentManifest.file}`)));

  return { manifests, stableId: defaultManifest.id };
}

async function inspectInstallability(page) {
  const session = await page.context().newCDPSession(page);
  const report = { manifest: "unavailable", installabilityErrors: "unavailable" };
  try {
    await session.send("Page.enable");
    const manifest = await session.send("Page.getAppManifest");
    report.manifest = {
      id: manifest.manifestId,
      errors: (manifest.errors || []).map((error) => error.message),
    };
    assert.equal(report.manifest.errors.length, 0, "Chromium reported manifest parse errors");
    try {
      const installability = await session.send("Page.getInstallabilityErrors");
      report.installabilityErrors = installability.installabilityErrors || installability.errors || [];
    } catch {
      // This CDP method is optional across Chromium protocol versions.
    }
  } finally {
    await session.detach();
  }
  return report;
}

async function sendServiceWorkerMessage(page, data) {
  return page.evaluate((message) => new Promise((resolve, reject) => {
    const worker = navigator.serviceWorker.controller;
    if (!worker) {
      reject(new Error("The page has no controlling service worker"));
      return;
    }
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      channel.port1.close();
      resolve(event.data);
    };
    channel.port1.onmessageerror = () => reject(new Error("Service worker message could not be decoded"));
    worker.postMessage(message, [channel.port2]);
  }), data);
}

async function cacheReport(page) {
  return page.evaluate(async () => {
    const keys = await caches.keys();
    const entries = [];
    for (const key of keys) {
      const cache = await caches.open(key);
      const requests = await cache.keys();
      for (const request of requests) {
        const response = await cache.match(request);
        entries.push({ key, url: request.url, type: response?.headers.get("content-type") || "" });
      }
    }
    return { keys, entries };
  });
}

// Simulate a standalone window using the platform's browser signal.
// A fresh, offline page must start at the manifest URL without form data.
async function checkStandaloneLaunch(context, ios) {
  const launch = await context.newPage();
  await launch.addInitScript((iPhone) => {
    if (iPhone) Object.defineProperty(navigator, 'standalone', {value: true});
    else {
      const match = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(display-mode: standalone)' ? match('all') : match(query);
    }
  }, ios);
  await launch.goto(APP_URL.href, {waitUntil: 'domcontentloaded'});
  await launch.getByTestId('install').waitFor();
  assert.equal(await launch.getByTestId('install').isDisabled(), true);
  assert.equal(await launch.locator('.drui-debt-row').count(), 3);
  await launch.locator('[aria-controls="drui-debts"]').click();
  assert.ok(await launch.locator('.drui-debt-row').first().isVisible());
  await launch.locator('[aria-controls="drui-settings"]').click();
  assert.ok(await launch.getByTestId('threshold').isVisible());
  await launch.close();
}

async function runAndroidChromium() {
  const browser = await chromium.launch();
  const device = devices["Pixel 7"] || devices["Pixel 5"] || devices["Pixel 2"];
  assert.ok(device, "Playwright must include an Android phone descriptor");
  const context = await browser.newContext({ ...device, serviceWorkers: "allow" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  try {
    const response = await page.goto(APP_URL.href, { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200);
    assertSecureInstallOrigin(APP_URL);
    assert.equal(await page.evaluate(() => window.isSecureContext), true);

    const staticContract = await checkStaticContract(page, context.request);
    const registration = await page.evaluate(async () => {
      const result = await navigator.serviceWorker.ready;
      return {
        scope: result.scope,
        scriptURL: result.active?.scriptURL || "",
      };
    });
    assert.equal(registration.scope, pathUrl(BASE_PATH));
    assert.equal(registration.scriptURL, pathUrl(`${BASE_PATH}sw.js`));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    const installability = await inspectInstallability(page);
    assert.ok(installability.manifest !== "unavailable", "Chromium CDP could not read the app manifest");
    if (Array.isArray(installability.installabilityErrors)) {
      assert.equal(installability.installabilityErrors.length, 0, `Chromium reports the app is not installable: ${JSON.stringify(installability.installabilityErrors)}`);
    }

    const localeSelect = page.locator('select[name="locale"]');
    await localeSelect.waitFor({ state: "visible" });
    for (const expected of EXPECTED) {
      await localeSelect.selectOption(expected.locale);
      await page.waitForFunction((filename) => {
        const link = document.querySelector('link[rel="manifest"]');
        return Boolean(link && new URL(link.href).pathname.endsWith(`/${filename}`));
      }, expected.file);
      const selected = await page.evaluate(async () => {
        const href = document.querySelector('link[rel="manifest"]').href;
        return { href, manifest: await fetch(href).then((response) => response.json()) };
      });
      assert.equal(selected.manifest.lang, expected.locale);
      assert.equal(selected.manifest.id, staticContract.stableId);
    }

    const installButton = page.locator('[data-testid="install"]');
    await installButton.click();
    const guide = page.locator('[data-testid="install-guide"][data-platform="other"]');
    await guide.waitFor({ state: "visible" });
    await page.keyboard.press("Escape");

    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperty(event, "prompt", {
        value: async () => { window.__debtRelayPromptCalls = (window.__debtRelayPromptCalls || 0) + 1; },
      });
      Object.defineProperty(event, "userChoice", {
        value: Promise.resolve({ outcome: "accepted", platform: "android" }),
      });
      window.dispatchEvent(event);
    });
    await installButton.waitFor({ state: "visible" });
    await installButton.click();
    await page.waitForFunction(() => window.__debtRelayPromptCalls === 1);

    const extra = page.locator('[data-testid="extra"]');
    await extra.fill("private-pwa-cache-sentinel-7e4d21");

    const token = `pwa-test-${crypto.randomUUID()}`;
    const updateState = { note: "private update state", token, nested: { active: true } };
    assert.equal(await sendServiceWorkerMessage(page, { type: "SKIP_WAITING", token, state: updateState }), true);
    assert.deepEqual(
      await sendServiceWorkerMessage(page, { type: "RESTORE", token }),
      updateState,
    );
    assert.equal(await sendServiceWorkerMessage(page, { type: "RESTORE", token }), null, "Update state must be consumed once");

    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator('select[name="locale"]').waitFor({ state: "visible" });
    for (const expected of EXPECTED) {
      await page.locator('select[name="locale"]').selectOption(expected.locale);
      await page.waitForFunction((filename) => {
        const link = document.querySelector('link[rel="manifest"]');
        return Boolean(link && new URL(link.href).pathname.endsWith(`/${filename}`));
      }, expected.file);
      const manifest = await page.evaluate(async () => {
        const href = document.querySelector('link[rel="manifest"]').href;
        const response = await fetch(href);
        if (!response.ok) throw new Error(`Offline manifest request failed with ${response.status}`);
        return response.json();
      });
      assert.equal(manifest.lang, expected.locale);
      assert.equal(manifest.id, staticContract.stableId);
    }

    await checkStandaloneLaunch(context, false);
    const arbitraryPath = `${BASE_PATH}not-a-real-route-${crypto.randomUUID()}`;
    const navigationResponse = await page.goto(pathUrl(arbitraryPath), { waitUntil: "domcontentloaded" });
    assert.equal(navigationResponse?.status(), 200, "Offline navigation should use the cached app shell");
    const cached = await cacheReport(page);
    assert.ok(cached.keys.every((key) => key.startsWith("debtrelay-")), "Service worker should use app-specific cache names");
    for (const entry of cached.entries) {
      const url = new URL(entry.url);
      assert.equal(url.origin, APP_URL.origin, "Cache must not include another origin");
      assert.ok(url.pathname.startsWith(BASE_PATH), `Cache entry escaped app scope: ${url.href}`);
      assert.equal(url.search, "", `Cache entry must be an exact URL: ${url.href}`);
      assert.match(entry.type, /^(text\/html|text\/css|text\/javascript|application\/javascript|application\/json|application\/manifest\+json|image\/|font\/|application\/wasm)/i, `Unexpected cached content type ${entry.type}`);
    }
    assert.ok(!cached.entries.some((entry) => entry.url.includes("not-a-real-route-")), "Arbitrary navigation URL must not be cached");
    const cachedText = await page.evaluate(async () => {
      const values = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) values.push(await (await cache.match(request)).text());
      }
      return values.join("\n");
    });
    assert.ok(!cachedText.includes("private-pwa-cache-sentinel-7e4d21"), "User input must never enter the PWA cache");
    assert.ok(!cachedText.includes(token), "One-use update token must never enter the PWA cache");
    assert.deepEqual(errors, [], `Page errors occurred: ${errors.join("; ")}`);

    process.stdout.write(`Chromium Android PWA checks passed. CDP installability: ${JSON.stringify(installability.installabilityErrors)}\n`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function runIphoneWebkit() {
  const browser = await webkit.launch();
  const device = devices["iPhone 13"] || devices["iPhone 14"] || devices["iPhone 12"];
  assert.ok(device, "Playwright must include an iPhone descriptor");
  const context = await browser.newContext({ ...device, serviceWorkers: "allow" });
  const page = await context.newPage();
  try {
    const response = await page.goto(APP_URL.href, { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200);
    assert.equal(await page.evaluate(() => window.isSecureContext), true);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; return true; });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const localeSelect = page.locator('select[name="locale"]');
    await localeSelect.waitFor({ state: "visible" });
    await page.locator('[data-testid="install"]').click();
    const iosGuide = page.locator('[data-testid="install-guide"][data-platform="ios"]');
    await iosGuide.waitFor({ state: "visible" });
    assert.ok((await iosGuide.innerText()).trim().length > 0, "iOS install guide must include user-facing instructions");

    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await localeSelect.waitFor({ state: "visible" });
    for (const expected of EXPECTED) {
      await localeSelect.selectOption(expected.locale);
      await page.waitForFunction((filename) => {
        const link = document.querySelector('link[rel="manifest"]');
        return Boolean(link && new URL(link.href).pathname.endsWith(`/${filename}`));
      }, expected.file);
      const manifest = await page.evaluate(async () => {
        const response = await fetch(document.querySelector('link[rel="manifest"]').href);
        if (!response.ok) throw new Error(`Offline manifest request failed with ${response.status}`);
        return response.json();
      });
      assert.equal(manifest.lang, expected.locale);
    }
    await checkStandaloneLaunch(context, true);
    process.stdout.write(`WebKit iPhone emulation passed (${device.defaultBrowserType || "webkit"}).\n`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function main() {
  assertSecureInstallOrigin(APP_URL);
  await runAndroidChromium();
  await runIphoneWebkit();
  process.stdout.write("PWA acceptance checks passed.\n");
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
