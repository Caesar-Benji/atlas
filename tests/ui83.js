// v83: layout geometry, measured rather than eyeballed.
// Desktop home (800 → 1920 wide, plus a sweep of half-screen windows 780–1100 × 850–1100): no tile overlaps another
// tile or the greeting, everything stays inside the window, the greeting is on at most two lines and on one line at the
// common laptop and desktop sizes, no tile or label sits on the rifle's suppressor, nothing scrolls sideways.
// Phone (390 and 320 wide, fixtures demo / worst / empty): the home tiles are 3 a row; on every screen of every
// section the masthead actions share one row inside the screen with untruncated labels, section-header buttons and
// titles keep to one line, and nothing scrolls sideways.
// Google Fonts load when the network allows (the greeting is measured in Space Grotesk); otherwise it says so.
// run: NODE_PATH=$(npm root -g) node tests/ui83.js   (CHROME=1: installed Chrome; BROWSER=webkit: Safari's engine)
const { chromium, serve } = require('./base');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stubNoFonts = page => page.route(/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|picsum\.photos|unpkg\.com/, r => {
  const u = r.request().url();
  if (/supabase-js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient(){throw new Error("stub")}}' });
  if (/chart\.umd|chart\.js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: 'window.Chart=class{constructor(){} destroy(){} resize(){} update(){}}; Chart.defaults={font:{},plugins:{legend:{labels:{}}}};' });
  if (/pdf\.min/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: 'window.pdfjsLib={GlobalWorkerOptions:{}}' });
  return r.fulfill({ contentType: /\.js(\?|$)/.test(u) ? 'text/javascript' : 'text/css', body: '' });
});
const killIntro = page => page.evaluate(() => { const w = document.querySelector('.ai-skip'); if (w && w.parentElement) w.parentElement.remove(); if (window.AI) { try { cancelAnimationFrame(AI.raf); } catch (e) {} AI = null; } document.querySelector('[aria-label="Fixture"]')?.remove(); });

