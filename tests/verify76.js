// v76/v79/v80/v81 Atlas figure harness: the Blender-rendered strips in the live room (load, mask frames, play only on
// the current page, ink inversion on a finished exercise, reduced motion). Since v81 every exercise is Atlas
// (tests/strips81.js checks the small strips in the other sections).
// v93: the live tile plays a drawn loop on a canvas (anim/hd/<slug>.bin): frames advance, one page moves, a finished one inverts.
// run: NODE_PATH=$(npm root -g) node tests/verify76.js [outdir]   (CHROME=1 uses the installed Chrome)
const { chromium, serve, stub, killIntro } = require('./base');
const fs = require('fs');
const OUT = process.argv[2] || '/tmp/atlas-v76-shots'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0, n = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? '  — ' + extra : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let PORT;

async function open(b, { w, h, touch, reduced = false }) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  page.errors = []; page.anim = [];
  page.on('pageerror', e => page.errors.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load|ERR_/.test(m.text())) page.errors.push(m.text()); });
  page.on('response', r => { if (/\/anim\//.test(r.url())) page.anim.push([r.url().split('/anim/')[1], r.status(), r.headers()['content-type']]); });
  await stub(page);
  await page.goto(`http://127.0.0.1:${PORT}/index.html?fixture=demo#gym`, { waitUntil: 'load' });
  await sleep(1100); await killIntro(page); await sleep(300);
  await page.evaluate(() => { const f = document.querySelector('[aria-label="Fixture"]'); if (f) f.style.display = 'none'; });
  // a session holding the three v80 lifts and one of the v81 ones
  await page.evaluate(() => startKind('A')); await sleep(500);
  await page.click('#pickGo'); await sleep(700);
  await page.evaluate(() => {
    const mk = ex => ({ ex, sets: 3, reps: 8, kg: 60, done: 0 });
    gymDraft.items = [gymDraft.items.find(i => i.ex === 'Bench Press') || mk('Bench Press'), mk('Squat'), mk('Lat Pulldown'), mk('Deadlift')];
    _liveAt = 0; gymDraft.at = 0; draftSave(); liveRender();
  });
  // v82 loads the engraved strips a page at a time: wait for them, not for a fixed moment
  await page.waitForFunction(() => [...document.querySelectorAll('#liveTrack .ls-fig .exa')].every(e => e._hd && e._hd.k >= 0), null, { timeout: 15000 }).catch(() => {});
  await sleep(400);
  return { ctx, page };
}
const figInfo = page => page.evaluate(async () => {
  const T = [...document.querySelectorAll('#liveTrack .ls')], k = () => T.map(s => { const e = s.querySelector('.ls-fig > *'); return e._hd ? e._hd.k : -1; }), a = k(), seen = T.map(() => new Set());
  for (let i = 0; i < 16; i++) { await new Promise(r => setTimeout(r, 60)); k().forEach((x, j) => seen[j].add(x)); }
  return T.map((s, j) => { const e = s.querySelector('.ls-fig > *'), box = s.querySelector('.ls-fig').getBoundingClientRect(), eb = e.getBoundingClientRect(), L = _exaHD.get(e.dataset.hd);
    let col = ''; const c = e.querySelector('canvas'); if (c) { const d = c.getContext('2d').getImageData(0, 0, 512, 512).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 230) { col = [d[i], d[i + 1], d[i + 2]].join(', '); break; } }
    return { cur: s.classList.contains('cur'), fin: s.classList.contains('fin'), exa: e.classList.contains('exa-hd'), file: e.dataset.hd || '', k: a[j], moves: seen[j].size > 3, n: L && L.n, ms: L && L.ms, color: col, share: eb.width / box.width }; });
});

(async () => {
  const srv = serve(); PORT = srv.address().port;
  const b = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});

  for (const [label, w, h, touch] of [['phone', 390, 844, true], ['desktop', 1280, 860, false]]) {
    const { ctx, page } = await open(b, { w, h, touch });
    let f = await figInfo(page);
    check(`${label}: four pages`, f.length === 4, f.length);
    check(`${label}: every page plays its own drawn loop`, f.map(x => x.exa && x.file).join() === ['bench-press', 'squat', 'lat-pulldown', 'deadlift'].map(s => `anim/hd/${s}.bin`).join(), f.map(x => x.file).join(' '));
    check(`${label}: a rep takes 3 to 4 seconds`, f.every(x => x.ms >= 3000 && x.ms <= 4200), f.map(x => x.ms).join(','));
    check(`${label}: only the current page moves`, f[0].cur && f[0].moves && !f.slice(1).some(x => x.moves), f.map(x => x.moves).join(','));
    check(`${label}: figure fills 92% of its tile`, Math.abs(f[0].share - 0.92) < 0.02, f[0].share.toFixed(3));
    const seen = new Set(); for (let k = 0; k < 90; k++) { seen.add(await page.evaluate(() => document.querySelector('.ls.cur .ls-fig .exa')._hd.k)); await sleep(40); }
    check(`${label}: the whole rep is shown`, seen.size >= f[0].n * .8, `${seen.size} of ${f[0].n} frames`);
    await page.screenshot({ path: `${OUT}/${label}-bench.png` });
    // move to Squat: it starts, Bench stops
    await page.evaluate(() => liveGo(1, false)); await sleep(300);
    f = await figInfo(page);
    check(`${label}: after paging, Squat moves and Bench rests`, f[1].cur && f[1].moves && !f[0].moves, f.map(x => x.moves).join(','));
    await sleep(900); await page.screenshot({ path: `${OUT}/${label}-squat.png` });
    await page.evaluate(() => liveGo(2, false)); await sleep(1500); await page.screenshot({ path: `${OUT}/${label}-lat.png` });
    // finished exercise inverts: ink tile, paper-coloured Atlas
    await page.evaluate(() => { gymDraft.items[2].done = gymDraft.items[2].sets; draftSave(); liveSlideRedo(2); liveChrome(); }); await sleep(400);
    f = await figInfo(page);
    const onInk = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--on-ink').trim());
    check(`${label}: finished page tints Atlas with --on-ink`, f[2].fin && /250, 249, 247/.test(f[2].color), `${f[2].color} (${onInk})`);
    check(`${label}: redrawn page keeps .cur and keeps moving`, f[2].cur && f[2].moves, String(f[2].moves));
    await page.screenshot({ path: `${OUT}/${label}-lat-done.png` });
    check(`${label}: figures served`, page.anim.length >= 3 && page.anim.every(a => a[1] === 200 && a[1] !== 404), JSON.stringify(page.anim));
    check(`${label}: no page errors`, page.errors.length === 0, page.errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(b, { w: 390, h: 844, touch: true, reduced: true });
    const f = await figInfo(page);
    check('reduced motion: Atlas holds still on the start frame', f[0].exa && !f[0].moves && f[0].k === 0, `frame ${f[0].k}`);
    await ctx.close();
  }
  {
    // the fallback tile on very short phones (84 px) still holds the figure
    const { ctx, page } = await open(b, { w: 320, h: 568, touch: true });
    const f = await figInfo(page);
    const tile = await page.evaluate(() => document.querySelector('.ls.cur .ls-fig').getBoundingClientRect().width);
    check('320 px: tile and figure present', f[0].exa && tile > 60, `tile ${tile}`);
    await page.screenshot({ path: `${OUT}/small-bench.png` });
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
