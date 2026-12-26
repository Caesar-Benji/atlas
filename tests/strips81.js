// v81: Atlas everywhere. Every catalogue name has its small strip (anim/sm/<slug>.webp, 20×128 px) and, since v93, its
// drawn loop (anim/hd/<slug>.bin, checked frame by frame in tests/loops93.js), every exIcon/exFig draws an .exa mask and no SVG pictogram is left, in every
// section that shows an exercise: the picker, the exercise list, the live tile, the Up next line, the plan sheet,
// the rest view and the finish list. Figures animate (rep loops and cardio cycles at their own pace); reduced
// motion holds the first frame. v82: figures load lazily (tests/load82.js checks the order). run: NODE_PATH=$(npm root -g) node tests/strips81.js   (CHROME=1: installed Chrome)
const { chromium, serve, stub, killIntro } = require('./base');
(async () => {
  const srv = serve(), port = srv.address().port, b = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
  let fails = 0, n = 0; const check = (name, ok, x = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${x !== '' ? '  — ' + x : ''}`); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (const reduced of [false, true]) {
    const tag = reduced ? 'reduced' : 'motion';
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage(); const errs = [], bad = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('response', r => { if (/\/anim\//.test(r.url()) && r.status() !== 200) bad.push(r.url().split('/anim/')[1] + ' ' + r.status()); });
    await stub(page);
    await page.goto(`http://127.0.0.1:${port}/index.html?fixture=demo#gym`, { waitUntil: 'load' }); await sleep(1100); await killIntro(page);
    await page.evaluate(() => { const f = document.querySelector('[aria-label="Fixture"]'); if (f) f.style.display = 'none'; });

    if (!reduced) {
      // every figure on disk
      const dims = await page.evaluate(() => Promise.all([...new Set(Object.values(EX_ANIM).map(a => a[0]))].flatMap(s => [
        new Promise(r => { const i = new Image(); i.onload = () => r(['sm/' + s, i.naturalWidth === 2560 && i.naturalHeight === 128, i.naturalWidth + '×' + i.naturalHeight]); i.onerror = () => r(['sm/' + s, false, 'missing']); i.src = 'anim/sm/' + s + '.webp'; }),
        fetch('anim/hd/' + s + '.bin').then(async r => { const v = new DataView(await r.arrayBuffer()), n = v.getUint32(0, true); return ['hd/' + s, r.ok && n >= 20 && n <= 40, n + ' frames']; }).catch(() => ['hd/' + s, false, 'missing'])])));
      const off = dims.filter(d => !d[1]);
      check(`every exercise has its small strip and its drawn loop (${dims.length} files)`, dims.length >= 98 && !off.length, off.map(d => d[0] + ' ' + d[2]).join(', '));
      const names = await page.evaluate(() => Object.keys(EX_ANIM).filter(k => k !== '_fallback').length);
      check('all 49 catalogue exercises are mapped', names >= 49, String(names));
      const fb = await page.evaluate(() => [exIcon('My odd lift'), exFig('My odd lift'), exIcon('Squat'), exFig('Squat'), exIcon('Treadmill')]);
      check('custom names get the dumbbell strip', /anim\/sm\/fallback\.webp/.test(fb[0]) && /anim\/hd\/fallback\.bin/.test(fb[1]), fb[0].slice(0, 120));
      // v82: the strip a figure wants is its data-m until loaded (then the mask itself); the big tile shows its small strip meanwhile
      const want = h => (h.match(/data-m="([^"]+)"/) || h.match(/mask-image:url\(([^)]+)\)/) || [])[1];
      check('exIcon is the small strip, exFig the drawn loop', want(fb[2]) === 'anim/sm/squat.webp' && want(fb[3]) === 'anim/hd/squat.bin', want(fb[2]) + ' / ' + want(fb[3]));
      check('the big tile shows the small strip until its own is loaded', /mask-image:url\(anim\/sm\/squat\.webp\)/.test(fb[3]) && !/exa-none/.test(fb[3]), fb[3].slice(0, 160));
      check('cardio cycles carry their own pace', /class="exi exa cyc[ "]/.test(fb[4]) && /--exd:1\.1s/.test(fb[4]), fb[4].slice(0, 90));
    }

    // picker: every catalogue figure is Atlas
    await page.evaluate(() => startFree()); await sleep(600);
    let r = await page.evaluate(() => ({ exa: document.querySelectorAll('#pickBody .exa').length, svg: document.querySelectorAll('svg.exi, .exi-anim, g.mv').length,
      sm: [...document.querySelectorAll('#pickBody .exa')].every(e => /anim\/sm\//.test(e.dataset.m || e.style.maskImage || e.style.webkitMaskImage)) }));
    check(`${tag}: picker shows Atlas for every exercise`, r.exa >= 49 && r.sm, `${r.exa} figures`);
    check(`${tag}: no SVG pictograms left`, r.svg === 0, String(r.svg));
    const an = await page.evaluate(() => { const a = document.getAnimations().filter(a => /^exa(Rep|Pull|Cyc)$/.test(a.animationName));
      const tm = [...document.querySelectorAll('#pickBody .pick')].find(p => p.textContent.trim() === 'Treadmill')?.querySelector('.exa');
      const ta = tm && tm.getAnimations()[0];
      return { n: a.length, running: a.filter(x => x.playState === 'running').length, cyc: ta ? [ta.animationName, ta.effect.getTiming().duration] : null }; });
    check(`${tag}: picker figures animate (${an.n})`, an.n >= 49);
    if (!reduced) {
      check('motion: all running', an.running === an.n, `${an.running}/${an.n}`);
      check('motion: Treadmill steps its cycle at 1.1 s', an.cyc && an.cyc[0] === 'exaCyc' && an.cyc[1] === 1100, JSON.stringify(an.cyc));
    } else check('reduced: every figure holds still', an.running === 0, `${an.running} running`);

    // a session with a v80 lift, a new lift, a cardio cycle and a custom name, then every section that lists them
    await page.click('#pickGo').catch(() => {}); await sleep(500);
    await page.evaluate(() => {
      const mk = ex => ({ ex, sets: 3, reps: 8, kg: 40, done: 0 });
      gymDraft.items = [mk('Squat'), mk('Hip Thrust'), mk('Treadmill'), mk('My odd lift')];
      gymDraft.started = gymDraft.started || Date.now(); _liveAt = 0; gymDraft.at = 0; draftSave();
      closeSheet(); renderSession(); liveOpen(); liveRender(); liveChrome();
    });
    await page.waitForFunction(() => [...document.querySelectorAll('#liveTrack .ls-fig .exa')].every(e => e._hd && e._hd.k >= 0), null, { timeout: 15000 }).catch(() => {});
    const live = await page.evaluate(() => ({
      tiles: [...document.querySelectorAll('#liveTrack .ls-fig .exa')].map(e => e.classList.contains('exa-hd') ? e.dataset.hd.replace(/.*hd\//, '').replace('.bin', '') : 'small'),
      next: [...document.querySelectorAll('.lv-next .exa')].map(e => (e.style.maskImage || e.style.webkitMaskImage).replace(/.*anim\//, '').replace(/\.webp.*/, '')),
      list: document.querySelectorAll('.ex-ico .exa').length }));
    check(`${tag}: live tiles are the drawn loops`, live.tiles.join() === 'squat,hip-thrust,treadmill,fallback', live.tiles.join());
    check(`${tag}: Up next uses the small strip`, live.next.length >= 1 && live.next.every(s => s.startsWith('sm/')), live.next.join());
    await page.evaluate(() => livePlan()); await sleep(450);
    r = await page.evaluate(() => [...document.querySelectorAll('.lp-main .fig .exa')].map(e => (e.style.maskImage || e.style.webkitMaskImage).replace(/.*anim\//, '').replace(/\.webp.*/, '')));
    check(`${tag}: plan sheet rows draw Atlas`, r.join() === 'sm/squat,sm/hip-thrust,sm/treadmill,sm/fallback', r.join());
    await page.evaluate(() => closeSheet()); await sleep(350);
    await page.evaluate(() => { restStart(60); restViewOpen('rest'); }); await sleep(400);
    r = await page.evaluate(() => { const e = document.querySelector('.lrv-next .fig .exa'); return e ? [(e.style.maskImage || e.style.webkitMaskImage), getComputedStyle(e).backgroundColor] : null; });
    check(`${tag}: rest view's Up next card draws Atlas in paper ink`, r && /anim\/sm\/squat/.test(r[0]) && /250, 249, 247/.test(r[1]), JSON.stringify(r));   // mid-exercise: the next set of the same lift
    await page.evaluate(() => { restViewHide(); if (typeof restStop === 'function') restStop(); gymDraft.items.forEach(i => i.done = 1); draftSave(); finishSheet(); }); await sleep(450);
    r = await page.evaluate(() => [...document.querySelectorAll('#finList .exa')].length);
    check(`${tag}: finish list draws Atlas`, r === 4, String(r));
    r = await page.evaluate(() => document.querySelectorAll('svg.exi').length);
    check(`${tag}: still no SVG pictograms anywhere`, r === 0, String(r));
    check(`${tag}: every strip request served`, bad.length === 0, `${bad.length} failed: ` + bad.slice(0, 6).join(', '));
    check(`${tag}: no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
