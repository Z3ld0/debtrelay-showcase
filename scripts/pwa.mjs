import { createHash } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASE = "/herramientas/debtrelay/";
const STATIC_EXTENSIONS = new Set([
  ".avif", ".css", ".gif", ".html", ".ico", ".jpeg", ".jpg", ".js",
  ".json", ".map", ".mjs", ".otf", ".png", ".svg", ".txt", ".wasm",
  ".webmanifest", ".webp", ".woff", ".woff2",
]);
const MANIFESTS = [
  ["manifest.webmanifest", "en-CA", "Debt payoff simulator"],
  ["manifest.en-CA.webmanifest", "en-CA", "Debt payoff simulator"],
  ["manifest.es-MX.webmanifest", "es-MX", "Simulador para liquidar deudas"],
  ["manifest.fr-CA.webmanifest", "fr-CA", "Simulateur de remboursement des dettes"],
];
const ICONS = ["mark.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"];

function parseBase(args) {
  const index = args.findIndex((arg) => arg === "--base" || arg.startsWith("--base="));
  if (index < 0) return process.env.DEBTRELAY_BASE || DEFAULT_BASE;
  const raw = args[index] === "--base" ? args[index + 1] : args[index].slice("--base=".length);
  if (!raw) throw new Error("Pass a root-relative path after --base, for example --base /tools/debtrelay/.");
  if (raw.includes("?") || raw.includes("#") || raw.includes("\\")) {
    throw new Error("--base must be a root-relative URL path without a query or fragment.");
  }
  let base = raw.startsWith("/") ? raw : `/${raw}`;
  if (base.split("/").some((part) => part === ".." || part === ".")) {
    throw new Error("--base cannot contain dot path segments.");
  }
  base = base.replace(/\/{2,}/g, "/");
  return base.endsWith("/") ? base : `${base}/`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function collectStaticFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectStaticFiles(fullPath));
    } else if (entry.isFile() && STATIC_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

async function loadSharp() {
  try {
    const module = await import("sharp");
    return module.default;
  } catch (error) {
    throw new Error(`Icon generation requires the sharp dependency. ${error.message}`, { cause: error });
  }
}

async function buildIcons() {
  const sharp = await loadSharp();
  const mark = (await readFile(join(ROOT, "public", "mark.svg"), "utf8"))
    .replace(/^\s*<\?xml[^>]*>\s*/i, "");
  const inner = mark.match(/<svg\b[^>]*>([\s\S]*)<\/svg>/i)?.[1];
  if (!inner) throw new Error("public/mark.svg must contain an SVG root element.");

  const renderIcon = async (size, logoSize, filename) => {
    const offset = (size - logoSize) / 2;
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<rect width="${size}" height="${size}" fill="#05070C"/>` +
      `<svg x="${offset}" y="${offset}" width="${logoSize}" height="${logoSize}" viewBox="0 0 64 64" fill="none">${inner}</svg>` +
      `</svg>`,
    );
    const target = join(ROOT, "public", filename);
    await sharp(svg).png().toFile(target);
  };

  await renderIcon(192, 160, "icon-192.png");
  await renderIcon(512, 420, "icon-512.png");
  await renderIcon(512, 330, "icon-maskable-512.png");
  await renderIcon(180, 150, "apple-touch-icon.png");
}

async function writeManifests(distDirectory, base) {
  for (const [filename, lang, description] of MANIFESTS) {
    const templatePath = join(ROOT, "public", filename);
    const manifest = JSON.parse(await readFile(templatePath, "utf8"));
    manifest.id = base;
    manifest.name = "DebtRelay";
    manifest.short_name = "DebtRelay";
    manifest.description = description;
    manifest.lang = lang;
    manifest.start_url = base;
    manifest.scope = base;
    manifest.display = "standalone";
    manifest.background_color = "#000000";
    manifest.theme_color = "#000000";
    manifest.icons = [
      { src: `${base}icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${base}icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${base}icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ];
    await writeFile(join(distDirectory, filename), `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

function makeServiceWorker({ base, buildId, cachePrefix, urls }) {
  return `// DebtRelay offline shell. Version ${buildId}.
const BUILD_ID = ${JSON.stringify(buildId)};
const BASE_PATH = ${JSON.stringify(base)};
const CACHE_PREFIX = ${JSON.stringify(cachePrefix)};
const CACHE_NAME = CACHE_PREFIX + BUILD_ID;
const ASSET_URLS = new Set(${JSON.stringify(urls)}.map((path) => new URL(path, self.location.origin).href));
const INDEX_URL = new URL("index.html", self.registration.scope).href;
const pendingStates = new Map();

self.addEventListener("message", (event) => {
  const message = event.data;
  const port = event.ports && event.ports[0];
  if (!message || !port || !event.source?.url || !event.source.url.startsWith(self.registration.scope)) return;

  if (message.type === "SKIP_WAITING") {
    event.waitUntil((async () => {
      if (typeof message.token !== "string" || !message.token || !message.state || typeof message.state !== "object") {
        port.postMessage(false);
        return;
      }
      pendingStates.set(message.token, message.state);
      await self.skipWaiting();
      port.postMessage(true);
    })());
    return;
  }

  if (message.type === "RESTORE") {
    event.waitUntil((async () => {
      const state = pendingStates.has(message.token) ? pendingStates.get(message.token) : null;
      pendingStates.delete(message.token);
      port.postMessage(state);
    })());
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...ASSET_URLS].map((url) => new Request(url, { cache: "reload" })));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const exactCachedPage = ASSET_URLS.has(request.url) ? await cache.match(request.url) : undefined;
      return exactCachedPage || (await cache.match(INDEX_URL)) || fetch(request);
    })());
    return;
  }

  if (ASSET_URLS.has(request.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request.url)) || fetch(request);
    })());
  }
});
`;
}

async function main() {
  const base = parseBase(process.argv.slice(2));
  const publicDirectory = join(ROOT, "public");
  const distDirectory = join(ROOT, "dist");
  const indexPath = join(distDirectory, "index.html");

  await readFile(indexPath);
  await buildIcons();
  await mkdir(distDirectory, { recursive: true });
  await writeManifests(distDirectory, base);

  for (const filename of ICONS) {
    const source = join(publicDirectory, filename);
    const target = join(distDirectory, filename);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
  }

  const files = (await collectStaticFiles(distDirectory))
    .filter((file) => relative(distDirectory, file).split(sep).join("/") !== "sw.js");
  const urls = files.map((file) => `${base}${relative(distDirectory, file).split(sep).join("/")}`);
  for (const required of ["index.html", ...MANIFESTS.map(([name]) => name), ...ICONS]) {
    if (!urls.includes(`${base}${required}`)) throw new Error(`Missing static PWA resource in dist: ${required}`);
  }

  const versionInput = await Promise.all(files.map(async (file) => {
    const path = relative(distDirectory, file).split(sep).join("/");
    const contentHash = sha256(await readFile(file));
    return `${path}\n${contentHash}`;
  }));
  const buildId = sha256(`${base}\n${versionInput.join("\n")}`).slice(0, 20);
  const cachePrefix = `debtrelay-${sha256(base).slice(0, 12)}-`;
  const worker = makeServiceWorker({ base, buildId, cachePrefix, urls });
  await writeFile(join(distDirectory, "sw.js"), worker);

  process.stdout.write(`PWA assets written for ${base} (service worker ${buildId}).\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
