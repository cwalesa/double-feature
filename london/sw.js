// Keeps the London trip app working without a signal.
// The page: newest version when there's a connection, saved copy when there isn't.
// Your plan and bookings are not stored here. The page keeps those itself.
const APP = 'london-app-v1', PHOTOS = 'london-photos-v1', MAPS = 'london-maps-v1', MAX_PHOTOS = 160;
const PAGE = './', PASS = 'pass.bin'; // the reservations, locked. The app has to be given the code
const MAP_FILES = ['map/maplibre-gl.css', 'map/maplibre-gl.js', 'map/leaflet-maplibre-gl.js']; // draws the maps saved on this phone
const FONTS = 'https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&family=Hammersmith+One&display=swap';
const FILES = [PAGE, 'icon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', FONTS, ...MAP_FILES];
const FILE_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const PHOTO_HOST = 'upload.wikimedia.org', PLAIN_HOST = 's0.geograph.org.uk'; // the second one only hands out plain copies

const get = u => fetch(u, { mode: 'cors', credentials: 'omit' });
async function save(name, u) {
  const c = await caches.open(name);
  if (await c.match(u)) return;
  const plain = new URL(u, location.href).hostname === PLAIN_HOST, r = plain ? await fetch(u, { mode: 'no-cors', credentials: 'omit' }) : await get(u);
  if (r.ok || (plain && r.type === 'opaque')) await c.put(u, r);
}
// the font list names the font files; keep the ones for English
async function saveFonts() {
  const hit = await (await caches.open(APP)).match(FONTS);
  if (!hit) return;
  const css = await hit.text(), latin = css.split('/*').filter(p => p.startsWith(' latin */')).join('') || css;
  await Promise.allSettled([...latin.matchAll(/url\(([^)]+)\)/g)].map(m => save(APP, m[1].replace(/["']/g, ''))));
}
async function trim() {
  const c = await caches.open(PHOTOS), k = await c.keys();
  for (const r of k.slice(0, Math.max(0, k.length - MAX_PHOTOS))) await c.delete(r);
}

self.addEventListener('install', e => {
  self.skipWaiting();
  // the page itself has to save; the rest is saved if it can be
  e.waitUntil(caches.open(APP).then(c => c.add(new Request(PAGE, { cache: 'reload' })).then(() => c.add(new Request(PASS, { cache: 'reload' })).catch(() => {})))
    .then(() => Promise.allSettled(FILES.slice(1).map(u => save(APP, u)))).then(saveFonts));
});
self.addEventListener('activate', e => {
  // only clean up this app's own old copies; other apps share this address
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('london-') && n !== APP && n !== PHOTOS && n !== MAPS).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  // sent by the page: photos for anything hearted or planned. Also retries any file that didn't save the first time.
  const photos = (e.data && e.data.photos) || [];
  e.waitUntil(Promise.allSettled([...FILES.slice(1).map(u => save(APP, u)), ...photos.map(u => save(PHOTOS, u))]).then(saveFonts).then(trim));
});

async function page(req, as = PAGE) {
  const c = await caches.open(APP);
  const fresh = fetch(req).then(r => { if (r.ok) c.put(as, r.clone()); return r; });
  fresh.catch(() => {});
  const slow = new Promise(ok => setTimeout(ok, 3500));
  try { const r = await Promise.race([fresh, slow]); if (r && r.ok) return r; } catch (err) {}
  return (await c.match(as)) || fresh;
}
async function saved(name, req) {
  const c = await caches.open(name), hit = await c.match(req.url);
  if (hit) return hit;
  try {
    const r = await get(req.url);
    if (r.ok) { c.put(req.url, r.clone()); }
    return r;
  } catch (err) { return fetch(req); }
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (req.mode === 'navigate') { if (u.origin === location.origin) e.respondWith(page(req)); }
  else if (u.origin === location.origin && u.pathname.endsWith('/pass.bin')) e.respondWith(page(req, PASS));
  else if (u.origin === location.origin && u.pathname.includes('/map/')) e.respondWith(saved(APP, req));
  else if (FILE_HOSTS.includes(u.hostname)) e.respondWith(saved(APP, req));
  else if (u.hostname === PHOTO_HOST) e.respondWith(saved(PHOTOS, req));
  else if (u.hostname === PLAIN_HOST) e.respondWith(caches.open(PHOTOS).then(c => c.match(req.url)).then(h => h || fetch(req)));
  else if (u.origin === location.origin && u.pathname.endsWith('/icon.png')) e.respondWith(caches.match('icon.png').then(h => h || fetch(req)));
});
