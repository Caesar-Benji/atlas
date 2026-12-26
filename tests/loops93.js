// v93: the live tile plays a drawn loop (anim/hd/<slug>.bin) on a canvas; the small strip shows until it is in, and stays if it fails.
// run: NODE_PATH=$(npm root -g) node tests/loops93.js   (WK=1: WebKit, OUT=dir: pictures)
const pw = require('playwright'), { serve, stub, killIntro } = require('./base'), fs = require('fs'), path = require('path');
(async () => {
  const srv = serve(), port = srv.address().port, b = await (process.env.WK ? pw.webkit.launch() : pw.chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {})), sleep = ms => new Promise(r => setTimeout(r, ms));
  let fails = 0, n = 0; const check = (name, ok, x = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${x !== '' ? '  — ' + x : ''}`); };
  const dir = path.join(__dirname, '../anim/hd'), off = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.bin'))) {
    const d = fs.readFileSync(path.join(dir, f)), k = d.readUInt32LE(0), ms = d.readUInt32LE(4); let at = 8 + 4 * k, ok = k >= 1 && k <= 40 && ms >= 500 && ms <= 4500;
    for (let i = 0; i < k; i++) { const z = d.readUInt32LE(8 + 4 * i); ok = ok && d.toString('latin1', at, at + 4) === 'RIFF' && d.toString('latin1', at + 8, at + 12) === 'WEBP'; at += z; }
    if (!ok || at !== d.length || d.length > 1.1e6) off.push(f);
  }
  check('every loop file is whole and under 1.1 MB', !off.length, off.join(', '));
  const open = async (o = {}, broken) => {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, ...o })).newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await stub(p);
    if (broken) await p.route('**/anim/hd/**', r => r.abort());
    await p.goto(`http://127.0.0.1:${port}/index.html?fixture=demo#gym`, { waitUntil: 'load' }); await sleep(1100); await killIntro(p);
    await p.evaluate(() => { const f = document.querySelector('[aria-label="Fixture"]'); if (f) f.style.display = 'none'; startFree(); }); await sleep(500); await p.click('#pickGo').catch(() => {}); await sleep(400);
    await p.evaluate(() => { const mk = ex => ({ ex, sets: 3, reps: 8, kg: 40, done: 0 }); gymDraft.items = [mk('Squat'), mk('Push-up'), mk('Treadmill')]; gymDraft.started = gymDraft.started || Date.now(); _liveAt = 0; gymDraft.at = 0; draftSave(); closeSheet(); liveOpen(); liveRender(); liveChrome(); });
    await sleep(2500); return p; };
  const look = p => p.evaluate(async () => { const T = [...document.querySelectorAll('.ls-fig .exa')], k = () => T.map(e => e._hd ? e._hd.k : null), a = k(); const seen = new Set(); for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 40)); seen.add(k()[0]); }
    const c = T[0].querySelector('canvas'); let ink = 0; if (c) { const d = c.getContext('2d').getImageData(0, 0, 512, 512).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) ink++; }
    return { tiles: T.length, hd: T.map(e => e.classList.contains('exa-hd')), a, b: k(), seen: seen.size, ink, mask: T[0].style.maskImage || T[0].style.webkitMaskImage, none: T[0].classList.contains('exa-none') }; });
  let p = await open(), r = await look(p); if (process.env.OUT) await p.screenshot({ path: process.env.OUT + '/loop_live.png' });
  check('the live tile plays its loop', r.hd[0] && r.seen >= 8, JSON.stringify(r)); check('there is a drawing on it', r.ink > 8000 && r.ink < 200000, String(r.ink)); check('the other pages hold still', r.a.slice(1).every((k, i) => k === r.b[i + 1]));
  const t = await p.evaluate(async () => { const e = document.querySelector('.ls-fig .exa'), h = e._hd, L = _exaHD.get(h.u), t0 = L.t, s = performance.now(); await new Promise(r => setTimeout(r, 1500)); return (L.t - t0) / (performance.now() - s); });
  check('it keeps real time', t > .9 && t < 1.1, t.toFixed(2)); check('no errors', !p.errs.length, p.errs.join());
  const col = await p.evaluate(async () => { const e = document.querySelector('.ls-fig .exa'); e.style.color = 'rgb(255, 0, 0)'; await new Promise(r => setTimeout(r, 400)); const d = e.querySelector('canvas').getContext('2d').getImageData(0, 0, 512, 512).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) return [d[i], d[i + 1], d[i + 2]].join(); });
  check('it takes the colour of the figure', col === '255,0,0', col);
  p = await open({ reducedMotion: 'reduce' }); r = await look(p); check('reduced motion: drawn, and still', r.hd[0] && r.seen === 1 && r.ink > 8000, JSON.stringify(r));
  p = await open({}, true); r = await look(p); check('a failed download leaves the small strip', !r.hd[0] && /anim\/sm\/squat/.test(r.mask) && !r.none, r.mask);
  // the live address: the fast copy is used, a dead or hanging one is replaced by this site, and the second start needs no network
  const ROOT = path.join(__dirname, '..'), type = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.bin': 'application/octet-stream' };
  for (const how of ['ok', 'down', 'hangs']) {
    const x = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, serviceWorkers: 'block' }), q = await x.newPage(), from = { fast: 0, own: 0 }; await stub(q);
    const file = (r, f) => fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ contentType: type[path.extname(f)] || 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    await q.route('https://caesar-benji.github.io/atlas/**', r => { const f = new URL(r.request().url()).pathname.replace('/atlas/', '') || 'index.html'; if (/anim\/hd/.test(f)) from.own++; return file(r, path.join(ROOT, f)); });
    await q.route('https://cdn.jsdelivr.net/gh/**', r => { const f = r.request().url().replace(/.*atlas@[^/]+\//, ''); if (!/anim\/hd/.test(f)) return r.abort(); from.fast++; return how === 'ok' ? file(r, path.join(ROOT, f)) : how === 'down' ? r.abort() : undefined; });
    await q.goto('https://caesar-benji.github.io/atlas/index.html?fixture=demo#gym', { waitUntil: 'load' });
    const ask = () => q.evaluate(async () => { const t = performance.now(), ok = await exaLoop('anim/hd/squat.bin'); return [ok, Math.round(performance.now() - t)]; });
    const [ok, ms] = await ask(), one = { ...from }; await sleep(300); const [again] = await ask();
    check(`live address, fast copy ${how}: the loop arrives`, ok && one.fast === 1 && one.own === (how === 'ok' ? 0 : 1) && ms < 6000, `${ms} ms ${JSON.stringify(one)}`);
    check(`live address, fast copy ${how}: the second time comes from the phone`, again && from.fast === 1 && from.own === one.own, JSON.stringify(from));
    await x.close();
  }
  console.log(`${n - fails}/${n} passed`); await b.close(); process.exit(fails ? 1 : 0);
})();
