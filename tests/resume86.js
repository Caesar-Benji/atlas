// v86: leaving Atlas mid-workout and coming back — page thrown away, page asleep, no signal — and the 15 s / 10 s cues.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const { chromium, serve, stub, killIntro } = require('./base');
let fails = 0, n = 0;
const check = (name, ok, extra = '') => { n++; if(!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? '  — ' + extra : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const S = p => p.evaluate(() => ({ live: liveOpenNow(), view: _restView, rest: !!_rest, left: _rest ? restLeft() : null, intro: !!AI, t: (document.querySelector('.lrv.on .lrv-t b') || {}).textContent, what: (document.querySelector('.lrv.on .lrv-what') || {}).textContent, pill: !!document.querySelector('#sessMini:not([hidden])') }));
(async () => {
  const srv = serve(), port = srv.address().port, b = await chromium.launch(), base = `http://127.0.0.1:${port}/index.html?fixture=demo&keep=1`;
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await stub(p);
  const away = async ms => { await p.goto('about:blank'); await sleep(ms); };
  // the installed app always restarts at #home
  const back = async (hash = 'home') => { await p.goto(base + '#' + hash); await p.evaluate(() => document.querySelector('[aria-label="Fixture"]')?.remove()); };
  const edit = f => p.evaluate(f);
  const spy = () => p.evaluate(() => { window.__snd = []; const o = Snd.play; Snd.play = (k, a) => { __snd.push(k + (a ? ':' + a : '')); return o(k, a); }; });
  await back('gym'); await sleep(900); await killIntro(p);
  await edit(() => { localStorage.setItem('sb-test-auth-token', '1'); gymDraft = { ...newDraft(), kind: 'A', items: kindTemplate('A').items }; beginSession(); liveLog(0); }); await sleep(300);

  await away(2500); await back(); await sleep(150);
  let s = await S(p); check('page thrown away: the countdown is back at once, no intro', s.live && s.view === 'rest' && !s.intro && s.left >= 80 && s.left <= 88, JSON.stringify(s));
  check('page thrown away: it still says which set you did', /set 1 of/.test(s.what), s.what);
  await sleep(1500); s = await S(p); check('…and stays after sign-in and data arrive', s.live && s.view === 'rest' && !s.intro && await edit(() => window._curTab === 'gym'), JSON.stringify(s));

  await edit(() => { _rest.end = Date.now() + 1000; gymDraft.restEnd = _rest.end; draftSave(); }); await away(6500); await back(); await sleep(500);
  s = await S(p); check('rest ended while away: says how long ago', s.view === 'over' && /^\+0:0[5-9]$/.test(s.t), JSON.stringify(s));
  await p.screenshot({ path: '/tmp/atlas-over.png' }); await sleep(2100); check('…and keeps counting', (await S(p)).t > s.t, (await S(p)).t);
  await p.tap('.lrv-skip'); await sleep(400); check('…Start set goes on with the workout', await edit(() => liveOpenNow() && !_restView && !gymDraft.overAt));

  // asleep in memory: the clock jumps
  await spy(); await edit(() => { liveLog(0); _rest.end = Date.now() - 65000; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(100);
  s = await S(p); check('asleep: rest over a minute ago, no late chime', s.view === 'over' && /^\+1:0/.test(s.t) && !(await edit(() => __snd.includes('go'))), JSON.stringify(s));
  await edit(() => { restViewHide(); restStart(90); _restView = 'rest'; restPaint(); _rest.end = Date.now() + 40000; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(100);
  s = await S(p); check('asleep: rest still running shows the right time', s.view === 'rest' && s.left === 40 && s.t === '0:40', JSON.stringify(s));

  // cues, in real time
  await edit(() => { __snd.length = 0; _rest.end = Date.now() + 16500; _rest.seen = 0; restLoop(); }); await sleep(17200);
  check('cues: 15, 10, 3 · 2 · 1, end', (await edit(() => __snd.join())) === 'warn:15,warn:10,tick:3,tick:2,tick:1,go', await edit(() => __snd.join()));
  await edit(() => { restViewHide(); __snd.length = 0; restStart(15); }); await sleep(600); await edit(() => { _rest.end = Date.now() + 40000; restTick(); restAdjust(-15); restAdjust(-15); }); await sleep(600);
  check('cues: none for a 15 s rest starting or one shortened past it', (await edit(() => __snd.join())) === '', await edit(() => __snd.join()));

  // minimised on purpose stays minimised; signed out never shows the room
  await edit(() => liveClose(true)); await away(100); await back(); await sleep(900); s = await S(p); check('minimised on purpose: pill, not the room', !s.live && s.pill, JSON.stringify(s));
  await edit(() => { delete gymDraft.min; draftSave(); localStorage.removeItem('sb-test-auth-token'); }); await away(100); await p.goto(base + '&out=1#home'); await sleep(700);
  check('signed out: the login page, not the room', !(await S(p)).live && await p.locator('#authScreen').isVisible());
  check('no page errors', !errs.length, errs.join()); await ctx.close();

  // no signal at all: the real page (no fixture) through the service worker
  const c2 = await b.newContext(), q = await c2.newPage();
  await stub({ route: (a, f) => c2.route(a, async r => /supabase-js/.test(r.request().url()) ? r.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:()=>new Promise(()=>{})},from(){return new Proxy({}, {get:(t,k,o)=>k==="then"?undefined:()=>o})}})}' }) : f(r)) });
  await q.goto(`http://127.0.0.1:${port}/index.html`); await q.evaluate(() => navigator.serviceWorker.ready); await sleep(500); await q.reload(); await sleep(900);
  await q.evaluate(() => { localStorage.setItem('sb-test-auth-token', '1'); localStorage.setItem('atlas_gym_draft', JSON.stringify({ date: todayStr(), items: [{ ex: 'Bench Press', sets: 3, reps: 8, kg: 60, done: 1 }], started: Date.now() - 6e5, lastAt: Date.now(), restEnd: Date.now() + 60000, restTotal: 90, rest: 90 })); });
  srv.closeAllConnections(); srv.close(); await c2.unrouteAll(); await c2.setOffline(true); let opened = true; try{ await q.goto(`http://127.0.0.1:${port}/index.html#home`); await q.reload(); }catch(e){ opened = e.message.slice(0, 80); } await sleep(700);
  check('no signal: Atlas opens and the countdown is there', opened === true && await q.evaluate(() => typeof liveOpenNow === 'function' && liveOpenNow() && _restView === 'rest').catch(() => false), String(opened));
  await b.close(); console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
