const BASE_URL = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

const MANIFESTS: Record<string, string> = {
  "en-ca": "manifest.en-CA.webmanifest",
  "es-mx": "manifest.es-MX.webmanifest",
  "fr-ca": "manifest.fr-CA.webmanifest",
};
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

let activeRegistration: ServiceWorkerRegistration | undefined;
let updateCallback: ((worker: ServiceWorker) => void) | undefined;
let lastNotifiedWorker: ServiceWorker | undefined;
let updateListenersInstalled = false;

function notifyWaitingWorker(): void {
  const waiting = activeRegistration?.waiting;
  if (!waiting || !activeRegistration?.active || waiting === lastNotifiedWorker) return;
  lastNotifiedWorker = waiting;
  updateCallback?.(waiting);
}

function recheckForUpdate(): void {
  const registration = activeRegistration;
  if (!registration) return;
  notifyWaitingWorker();
  void registration.update().then(notifyWaitingWorker).catch(() => undefined);
}

function watchInstallingWorker(): void {
  const installing = activeRegistration?.installing;
  if (!installing) return;
  installing.addEventListener("statechange", () => {
    if (installing.state === "installed") notifyWaitingWorker();
  });
}

function installUpdateListeners(): void {
  if (updateListenersInstalled) return;
  updateListenersInstalled = true;
  navigator.serviceWorker.addEventListener("controllerchange", notifyWaitingWorker);
  activeRegistration?.addEventListener("updatefound", watchInstallingWorker);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") recheckForUpdate();
  });
  window.addEventListener("focus", recheckForUpdate);
  window.addEventListener("online", recheckForUpdate);
  window.setInterval(recheckForUpdate, UPDATE_CHECK_INTERVAL_MS);
}

export function setManifest(locale: string): void {
  const filename = MANIFESTS[locale.trim().toLowerCase()] ?? "manifest.webmanifest";
  let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');

  if (!link) {
    link = document.createElement("link");
    link.rel = "manifest";
    document.head.append(link);
  }

  link.href = `${BASE_URL}${filename}`;
}

export async function registerPwa(onUpdate: (worker: ServiceWorker) => void): Promise<void> {
  if (!("serviceWorker" in navigator)) return;

  try {
    activeRegistration = await navigator.serviceWorker.register(`${BASE_URL}sw.js`, {
      scope: BASE_URL,
      updateViaCache: "none",
    });
    updateCallback = onUpdate;
    installUpdateListeners();
    watchInstallingWorker();
    notifyWaitingWorker();
  } catch (error) {
    console.warn("DebtRelay service worker registration failed.", error);
  }
}
