// v82: strips load in the order you see them. On a throttled phone link (5 Mbit/s, 100 ms; CDP, so Chromium only):
// the picker asks first for the rows on screen, then trickles in the rest; no figure is ever an ink square while it
// waits; a hidden screen loads nothing until it opens; the live room shows every tile at once on its small strip,
// fetches the current page's engraved strip first, then the others by distance, and swaps each in; nothing is
// downloaded twice (the preloader and the mask share one cors request); a failed strip keeps the small one and is
// not hammered; a page redrawn after loading gets the engraved strip straight away; a finished page still inverts.
// v93: the engraved strip is now a drawn loop, anim/hd/<slug>.bin, played on a canvas (tests/loops93.js plays it).
// run: NODE_PATH=$(npm root -g) node tests/load82.js   (CHROME=1: installed Chrome; BROWSER=webkit: Safari's engine,
// unthrottled — CDP is Chromium-only — so the 'rows on screen first' timing check is skipped there)
const { chromium, serve, stub, killIntro } = require('./base');
(async () => {
  const WK = process.env.BROWSER === 'webkit';
  const srv = serve(), port = srv.address().port, b = WK ? await require('playwright').webkit.launch() : await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
  console.log(WK ? 'WebKit ' + b.version() : 'Chromium ' + b.version());
  let fails = 0, n = 0; const check = (name, ok, x = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${x !== '' ? '  — ' + x : ''}`); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  let reqs = []; page.on('request', r => { if (/\/anim\//.test(r.url())) reqs.push({ u: r.url().split('/anim/')[1], t: Date.now() }); });
  await stub(page);
  let failBig = null;   // a slug whose engraved strip the network refuses
  await page.route(/\/anim\/hd\/[a-z-]+\.bin/, r => failBig && r.request().url().endsWith('/anim/hd/' + failBig + '.bin') ? r.abort() : r.continue());
  await page.goto(`http://127.0.0.1:${port}/index.html?fixture=demo#gym`, { waitUntil: 'load' }); await sleep(1100); await killIntro(page);
  await page.evaluate(() => { const f = document.querySelector('[aria-label="Fixture"]'); if (f) f.style.display = 'none'; });
  await sleep(600);
  if (!WK) { const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 625 * 1024, uploadThroughput: 128 * 1024 }); }

  // a hidden screen loads nothing until it opens
  reqs = [];
  let r = await page.evaluate(() => ({ prs: document.querySelectorAll('#liftList .exa').length, waiting: document.querySelectorAll('#liftList .exa[data-m]').length }));
  await sleep(1200);
  check('Lifts screen (hidden): its figures wait', r.prs > 0 && r.waiting === r.prs && reqs.length === 0, `${r.waiting}/${r.prs} waiting, ${reqs.length} requests`);
  await page.evaluate(() => paneShow('gym', 'lifts')); await sleep(2500);
  r = await page.evaluate(() => [...document.querySelectorAll('#liftList .exa')].filter(e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }).map(e => !!(e.style.maskImage || e.style.webkitMaskImage)));
  check('Lifts screen opened: the figures on screen load', r.length > 0 && r.every(Boolean), `${r.filter(Boolean).length}/${r.length}`);
  await page.evaluate(() => paneShow('gym', 'train')); await sleep(300);

  // picker: the rows on screen first, the rest trickle in
  reqs = []; const t0 = Date.now();
  await page.evaluate(() => startFree()); await sleep(450);
  const early = reqs.length;
  r = await page.evaluate(() => {
    const all = [...document.querySelectorAll('#pickBody .exa')], vis = all.filter(e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; });
    const ink = all.filter(e => !(e.style.maskImage || e.style.webkitMaskImage) && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)');
    return { all: all.length, vis: vis.length, ink: ink.length };
  });
  if (!WK) check(`picker: asks for the rows on screen first (${early} requests in 0.45 s for ${r.vis} visible of ${r.all})`, early > 0 && early <= r.vis + 4 && r.all >= 49, String(early));
  check('picker: a figure waiting for its strip is empty, never an ink square', r.ink === 0, `${r.ink} painted solid`);
  for (let i = 0; i < 80; i++) { if (await page.evaluate(() => !document.querySelector('#pickBody .exa[data-m]'))) break; await sleep(250); }
  r = await page.evaluate(() => ({ left: document.querySelectorAll('#pickBody .exa[data-m]').length, none: document.querySelectorAll('#pickBody .exa.exa-none').length }));
  check('picker: the rows below the fold trickle in too', r.left === 0 && r.none === 0, `${r.left} waiting after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const dupSm = Object.entries(reqs.reduce((a, x) => (a[x.u] = (a[x.u] || 0) + 1, a), {})).filter(([, k]) => k > 1);
  check('picker: every strip downloaded once', dupSm.length === 0, dupSm.map(d => d.join('×')).join(' '));

  // live room: every tile shows its small strip at once; the current page's engraved strip comes first
  await page.click('#pickGo').catch(() => {}); await sleep(400);
  reqs = [];
  const names = ['Bench Press', 'Incline Bench Press', 'Overhead Press', 'Lateral Raise', 'Triceps Pushdown', 'Cable Fly'];
  const live = await page.evaluate(names => {
    const mk = ex => ({ ex, sets: 3, reps: 8, kg: 40, done: 0 });
    gymDraft.items = names.map(mk); gymDraft.items[3].done = 3;   // Lateral Raise finished: its tile inverts
    gymDraft.started = gymDraft.started || Date.now(); _liveAt = 2; gymDraft.at = 2; draftSave();
    closeSheet(); liveOpen(); liveRender(); liveChrome();
    return [...document.querySelectorAll('#liveTrack .ls-fig .exa')].map(e => ({ m: (e.style.maskImage || '').replace(/.*anim\//, '').replace(/\.webp.*/, ''), none: e.classList.contains('exa-none'), want: e.dataset.m || '' }));
  }, names);
  check('live: every tile draws at once on its small strip', live.length === 6 && live.every(x => x.m.startsWith('sm/') && !x.none), live.map(x => x.m).join(','));
  check('live: each tile is waiting for its engraved strip', live.every((x, i) => x.want === 'anim/hd/' + x.m.slice(3) + '.bin'), live.map(x => x.want).join(','));
  const fin = await page.evaluate(() => getComputedStyle(document.querySelector('#ls3 .ls-fig .exa')).backgroundColor);
  check('live: a finished page inverts while on the small strip', /250, 249, 247/.test(fin), fin);
  for (let i = 0; i < 60; i++) { if (await page.evaluate(() => document.querySelector('#ls2 .ls-fig .exa').classList.contains('exa-hd'))) break; await sleep(100); }
  const order = reqs.filter(x => !x.u.startsWith('sm/')).map(x => x.u.replace('hd/', '').replace('.bin', ''));
  check('live: the current page\'s engraved strip is fetched first', order[0] === 'overhead-press', order.join(' '));
  const cur = await page.evaluate(() => { const e = document.querySelector('#ls2 .ls-fig .exa'); return e.classList.contains('exa-hd') ? e.dataset.hd.replace(/.*hd\/|\.bin/g, '') : 'small'; });
  check('live: the current tile swaps to the engraved strip', cur === 'overhead-press', cur);
  for (let i = 0; i < 80; i++) { if (await page.evaluate(() => !document.querySelector('#liveTrack .exa[data-m]'))) break; await sleep(250); }
  await sleep(600); const all = await page.evaluate(() => [...document.querySelectorAll('#liveTrack .ls-fig .exa')].map(e => e.classList.contains('exa-hd')));
  check('live: every other page follows', all.every(Boolean), all.join(','));
  const big = reqs.filter(x => !x.u.startsWith('sm/')).map(x => x.u.replace('hd/', '').replace('.bin', ''));
  const dist = big.map(u => Math.abs(names.map(s => s.toLowerCase().replace(/ /g, '-')).indexOf(u) - 2));
  check('live: the others come in by distance from the current page', dist.every((d, i) => i === 0 || d >= dist[i - 1]), big.join(' ') + ' → ' + dist.join(','));
  const dupBig = Object.entries(big.reduce((a, u) => (a[u] = (a[u] || 0) + 1, a), {})).filter(([, k]) => k > 1);
  check('live: every engraved strip downloaded once', dupBig.length === 0, dupBig.map(d => d.join('×')).join(' '));
const before = reqs.length;
  r = await page.evaluate(async () => { liveSlideRedo(2); await new Promise(r => setTimeout(r, 350)); const e = document.querySelector('#ls2 .ls-fig .exa'); return [e.dataset.m || '', e.classList.contains('exa-hd')]; });
  check('live: a page redrawn after loading gets its loop back at once, without a download', r[0] === '' && r[1] && reqs.length === before, JSON.stringify(r));

  // a strip the network refuses: the small one stays, and it is not asked for again and again
  failBig = 'dips'; reqs = [];
  await page.evaluate(() => { gymDraft.items.push({ ex: 'Dips', sets: 3, reps: 8, kg: 0, done: 0 }); draftSave(); liveRender(); liveGo(gymDraft.items.length - 1); });
  await sleep(4000);
  r = await page.evaluate(() => { const e = document.querySelector('#liveTrack .ls.cur .ls-fig .exa'); return { m: (e.style.maskImage || '').replace(/.*anim\//, '').replace(/\.webp.*/, ''), none: e.classList.contains('exa-none') }; });
  const tries = reqs.filter(x => x.u === 'hd/dips.bin').length;
  check('failed strip: the tile keeps its small strip', r.m === 'sm/dips' && !r.none, JSON.stringify(r));
  check('failed strip: asked for once, not hammered', tries >= 1 && tries <= 2, `${tries} requests in 4 s`);
  check('no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close(); await b.close(); srv.close();
  console.log(`\n${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
