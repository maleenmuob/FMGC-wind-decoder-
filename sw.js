// Offline cache for the FMGC Wind Decoder.
// Must match APP_VERSION in version.js. Bump both for every change:
// a changed sw.js is what makes installed copies download the new version.
const VERSION = "v8.5";
const CACHE = `fmgc-wind-${VERSION}`;
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./decoder.js",
  "./pdf-lines.js",
  "./version.js",
  "./profile.js",
  "./profile-view.js",
  "./flight-info.js",
  "./manifest.webmanifest",
  "./vendor/pdfjs/pdf.min.mjs",
  "./vendor/pdfjs/pdf.worker.min.mjs",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

// Safari can refuse a cached match because of "Vary" headers, and the app can
// be opened with "?..." on the address: ignore both.
const MATCH = { ignoreSearch: true, ignoreVary: true };
const url = (path) => new URL(path, self.registration.scope).href;

/** Download any app file missing from the cache. Returns the files still missing. */
async function fillCache() {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const path of ASSETS) {
    if (await cache.match(url(path), MATCH)) continue;
    try {
      const res = await fetch(new Request(url(path), { cache: "reload" }));
      if (!res.ok) throw new Error(res.status);
      await cache.put(url(path), res);
    } catch {
      missing.push(path);
    }
  }
  return missing;
}

/** Files of this version not in the cache (nothing is downloaded). */
async function missingFiles() {
  const cache = await caches.open(CACHE);
  const out = [];
  for (const path of ASSETS) if (!(await cache.match(url(path), MATCH))) out.push(path);
  return out;
}

// Download the new version, then take over right away (no waiting for every
// tab to close), so the next open online shows the new version.
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((p) => new Request(url(p), { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fmgc-wind-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page asks "status" when it opens: repair the cache if online, then answer.
self.addEventListener("message", (e) => {
  if (!e.data || e.data.type !== "status" || !e.ports[0]) return;
  e.waitUntil((async () => {
    const missing = e.data.online ? await fillCache() : await missingFiles();
    e.ports[0].postMessage({ version: VERSION, missing });
  })());
});

/** Shown only if the app was never saved on this device and there is no internet. */
function offlinePage() {
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FMGC Wind Decoder</title><body style="font:17px -apple-system,system-ui,sans-serif;padding:32px;max-width:520px;margin:auto">
<h1 style="font-size:1.3rem">FMGC Wind Decoder is not saved on this device yet</h1>
<p>Open the app once with internet. It then saves itself and works offline.</p>
<p>Before a flight, check that the top of the app says <b>✓ Ready offline</b>.</p></body>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function fromCache(req) {
  const cache = await caches.open(CACHE);
  return (await cache.match(req, MATCH)) || (await caches.match(req, MATCH));
}

// Cache first; only same-origin GET requests are ever handled.
// Every request gets a response: never null.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Any page of the app: serve the saved app, whatever the exact address.
    e.respondWith((async () => {
      const shell = (await fromCache(url("./index.html"))) || (await fromCache(url("./")));
      if (shell) return shell;
      try { return await fetch(req); } catch { return offlinePage(); }
    })());
    return;
  }

  e.respondWith((async () => {
    const hit = await fromCache(req);
    if (hit) return hit;
    try { return await fetch(req); } catch { return Response.error(); }
  })());
});