(async () => {
  const WK = process.env.BROWSER === 'webkit';
  const srv = serve(), port = srv.address().port;
  const b = WK ? await require('playwright').webkit.launch() : await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
  console.log(WK ? 'WebKit ' + b.version() : 'Chromium ' + b.version());
  let fails = 0, n = 0; const check = (name, ok, x = '') => { n++; if (!ok) fails++; if (!ok || process.env.V) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${x !== '' ? '  — ' + x : ''}`); };
  const open = async (w, h, phone, fixture, hash = '') => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone && !WK });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await stubNoFonts(page);
    await page.goto(`http://127.0.0.1:${port}/index.html?fixture=${fixture}${hash}`, { waitUntil: 'load' }); await sleep(1100); await killIntro(page);
    await page.evaluate(() => document.fonts.ready); await sleep(700);
    return { ctx, page, errs };
  };

  // ---------- desktop home ----------
  let fontsOk = true;
  const SWEEP = [780, 864, 960, 1100].flatMap(w => [850, 1000, 1100].map(h => [w, h]));
  // [width, height, touch, the greeting must be on one line]
  for (const [w, h, touch, one] of [[800, 800], [820, 1180, 1], [1024, 768, 0, 1], [1280, 800, 0, 1], [1366, 768, 0, 1], [1440, 900, 0, 1], [1920, 1080, 0, 1], ...SWEEP]) {
    const { ctx, page, errs } = await open(w, h, !!touch, 'demo');
    const r = await page.evaluate(() => {
      const R = e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const tiles = [...document.querySelectorAll('#hub .tile')].map(t => ({ n: t.dataset.tab, ...R(t) }));
      const hello = R(document.querySelector('.hub-hello')), g = document.getElementById('hubGreet');
      const lines = Math.round(g.getBoundingClientRect().height / parseFloat(getComputedStyle(g).lineHeight));
      const im = document.querySelector('.hub-figure img'), ib = im.getBoundingClientRect();
      // the suppressor, in fractions of the hero image (hero-atlas-hub.png, 756 × 1100): from the hand guard to the muzzle, ~25 px radius
      const seg = [[.81, .777], [.99, .886]].map(([x, y]) => [ib.left + x * ib.width, ib.top + y * ib.height]), rad = .033 * ib.width;
      const dist = (p, q) => { const dx = Math.max(q.l - p[0], 0, p[0] - q.r), dy = Math.max(q.t - p[1], 0, p[1] - q.b); return Math.hypot(dx, dy); };
      const onGun = tiles.map(t => { let m = 1e9; for (let i = 0; i <= 20; i++) { const k = i / 20; m = Math.min(m, dist([seg[0][0] + (seg[1][0] - seg[0][0]) * k, seg[0][1] + (seg[1][1] - seg[0][1]) * k], t)); } return { n: t.n, gap: Math.round(m - rad) }; });
      return { tiles, hello, lines, onGun, vw: innerWidth, sw: document.scrollingElement.scrollWidth, sg: document.fonts.check('700 40px "Space Grotesk"') };
    });
    fontsOk = fontsOk && r.sg;
    const boxes = [...r.tiles, { n: 'greeting', ...r.hello }], hits = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) hits.push(a.n + '×' + c.n);
    }
    const tag = `desktop ${w}×${h}${touch ? ' touch' : ''}:`;
    check(`${tag} no tile overlaps a tile or the greeting`, hits.length === 0, hits.join(' '));
    const out = boxes.filter(x => x.l < 0 || x.r > r.vw).map(x => `${x.n} ${Math.round(x.l)}–${Math.round(x.r)}`);
    check(`${tag} every tile and the greeting inside the window`, out.length === 0, out.join(', '));
    check(`${tag} the greeting on ${one ? 'one line' : 'at most two lines'}`, r.lines <= (one ? 1 : 2), r.lines + ' lines');
    const gun = r.onGun.filter(x => x.gap < 4);
    check(`${tag} no tile on the rifle`, gun.length === 0, gun.map(x => `${x.n} ${x.gap}px`).join(', '));
    check(`${tag} nothing scrolls sideways`, r.sw <= r.vw, `${r.sw} > ${r.vw}`);
    check(`${tag} no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
  console.log(fontsOk ? 'desktop home: measured in Space Grotesk' : 'desktop home: Space Grotesk did not load (offline?), measured in the fallback font');

  // ---------- phone ----------
  const SECS = ['schedule', 'gym', 'money', 'rent', 'goals', 'chores', 'house', 'wardrobe', 'deals'];
  for (const fixture of ['demo', 'worst', 'empty']) for (const [w, h] of [[390, 844], [320, 700]]) {
    const { ctx, page, errs } = await open(w, h, true, fixture);
    const tag = `phone ${w} ${fixture}:`;
    // rows: tops within 24 px of each other (the touch sway tilts the stage, so one row's tops differ by a few px)
    const rows = await page.evaluate(() => { const t = [...document.querySelectorAll('#hub .tile')].map(e => e.getBoundingClientRect().top).sort((a, b) => a - b); const r = []; t.forEach(y => { if (r.length && y - r[r.length - 1].y < 24) r[r.length - 1].k++; else r.push({ y, k: 1 }); }); return r.map(x => x.k); });
    check(`${tag} home tiles 3 a row`, rows.length === 3 && rows.every(k => k === 3), rows.join('+'));
    for (const sec of SECS) {
      await page.evaluate(s => { location.hash = '#' + s; }, sec); await sleep(900);
      const panes = await page.evaluate(() => [...document.querySelectorAll('#main .subnav button[data-pane]')].map(e => e.dataset.pane));
      for (const p of panes.length ? panes : ['']) {
        if (p) { await page.evaluate(([s, k]) => paneShow(s, k), [sec, p]); await sleep(550); }
        const r = await page.evaluate(() => {
          const vis = e => e.offsetParent !== null && e.getBoundingClientRect().width > 0;
          const lines = e => { const rg = document.createRange(); rg.selectNodeContents(e); return new Set([...rg.getClientRects()].filter(x => x.width > 1).map(x => Math.round(x.top / 3))).size; };
          const acts = [...document.querySelectorAll('#main .mast-acts > *')].filter(vis).map(e => { const b = e.getBoundingClientRect(); return { t: Math.round(b.top), r: b.right, cut: e.scrollWidth > e.clientWidth + 1, txt: e.textContent.trim() }; });
          const secBtns = [...document.querySelectorAll('#main .sec-h .btn-ghost, #main .sec-h .btn')].filter(vis).map(e => ({ txt: e.textContent.trim(), lines: lines(e), r: e.getBoundingClientRect().right }));
          const secTitles = [...document.querySelectorAll('#main .sec-h h3')].filter(vis).map(e => ({ txt: e.textContent.trim(), lines: lines(e) }));
          return { acts, secBtns, secTitles, vw: innerWidth, sw: document.scrollingElement.scrollWidth };
        });
        const where = `${tag} ${sec}${p ? '/' + p : ''}:`;
        if (r.acts.length) {
          check(`${where} masthead actions on one row`, new Set(r.acts.map(a => a.t)).size === 1, r.acts.map(a => `${a.txt}@${a.t}`).join(' '));
          const bad = r.acts.filter(a => a.r > r.vw + 0.5 || a.cut);
          check(`${where} masthead actions inside the screen, labels whole`, bad.length === 0, bad.map(a => a.txt + (a.cut ? ' (cut)' : ' (off screen)')).join(', '));
        }
        const wrapped = r.secBtns.filter(x => x.lines > 1 || x.r > r.vw + 0.5);
        check(`${where} section-header buttons on one line`, wrapped.length === 0, wrapped.map(x => x.txt).join(', '));
        const tw = r.secTitles.filter(x => x.lines > 1);
        check(`${where} section titles on one line`, tw.length === 0, tw.map(x => x.txt).join(', '));
        check(`${where} nothing scrolls sideways`, r.sw <= r.vw, `${r.sw} > ${r.vw}`);
      }
    }
    check(`${tag} no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
