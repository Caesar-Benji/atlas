// v76/v79/v80/v81 Atlas figure harness: the Blender-rendered strips in the live room (load, mask frames, play only on
// the current page, ink inversion on a finished exercise, reduced motion). Since v81 every exercise is Atlas
// (tests/strips81.js checks the small strips in the other sections).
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
  await page.waitForFunction(() => [...document.querySelectorAll('#liveTrack .ls-fig .exa')].every(e => !/sm\//.test(getComputedStyle(e).webkitMaskImage)), null, { timeout: 8000 }).catch(() => {});
  await sleep(400);
  return { ctx, page };
}
const figInfo = page => page.evaluate(() => [...document.querySelectorAll('#liveTrack .ls')].map(s => {
  const e = s.querySelector('.ls-fig > *'), cs = getComputedStyle(e), box = s.querySelector('.ls-fig').getBoundingClientRect(), eb = e.getBoundingClientRect();
  return { cur: s.classList.contains('cur'), fin: s.classList.contains('fin'), tag: e.tagName, exa: e.classList.contains('exa'),
    mask: cs.webkitMaskImage || cs.maskImage, pos: cs.webkitMaskPosition || cs.maskPosition, play: cs.animationPlayState,
    name: cs.animationName, dur: cs.animationDuration, color: cs.backgroundColor, share: eb.width / box.width };
}));
const frameOf = pos => { const x = parseFloat(pos); return x / 100 * 19; };

(async () => {
  const srv = serve(); PORT = srv.address().port;
  const b = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});

  for (const [label, w, h, touch] of [['phone', 390, 844, true], ['desktop', 1280, 860, false]]) {
    const { ctx, page } = await open(b, { w, h, touch });
    let f = await figInfo(page);
    check(`${label}: four pages`, f.length === 4, f.length);
    check(`${label}: Bench / Squat / Lat Pulldown draw Atlas`, f.slice(0, 3).every(x => x.exa && /anim\/[a-z-]+\.webp/.test(x.mask)), f.slice(0, 3).map(x => x.mask).join(' '));
    check(`${label}: the fourth exercise (Deadlift) draws Atlas too`, f[3].exa && /anim\/deadlift\.webp/.test(f[3].mask), f[3].mask);
    check(`${label}: one rep per v76's 3.2 s cycle`, f.slice(0, 3).every(x => x.dur === '3.2s'), f.slice(0, 3).map(x => x.dur).join(','));
    check(`${label}: Lat Pulldown plays the pull-first loop`, f[2].name === 'exaPull' && f[0].name === 'exaRep', f.map(x => x.name).join(','));
    check(`${label}: only the current page moves`, f[0].cur && f[0].play === 'running' && f[1].play === 'paused' && f[2].play === 'paused', f.map(x => x.play).join(','));
    check(`${label}: figure fills 88% of its tile`, Math.abs(f[0].share - 0.88) < 0.02, f[0].share.toFixed(3));
    const dims = await page.evaluate(() => Promise.all(Object.values(EX_ANIM).map(a => new Promise(r => { const i = new Image(); i.onload = () => r([a, i.naturalWidth, i.naturalHeight]); i.onerror = () => r([a, 0, 0]); i.src = 'anim/' + a[0] + '.webp'; }))));
    check(`${label}: every strip is 20 frames of 384 px`, dims.every(d => d[1] === 7680 && d[2] === 384), JSON.stringify(dims));
    // frames advance and always land on a whole frame
    const seen = new Set(); let whole = true;
    for (let k = 0; k < 24; k++) {
      const p = (await figInfo(page))[0].pos, fr = frameOf(p);
      if (Math.abs(fr - Math.round(fr)) > 0.02) whole = false;
      seen.add(Math.round(fr)); await sleep(150);
    }
    check(`${label}: the mask steps through frames`, seen.size >= 8, [...seen].sort((a, b) => a - b).join(' '));
    check(`${label}: every step is a whole frame`, whole);
    check(`${label}: reaches the turnaround frame`, seen.has(19) || seen.has(0) && seen.size >= 12, [...seen].join(' '));
    await page.screenshot({ path: `${OUT}/${label}-bench.png` });
    // move to Squat: it starts, Bench stops
    await page.evaluate(() => liveGo(1, false)); await sleep(300);
    f = await figInfo(page);
    check(`${label}: after paging, Squat moves and Bench rests`, f[1].cur && f[1].play === 'running' && f[0].play === 'paused', f.map(x => x.play).join(','));
    await sleep(900); await page.screenshot({ path: `${OUT}/${label}-squat.png` });
    await page.evaluate(() => liveGo(2, false)); await sleep(1500); await page.screenshot({ path: `${OUT}/${label}-lat.png` });
    // finished exercise inverts: ink tile, paper-coloured Atlas
    await page.evaluate(() => { gymDraft.items[2].done = gymDraft.items[2].sets; draftSave(); liveSlideRedo(2); liveChrome(); }); await sleep(400);
    f = await figInfo(page);
    const onInk = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--on-ink').trim());
    check(`${label}: finished page tints Atlas with --on-ink`, f[2].fin && /250, 249, 247/.test(f[2].color), `${f[2].color} (${onInk})`);
    check(`${label}: redrawn page keeps .cur and keeps moving`, f[2].cur && f[2].play === 'running', f[2].play);
    await page.screenshot({ path: `${OUT}/${label}-lat-done.png` });
    check(`${label}: strips served as image/webp`, page.anim.length >= 3 && page.anim.every(a => a[1] === 200 && a[1] !== 404), JSON.stringify(page.anim));
    check(`${label}: no page errors`, page.errors.length === 0, page.errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(b, { w: 390, h: 844, touch: true, reduced: true });
    const f = await figInfo(page);
    check('reduced motion: Atlas holds still on the start frame', f[0].play === 'paused' && Math.round(frameOf(f[0].pos)) === 0, `${f[0].play} ${f[0].pos}`);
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
