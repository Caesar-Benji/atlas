// v85: the workout on a phone and a computer — layout fits, same ink background, timers land on the second,
// sounds from a background tab, dots = button, undo, double tap, away pill, retry after a dropped save.
const { chromium, serve, stub, killIntro } = require('./base');
let fails = 0, n = 0;
const check = (name, ok, extra = '') => { n++; if(!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? '  — ' + extra : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const VP = { phone: [390, 844, 1], small: [320, 568, 1], sideways: [844, 390, 1], sidewaysSE: [667, 375, 1], tablet: [820, 1180, 1], tabletWide: [1180, 820, 1], halfscreen: [900, 700, 0], laptop: [1280, 720, 0], desktop: [1920, 1080, 0] };
async function open(b, port, [w, h, t], fx = 'demo', hash = 'gym'){
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!t, isMobile: !!t }); const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await stub(p);
  await p.goto(`http://127.0.0.1:${port}/index.html?fixture=${fx}#${hash}`); await sleep(900); await killIntro(p);
  await p.evaluate(() => { const f = document.querySelector('[aria-label="Fixture"]'); if(f) f.remove();
    window.__snd = []; const o = Snd.play; Snd.play = (k, a) => { __snd.push([k + (a ? ':' + a : ''), Date.now()]); return o(k, a); }; });
  return p;
}
const start = async p => { await p.evaluate(() => { gymDraft = { ...newDraft(), kind: 'A', items: kindTemplate('A').items }; beginSession(); }); await sleep(600); };
// everything named must be inside the window, uncut, and not overlap the others
const fit = (p, sels) => p.evaluate(sels => {
  const bad = [], R = [];
  for(const s of sels){ const e = document.querySelector(s); if(!e){ bad.push('missing ' + s); continue; }
    const r = e.getBoundingClientRect(); if(r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('outside ' + s); R.push([s, r]); }
  for(let i = 0; i < R.length; i++) for(let j = i + 1; j < R.length; j++){ const a = R[i][1], b = R[j][1];
    if(a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(R[i][0] + ' × ' + R[j][0]); }
  return bad;
}, sels);
async function layout(b, port, name){
  const p = await open(b, port, VP[name]); await start(p);
  let bad = await fit(p, ['.lv-l', '.lv-ttl', '.lv-r', '#liveProg', '.ls.cur .ls-fig', '.ls.cur .ls-name', '.ls.cur .ls-wheels', '.ls.cur .ls-sets', '.lv-next', '.lv-acts']);
  check(name + ': exercise fits, nothing hidden or overlapping', !bad.length, bad.join(', '));
  check(name + ': title centred', await p.evaluate(() => { const r = document.querySelector('.lv-ttl').getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 2; }));
  await p.evaluate(() => liveLog(0)); await sleep(700);
  bad = await fit(p, ['.lrv-top', '.lrv-ring', '.lrv-ctl', '.lrv-next']);
  await p.evaluate(() => { _rest.end = Date.now() + 599000; restPaint(); }); await sleep(60);
  const inside = await p.evaluate(() => { const t = document.createRange(); t.selectNodeContents(document.getElementById('lrvT')); return t.getBoundingClientRect().width / document.querySelector('.lrv-ring').clientWidth; });
  check(name + ': rest fits, the digits stay inside the ring', !bad.length && inside < .82, bad.join(', ') + ' ' + inside.toFixed(2));
  check(name + ': page and theme colour are the ink', await p.evaluate(() => [document.documentElement, document.body, document.getElementById('liveRestV')].every(e => getComputedStyle(e).backgroundColor === 'rgb(28, 27, 25)') && document.querySelector('meta[name=theme-color]').content === '#1c1b19'));
  await p.evaluate(() => { gymDraft.items.forEach(it => { it.done = it.sets; }); gymDraft.items[0].done--; _liveAt = 0; liveRender(); liveLog(0); }); await sleep(600);
  bad = await fit(p, ['.lrv-top', '.lrv-sum', '.lrv-dacts']); check(name + ': done screen fits', !bad.length, bad.join(', '));
  await p.evaluate(() => restViewHide()); check(name + ': back on paper', await p.evaluate(() => !document.documentElement.classList.contains('ink') && document.querySelector('meta[name=theme-color]').content === '#f3f2ef'));
  check(name + ': no errors', !p.errs.length, p.errs.join()); await p.context().close();
}
async function timers(b, port){
  const p = await open(b, port, VP.phone); await start(p);
  // dashed dot = the big button
  await p.tap('#lsSets0 .next'); await sleep(450);
  check('dot: logs the set, sounds and rests', await p.evaluate(() => gymDraft.items[0].done === 1 && !!_rest && _restView === 'rest' && __snd[0][0] === 'set'));
  await p.evaluate(() => { __snd.length = 0; _rest.end = Date.now() + 3600; restLoop(); window.__end = _rest.end; }); await sleep(4000);
  const off = await p.evaluate(() => __snd.map(([k, t]) => [k, t - (__end - ({ 'tick:3': 3000, 'tick:2': 2000, 'tick:1': 1000 }[k] || 0))]));
  check('timer: 3 · 2 · 1 · go, each on its second', off.map(x => x[0]).join() === 'tick:3,tick:2,tick:1,go' && off.every(x => x[1] >= 0 && x[1] < 90), JSON.stringify(off));
  await sleep(1700);
  // undo ends the rest it started; undoing +1 removes the extra set
  await p.evaluate(() => { liveLog(0); unlogSet(0); }); check('undo: the rest goes with the set', await p.evaluate(() => !_rest && !_restView && gymDraft.items[0].done === 1));
  await p.evaluate(() => { const it = gymDraft.items[0]; it.done = it.sets = 3; liveLog(0); }); check('+1 adds a set', await p.evaluate(() => gymDraft.items[0].sets === 4));
  await p.evaluate(() => unlogSet(0)); check('undo +1 takes it away', await p.evaluate(() => gymDraft.items[0].sets === 3 && gymDraft.items[0].done === 3));
  // a double tap on the set button must not dismiss the rest
  await p.evaluate(() => { restSkip(); liveGo(1); }); await sleep(300);
  const c = await p.locator('#liveCta').boundingBox(); await p.touchscreen.tap(c.x + c.width / 2, c.y + 20); await sleep(120); await p.touchscreen.tap(c.x + c.width / 2, c.y + 20); await sleep(300);
  check('double tap: one set, rest still up', await p.evaluate(() => _restView === 'rest' && gymDraft.items[1].done === 1), await p.evaluate(() => _restView + ' ' + gymDraft.items[1].done));
  // finish review keeps the rest running
  await p.evaluate(() => finishSheet()); check('finish review: rest keeps running', await p.evaluate(() => !!_rest)); await p.keyboard.press('Escape'); await sleep(500);
  check('finish review: Esc closes it', await p.locator('#finBg').count() === 0);
  // background tab
  await p.evaluate(() => { __snd.length = 0; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); _rest.end = Date.now() + 1200; restLoop(); }); await sleep(1500);
  check('background tab still chimes', await p.evaluate(() => __snd.some(x => x[0] === 'go')));
  await p.evaluate(() => { delete document.visibilityState; restViewHide(); });
  // away
  await p.evaluate(() => { liveClose(true); go('money'); }); await sleep(700);
  check('away: pill and tab title show the session', await p.evaluate(() => !document.getElementById('sessMini').hidden && /^Workout \d/.test(document.title)));
  await p.goto('about:blank'); await p.goto(`http://127.0.0.1:${port}/index.html?fixture=demo&keep=1#money`); await sleep(1100); await killIntro(p);
  check('away: pill is back after a reload', await p.locator('#sessMini:visible').count() === 1);
  await p.evaluate(() => document.getElementById('sessMini').click()); await sleep(900);
  check('away: the pill reopens the room', await p.evaluate(() => liveOpenNow() && document.getElementById('sessMini').hidden));
  // forgotten session
  check('forgotten: minutes end at the last set', await p.evaluate(() => { const g = gymDraft, a = [g.started, g.lastAt]; g.started = Date.now() - 9 * 36e5; g.lastAt = g.started + 50 * 6e4; const m = sessMinutes(); [g.started, g.lastAt] = a; return m; }) === 50);
  // picker: removing an earlier exercise keeps the page; a logged one asks
  await p.evaluate(() => { gymDraft.items.forEach(x => x.done = 0); _liveAt = 2; liveRender(); window.__cur = gymDraft.items[2].ex; openPicker(); pickTap(EX_CAT.findIndex(e => e[0] === gymDraft.items[0].ex)); }); await sleep(200); await p.evaluate(() => closePicker()); await sleep(400);
  check('picker: still on the same exercise', await p.evaluate(() => gymDraft.items[_liveAt].ex === __cur));
  await p.evaluate(() => { gymDraft.items[0].done = 1; window.__n = gymDraft.items.length; openPicker(); pickTap(EX_CAT.findIndex(e => e[0] === gymDraft.items[0].ex)); }); await sleep(200);
  check('picker: asks before dropping logged sets', await p.evaluate(() => gymDraft.items.length === __n && !!document.querySelector('.ask')));
  check('timers: no errors', !p.errs.length, p.errs.join()); await p.context().close();
}
async function save(b, port){
  const p = await open(b, port, VP.laptop); await start(p);
  await p.keyboard.press('Space'); await sleep(800); check('Space logs the set', await p.evaluate(() => gymDraft.items[0].done === 1 && _restView === 'rest'));
  await p.keyboard.press('Space'); await sleep(300); check('Space skips the rest', await p.evaluate(() => !_rest && !_restView && gymDraft.items[0].done === 1));
  // the connection drops between the workout and its sets, then Save again
  // (the fixture doesn't store writes, so count them)
  const r = await p.evaluate(async () => {
    const real = sb.from.bind(sb), log = []; let drop = true; gymDraft.started = Date.now() - 40 * 6e4;
    sb.from = t => { const q = real(t);
      ['insert', 'update'].forEach(k => { const f = q[k]; q[k] = v => { const off = drop && t === 'workout_sets'; log.push([t, k, !off, (Array.isArray(v) ? v[0] : v).duration_min]); return off ? Promise.resolve({ error: { message: 'TypeError: Failed to fetch' } }) : f(v); }; });
      return q; };
    finishSheet(); await finishSession(); const kept = !!gymDraft, msg = document.getElementById('toast').textContent; drop = false;
    await finishSession(); sb.from = real;
    return { kept, msg, gone: !gymDraft, minutes: log.filter(l => l[0] === 'workouts').map(l => l[3]), sets: log.filter(l => l[0] === 'workout_sets' && l[2]).length };
  });
  check('dropped save: workout kept, plain message', r.kept && /No connection/.test(r.msg), r.msg);
  check('dropped save: retry saves the sets once and the minutes once', r.gone && r.sets === 1 && r.minutes.length === 1 && r.minutes[0] >= 40, JSON.stringify(r));
  check('save: title and page restored', await p.evaluate(() => document.title.startsWith('Atlas') && !document.getElementById('app').inert));
  check('save: no errors', !p.errs.length, p.errs.join()); await p.context().close();
}
(async () => {
  const srv = serve(), port = srv.address().port, b = await chromium.launch(); const ks = Object.keys(VP);
  await Promise.all([timers(b, port).then(() => save(b, port)), (async () => { for(const k of ks) await layout(b, port, k); })()]);
  await b.close(); srv.close(); console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
