// v87: four sections, one answer per screen, numbers that can be trusted, creatine reminders.
//   node tests/clarity87.js logic     which months count, what is asked for, keyword filing, fixed charges, the Excel statement
//   node tests/clarity87.js flows     Today's list, starting a workout, a clock left running, renewing a lease, the program and its push subscription
//   node tests/clarity87.js layout    every screen, phone 390 / 320 and computer, five datasets: nothing sideways, all four sections in view
//   node tests/clarity87.js stage     Atlas, the tiles and the panel on Today at ten sizes (v89)
// No argument runs all four. statement-sample.xlsx is made up; it has the headings of a Cal export.
const { chromium, serve, stub, killIntro } = require('./base');
const path = require('path');
const only = process.argv[2]; let n = 0, fails = 0;
const check = (name, ok, info = '') => { n++; if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !info ? '' : '  — ' + info)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = serve(), port = srv.address().port, b = await chromium.launch();
  const open = async (hash, { fixture = 'demo', w = 390, h = 844, init, at = '2026-12-26T10:00:00' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 760, isMobile: w < 760, timezoneId: 'Asia/Jerusalem' });
    const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); await stub(page);
    await page.clock.setFixedTime(new Date(at)); if (init) await page.addInitScript(init);
    await page.goto(`http://127.0.0.1:${port}/index.html?fixture=${fixture}#${hash}`, { waitUntil: 'load' }); await sleep(700); await killIntro(page);
    await page.evaluate(() => document.querySelector('[aria-label="Fixture"]')?.remove()); await sleep(300);
    return { ctx, page, errs };
  };

  const logic = async () => {
    const { ctx, page, errs } = await open('money');
    const r = await page.evaluate(() => {
      let i = 0; const x = (d, a, source, name = 'SHOP', category = 'Food') => ({ id: 'x' + i++, spent_at: d, amount: a, source, category, description: name, merchant: name, merchant_key: merchantKey(name) });
      const rows = [];
      ['01', '02', '03', '04', '05', '06', '07', '08'].forEach(m => { rows.push(x(`2026-${m}-02`, 700, 'import'), x(`2026-${m}-28`, 300, 'applepay'), x(`2026-${m}-10`, 79, 'import', 'NETFLIX')); });
      ['01', '02', '03', '04', '05'].forEach(m => rows.push(x(`2026-${m}-12`, 149, 'import', 'OLD GYM')));
      rows.push(x('2026-09-20', 500, 'import'), x('2026-10-07', 3112, 'applepay', 'IKEA'), x('2026-12-20', 202, 'applepay'));
      const S = moneyState(rows), none = moneyState(rows.map(r => ({ ...r, source: 'applepay' })));
      return { S, none, fixed: fixedCharges(rows, S).map(f => f.name), avg: Math.round(S.avg),
        gaps: { never: stmtGap(null), old: stmtGap('2026-09-20'), lastMonthDone: stmtGap('2026-11-28'), thisMonth: stmtGap('2026-12-10'), lastMonthHalf: stmtGap('2026-11-12') },
        cats: ['Ikea', 'Super Pharm', 'Yes Planet', 'Israel Rail', 'ACE', 'Belago Italian', 'Sarona Beer Garden', 'סופר פארם משה דיין', 'סטופמרקט', 'פז YELLOW מנחם', 'BIT', 'Hanaor Brothers Ltd', 'Spacex Embark', 'Barak Shoes'].map(guessCat) };
    });
    check('months: only the ones a statement covers', r.S.full.join() === '2026-01,2026-02,2026-03,2026-04,2026-05,2026-06,2026-07,2026-08', r.S.full.join());
    check('months: the average leaves October and November out', r.avg === Math.round((5 * 1228 + 3 * 1079) / 8), r.avg);
    check('months: without any statements every past month counts', r.none.full.includes('2026-10') && !r.none.full.includes('2026-12') && r.none.gap === null, r.none.full.join());
    check('statement: asked for since 20 September', r.gaps.old === '2026-09-20' && r.S.gap === '2026-09-20');
    check('statement: not asked for when last month is in, or never used', r.gaps.never === null && r.gaps.lastMonthDone === null && r.gaps.thisMonth === null);
    check('statement: asked for when last month is only half in', r.gaps.lastMonthHalf === '2026-11-12');
    check('bills: one that stopped two months ago is dropped', r.fixed.join() === 'NETFLIX', r.fixed.join());
    check('filing: shops by keyword', r.cats.join() === 'Shopping,Health,Fun,Transport,Shopping,Food,Food,Health,Groceries,Transport,Other,Other,Other,Other', r.cats.join());
    const same = await page.evaluate(async () => (await (await fetch('/supabase/functions/apple-pay/index.ts')).text()));
    const mine = await page.evaluate(() => CAT_RULES.map(([c, re]) => c + re.source));
    const theirs = [...same.matchAll(/^ {2}\["(\w+)", \/(.*)\/i\],$/gm)].map(m => m[1] + m[2]);
    check('filing: the tap receiver has the same list', theirs.length === 7 && theirs.join() === mine.join());
    // the Excel statement
    await page.evaluate(() => importSheet()); await page.setInputFiles('#pdfFile', path.join(__dirname, 'statement-sample.xlsx')); await sleep(700);
    const tx = await page.evaluate(() => (window._parsedTxs || []).map(t => [t.spent_at, t.amount, t.category, t.src].join(' ')));
    check('Excel: five charges, the zero row and the total left out', tx.join('|') === '2026-11-03 88.5 Health import|2026-11-04 79 Bills import|2026-11-05 1240.3 Groceries import|2026-11-06 -50 Other import|2026-11-09 11.9 Bills import', tx.join('|'));
    check('no page errors (logic)', errs.length === 0, errs.join(' | ')); await ctx.close();
    // the rule for a day's doses is written twice: here and in the function that sends the reminders
    const ts = require('fs').readFileSync(path.join(__dirname, '../supabase/functions/remind/index.ts'), 'utf8');
    const src = ts.slice(ts.indexOf('const DEF ='), ts.indexOf('const CORS')) + ts.slice(ts.indexOf('const mins'), ts.indexOf('// the date and the minute')) + ts.slice(ts.indexOf('export function doses'), ts.indexOf('Deno.serve'));
    const js = src.replace(/export /, '').replace(/\(raw: [^)]*\): Dose\[\]/, '(raw, day)').replace(/\(hm: string\)/, '(hm)').replace(/\(ds: string\)/, '(ds)').replace(/ as Plan/g, '').replace(/p\.start!/g, 'p.start');
    const doses = new Function(js + '; return doses;')(), plan = { start: '2026-12-26' }, at = (p, d) => doses(p, d).map(x => x.slot + '@' + x.at).join();
    check('sender: four doses in the loading week', at(plan, '2026-12-26') === 'c0@08:00,c1@12:00,c2@16:00,c3@20:00,p@20:00', at(plan, '2026-12-26'));
    check('sender: one a day after it', at(plan, '2027-01-02') === 'c0@08:00,p@20:00', at(plan, '2027-01-02'));
    check('sender: nothing before the start, when ended, or with reminders off', !at(plan, '2026-12-25') && !at({ ended: '2026-12-26' }, '2026-12-26') && !at({ ...plan, remind: false }, '2026-12-26') && !at(null, '2026-12-26'));
  };

  const flows = async () => {
    // --- Today, nothing set up
    let { ctx, page, errs } = await open('home', { fixture: 'empty' });
    let t = await page.evaluate(() => document.getElementById('main').innerText);
    check('an old address (#home) opens Today', await page.evaluate(() => location.hash === '#today' && window._curTab === 'today'));
    check('Today, empty: the program is offered, nothing else is asked', /Set up creatine and protein/.test(t) && !/Import card|lease|Goals/.test(t), t.replace(/\n/g, ' | '));
    check('Today, empty: a first workout can be started', /Next workout\s+Workout A/.test(t));
    check('no page errors (empty)', errs.length === 0, errs.join(' | ')); await ctx.close();

    // --- the program, with a stand-in for the phone's push service
    ({ ctx, page, errs } = await open('today', { fixture: 'empty', init: () => {
      window._perm = 0; let state = 'default';
      Object.defineProperty(Notification, 'permission', { get: () => state });
      Notification.requestPermission = () => { window._perm++; window._active = navigator.userActivation.isActive; state = 'granted'; return Promise.resolve(state); };
      const pm = { sub: null, getSubscription: async () => pm.sub, subscribe: async o => { window._subOpt = o; return pm.sub = { endpoint: 'https://web.push.apple.com/abc', toJSON: () => ({ endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'k', auth: 'a' } }), unsubscribe: async () => { pm.sub = null; } }; } };
      Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager: pm }), addEventListener() {}, register: async () => {} } });
      window.addEventListener('DOMContentLoaded', () => { const f = sb.from; window._w = []; sb.from = tb => { const q = f(tb); ['upsert', 'insert', 'delete'].forEach(k => { const o = q[k]; q[k] = function (v) { window._w.push([tb, k, v]); return o.apply(this, arguments); }; }); return q; }; });
    } }));
    await page.tap('.need .btn-ghost'); await sleep(400); await page.tap('#inForm ~ *, .sheet-foot .btn'); await sleep(900);
    let r = await page.evaluate(() => ({ perm: window._perm, act: window._active, w: window._w, key: window._subOpt && window._subOpt.applicationServerKey.length, on: pushOn(), txt: document.getElementById('main').innerText }));
    const plan = (r.w.find(x => x[0] === 'user_settings') || [])[2], sub = (r.w.find(x => x[0] === 'push_subs') || [])[2];
    check('program: saved with the reminder times', plan && plan.intake_plan.time === '08:00' && plan.intake_plan.protein_time === '20:00' && plan.intake_plan.remind === true && plan.intake_plan.start === '2026-12-26', JSON.stringify(plan));
    check('program: permission asked once, inside the tap', r.perm === 1 && r.act === true, JSON.stringify([r.perm, r.act]));
    check('program: this phone is registered', sub && sub.endpoint === 'https://web.push.apple.com/abc' && r.key === 65 && r.on, JSON.stringify([sub, r.key, r.on]));
    check('Today: the doses are there, one due', /Creatine, 5 g/.test(r.txt) && /dose 1 of 4/.test(r.txt) && /Due/.test(r.txt) && !/Set up creatine|Turn on/.test(r.txt), r.txt.replace(/\n/g, ' | '));
    await page.tap('#intakeSec .tick'); await sleep(300);
    check('Today: a tap ticks the dose', await page.evaluate(() => document.querySelector('#intakeSec .tick').classList.contains('done') && window._w.some(x => x[0] === 'intake_log')));
    await page.evaluate(() => programSheet()); await sleep(300);
    check('program: the sheet says reminders are on and offers a test', /On for this device/.test(await page.textContent('#appBg')) && /Send a test/.test(await page.textContent('#appBg')));
    await page.click('text=Turn off here'); await sleep(400);
    check('program: turned off here, the phone is removed', await page.evaluate(() => !pushOn() && window._w.some(x => x[0] === 'push_subs' && x[1] === 'delete')));
    check('no page errors (program)', errs.length === 0, errs.join(' | ')); await ctx.close();

    // --- starting and finishing a workout
    ({ ctx, page, errs } = await open('today'));
    check('demo: goals show up once there are some', /open goal/.test(await page.textContent('#tdGoals')));
    await page.evaluate(() => { window._gymWos.forEach(w => { if (w.workout_date === todayStr()) w.workout_date = '2026-12-25'; }); gymKeep(window._gymWos, window._allSets); renderNext(); });
    await page.evaluate(() => { const at = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString(); }; window._events = [0, 1, 2, 3, 5].map(n => ({ id: 'e' + n, title: 'Event ' + n, starts_at: at(n), done: false })); renderEvList(); });
    check('Today: only today\'s events are under On today, the next three under Coming up', await page.evaluate(() => /Event 0/.test(evToday.innerText) && !/Event 1/.test(evToday.innerText) && /Event 1[\s\S]*Event 2[\s\S]*Event 3/.test(evSoon.innerText) && !/Event 5/.test(evSoon.innerText) && /1 more event/.test(evSoon.innerText)));
    const k = await page.evaluate(() => nextKind());
    await page.tap('#tdNext .btn'); await sleep(900);
    r = await page.evaluate(() => ({ tab: window._curTab, open: liveOpenNow(), kind: gymDraft.kind, n: gymDraft.items.length, started: !!gymDraft.started }));
    check('Today: Start goes straight into the workout room', r.tab === 'gym' && r.open && r.started && r.kind === k && r.n >= 4, JSON.stringify(r));
    await page.evaluate(() => { gymDraft.started = Date.now() - 200 * 60000; gymDraft.lastAt = Date.now(); gymDraft.items[0].done = 1; finishSheet(); }); await sleep(300);
    check('finish: 200 minutes is questioned', /200 minutes is long/.test(await page.textContent('#finBg')));
    await page.fill('#finMins', '65');
    check('finish: the typed length is what gets saved', await page.evaluate(() => sessMinutes()) === 65 && /65/.test(await page.textContent('#finStats')));
    await page.evaluate(() => { finClose(); gymDraft.mins = null; gymDraft.started = Date.now() - 60 * 60000; finishSheet(); }); await sleep(600);
    check('finish: an ordinary hour is not', !/is long/.test(await page.evaluate(() => document.getElementById('finBg').textContent)));
    await page.evaluate(() => { finClose(); liveClose(); }); await sleep(600);
    check('gym: a minimised workout can be resumed', /Workout in progress/.test(await page.textContent('#gymNext')));
    await page.evaluate(() => { gymDraft = null; draftSave(); go('gym/lifts'); }); await sleep(700);
    await page.tap('#liftList .lrow'); await sleep(400);
    check('lifts: an exercise opens its own line', await page.locator('#appBg #liftChart').count() === 1);
    check('no page errors (gym)', errs.length === 0, errs.join(' | ')); await ctx.close();

    // --- a lease that ended
    ({ ctx, page, errs } = await open('rent'));
    await page.evaluate(() => { window._rentMonths = window._rentMonths.map((m, i) => ({ ...m, month: addMonths('2025-08-01', i), claimed: i < 10 })); renderLease(); });
    check('rent: says the lease ended and offers the next', /Ended in July/.test(await page.textContent('#rtLead')) && /Add your new lease/.test(await page.textContent('#rtLead')));
    await page.evaluate(() => { window._ins = null; const f = sb.from; sb.from = tb => { const q = f(tb), o = q.insert; q.insert = function (v) { if (tb === 'rent_months') window._ins = v; return o.apply(this, arguments); }; return q; }; renewSheet(); }); await sleep(300);
    await page.tap('.sheet-foot .btn'); await sleep(500);
    const ins = await page.evaluate(() => window._ins);
    check('rent: twelve months are added from August 2026', ins && ins.length === 12 && ins[0].month === '2026-08-01' && ins[11].month === '2027-07-01', JSON.stringify(ins && ins[0]));
    check('no page errors (rent)', errs.length === 0, errs.join(' | ')); await ctx.close();
  };

  // v89: Atlas in the middle, six tiles round him, the panel beside him (under him on a phone)
  const stage = async () => {
    for (const [w, h] of [[390, 844], [320, 640], [375, 667], [430, 932], [768, 1024], [900, 700], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
      const { ctx, page, errs } = await open('today', { w, h });
      const bad = await page.evaluate(() => {
        const R = e => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5, out = [];
        const tiles = [...document.querySelectorAll('.tile')], st = R(document.querySelector('.stage')), date = R(document.querySelector('.td-date')), panel = R(document.querySelector('.panel')), im = R(document.querySelector('.stage img')), wide = innerWidth >= 900;
        if (tiles.length !== 6) out.push(tiles.length + ' tiles');
        if (Math.abs((im.left + im.right) / 2 - (st.left + st.right) / 2) > 1) out.push('Atlas off centre');
        tiles.forEach((t, i) => { const r = R(t), n = t.innerText.trim(); if (r.left < 0 || r.right > innerWidth) out.push(n + ' off the page'); if (hit(r, date)) out.push(n + ' on the date'); if (hit(r, panel)) out.push(n + ' on the panel');
          if (r.width < 44 || r.height < 44) out.push(n + ' too small'); tiles.slice(i + 1).forEach(u => { if (hit(r, R(u))) out.push(n + ' on ' + u.innerText.trim()); }); });
        if (wide ? panel.left < st.right : panel.top < st.bottom - 1) out.push('panel over the stage');
        if (wide && st.bottom > innerHeight) out.push('Atlas runs off the screen');
        if (!wide && innerHeight > 800 && innerWidth < 500 && R(document.querySelector('#tdNext .nxt')).bottom > innerHeight - 70) out.push('the workout card is below the fold');
        return out;
      });
      check(`stage ${w}×${h}`, !bad.length && !errs.length, bad.concat(errs).join(' · ')); await ctx.close();
    }
  };

  const layout = async () => {
    const SCREENS = ['today', 'calendar', 'chores', 'goals', 'gym', 'gym/history', 'gym/lifts', 'money', 'money/charges', 'money/bills', 'rent', 'meters', 'meters/water'];
    const jobs = []; for (const fixture of ['demo', 'worst', 'empty', 'one', 'huge']) for (const [w, h] of [[390, 844], [320, 640], [1280, 800], [768, 1024]]) if (w < 500 || fixture === 'demo' || fixture === 'worst') jobs.push([fixture, w, h]);
    const run = async () => { while (jobs.length) {
      const [fixture, w, h] = jobs.shift(), tag = `${fixture} ${w}:`, { ctx, page, errs } = await open('today', { fixture, w, h }), bad = [];
      for (const s of SCREENS) {
        await page.evaluate(x => { location.hash = '#' + x; }, s); await sleep(fixture === 'huge' ? 900 : 420);
        const r = await page.evaluate(() => {
          const vis = e => e.offsetParent && e.getBoundingClientRect().width > 0, box = e => e.getBoundingClientRect();
          const tabs = [...document.querySelectorAll('.tab')].map(box), cut = [...document.querySelectorAll('#main .btn, #main .btn-ghost, #main h3, .subnav button')].filter(vis).filter(e => e.scrollWidth > e.clientWidth + 1 || box(e).right > innerWidth + .5).map(e => e.textContent.trim().slice(0, 30));
          return { sw: document.scrollingElement.scrollWidth - innerWidth, tabs: tabs.length === 4 && tabs.every(t => t.left >= 0 && t.right <= innerWidth && t.bottom <= innerHeight && t.height > 30), lit: document.querySelectorAll('.tab.active').length, cut, loading: /Loading…/.test([...document.querySelectorAll('#main .pane.on, #main:not(:has(.pane))')].map(e => e.innerText).join()) };
        });
        if (r.sw > 0) bad.push(`${s} scrolls sideways ${r.sw}`); if (!r.tabs || r.lit !== 1) bad.push(`${s} sections ${JSON.stringify(r)}`); if (r.cut.length) bad.push(`${s} cut: ${r.cut.slice(0, 3)}`); if (r.loading) bad.push(`${s} still loading`);
      }
      check(`${tag} ${SCREENS.length} screens fit, all four sections in view`, bad.length === 0, bad.join(' · ')); check(`${tag} no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
      await ctx.close();
    } };
    await Promise.all([run(), run(), run()]);
  };

  for (const [k, f] of Object.entries({ logic, flows, stage, layout })) if (!only || only === k) { try { await f(); } catch (e) { check(k + ' ran to the end', false, e.message.slice(0, 300)); } }
  await b.close(); srv.close();
  console.log(`\n${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
})();
