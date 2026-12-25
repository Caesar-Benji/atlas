/* Atlas service worker (v86). One job: when the phone throws the page away mid-workout and there is no signal in the
   gym, opening Atlas again must still open Atlas. The page itself is always asked for from the network first, so a new
   version shows up as before; the saved copy is used only when the network fails or takes over 4 seconds.
   Supabase is never touched: no account data is stored here. */
const CACHE = 'atlas-1';
const LIBS = /^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for(const k of await caches.keys()) if(k.startsWith('atlas-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
const keep = async (key, res) => { if(res && (res.ok || res.type === 'opaque') && res.status !== 206){ const c = res.clone(); try{ await (await caches.open(CACHE)).put(key, c); }catch(e){} } return res; };
async function page(e){
  const key = new URL('./', self.registration.scope).href, net = fetch(e.request).then(r => keep(key, r));
  e.waitUntil(net.catch(() => {}));
  const saved = await caches.match(key);
  if(!saved) return net;
  return Promise.race([net.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 4000))]);
}
/* pinned library files never change: saved copy first */
const lib = async r => (await caches.match(r)) || keep(r, await fetch(r));
/* pictures and figures: saved copy at once, refreshed behind it */
async function asset(e){
  const saved = await caches.match(e.request), net = fetch(e.request).then(r => keep(e.request, r));
  if(!saved) return net;
  e.waitUntil(net.catch(() => {})); return saved;
}
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if(r.method !== 'GET' || r.headers.has('range') || /[?&]fixture=/.test(u.search)) return;
  if(r.mode === 'navigate'){ if(u.origin === location.origin) e.respondWith(page(e)); }
  else if(LIBS.test(u.href)) e.respondWith(lib(r));
  else if(u.origin === location.origin && /\.(png|jpg|webp|webmanifest)$/.test(u.pathname)) e.respondWith(asset(e));
});
