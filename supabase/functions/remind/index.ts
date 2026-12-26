// Atlas — creatine and protein reminders (web push).
//
// pg_cron calls this every five minutes with the secret from public.push_config. It looks at each
// person's program (user_settings.intake_plan), and when a dose time has come and that dose isn't
// ticked in intake_log, it sends one notification to every device in push_subs. push_log keeps a row
// per dose so nothing is sent twice. A signed-in person can also call it with {test: true} to get a
// test notification on their own devices; that is why verify_jwt is off and both callers are checked here.
//
// The VAPID key pair is made by this function on its first run and stays in push_config, which only the
// service role can read. GET returns the public half, the one index.html carries as PUSH_KEY.
//
// NOTE: the plan's defaults and the "which doses does this day have" rule are also in index.html
// (INTAKE_DEF, intakeDay) — change both together.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CONTACT = "https://gsyrqhoutpshtbzastyq.supabase.co";   // push services want a contact; not a personal address
const LATE = 60;   // minutes: a dose time further back than this is not worth a buzz
const DEF = { load_days: 7, load_times: ["08:00", "12:00", "16:00", "20:00"], time: "08:00", dose: 5, protein: 140, protein_time: "20:00", remind: true };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });

const mins = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
const dayNo = (ds: string) => Math.round(Date.parse(ds + "T00:00:00Z") / 864e5);

// the date and the minute of the day in Israel, DST included
function israelNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}

type Plan = typeof DEF & { start?: string };
type Dose = { slot: string; at: string; title: string; text: string };

// everything the program asks for on a day
export function doses(raw: Partial<Plan> | null, day: string): Dose[] {
  if (!raw || !raw.start) return [];
  const p = { ...DEF, ...raw } as Plan, n = dayNo(day) - dayNo(p.start!);
  if (n < 0 || p.remind === false) return [];
  const loading = n < p.load_days, times = loading ? p.load_times : [p.time];
  return [
    ...times.map((at, i) => ({ slot: "c" + i, at, title: "Time for creatine",
      text: loading ? `${p.dose} g, dose ${i + 1} of ${times.length} today.` : `${p.dose} g, with a meal or a shake.` })),
    { slot: "p", at: p.protein_time, title: "Protein check", text: `The target today is ${p.protein} g. Tick it off when you get there.` },
  ];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: cfg, error: eC } = await sb.from("push_config").select("*").eq("id", 1).single();
  if (eC) return json({ error: "config missing" }, 500);
  if (!cfg.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    // only the first writer wins; a second one at the same moment reads back what was kept
    await sb.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", 1).is("vapid_private", null);
    const { data } = await sb.from("push_config").select("*").eq("id", 1).single();
    Object.assign(cfg, data);
  }
  if (req.method === "GET") return json({ key: cfg.vapid_public });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // one message to every device of one person; devices that are gone are dropped
  const send = async (user: string, msg: { title: string; body: string; tag: string }, ttl: number) => {
    const { data: subs } = await sb.from("push_subs").select("id,endpoint,p256dh,auth").eq("user_id", user);
    let sent = 0; const failed: number[] = [];
    for (const s of subs ?? []) {
      try {
        const r = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...msg, url: "./#today" }),
          { TTL: ttl, urgency: "high", vapidDetails: { subject: CONTACT, publicKey: cfg.vapid_public, privateKey: cfg.vapid_private } });
        const res = await fetch(r.endpoint, { method: "POST", headers: r.headers as Record<string, string>, body: r.body, signal: AbortSignal.timeout(10_000) });
        if (res.ok) sent++;
        else {
          failed.push(res.status); console.warn("push refused", res.status, (await res.text()).slice(0, 200));
          if (res.status === 404 || res.status === 410) await sb.from("push_subs").delete().eq("id", s.id);
        }
      } catch (e) { failed.push(0); console.warn("push failed", String(e)); }
    }
    return { devices: (subs ?? []).length, sent, failed };
  };

  if (req.headers.get("x-cron-secret") !== cfg.cron_secret) {
    // not the clock: a signed-in person asking for a test
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await sb.auth.getUser(token);
    if (!u?.user) return json({ error: "not signed in" }, 401);
    return json(await send(u.user.id, { title: "Reminders work", body: "Atlas will tell you when a dose is due.", tag: "test" }, 300));
  }

  const now = israelNow();
  const [{ data: plans, error: eP }, { data: subs }] = await Promise.all([
    sb.from("user_settings").select("user_id,intake_plan").not("intake_plan", "is", null),
    sb.from("push_subs").select("user_id"),
  ]);
  if (eP) return json({ error: eP.message }, 500);
  const reachable = new Set((subs ?? []).map((s) => s.user_id)), out = [];
  for (const u of plans ?? []) {
    if (!reachable.has(u.user_id)) continue;
    const due = doses(u.intake_plan, now.day).filter((d) => { const late = now.min - mins(d.at); return late >= 0 && late < LATE; });
    if (!due.length) continue;
    const { data: log } = await sb.from("intake_log").select("creatine_slots,protein_done").eq("user_id", u.user_id).eq("day", now.day).maybeSingle();
    const open = due.filter((d) => d.slot === "p" ? !log?.protein_done : !(log?.creatine_slots ?? []).includes(+d.slot.slice(1)));
    if (!open.length) continue;
    // claim first, so two runs at once can't both send
    const { data: mine } = await sb.from("push_log").upsert(open.map((d) => ({ user_id: u.user_id, day: now.day, slot: d.slot })),
      { onConflict: "user_id,day,slot", ignoreDuplicates: true }).select("slot");
    const go = open.filter((d) => (mine ?? []).some((m) => m.slot === d.slot));
    if (!go.length) continue;
    const r = await send(u.user_id, { title: go.length > 1 ? "Creatine and protein" : go[0].title, body: go.map((d) => d.text).join(" "), tag: "dose" }, LATE * 60);
    // nothing got through: give the claim back, the next run tries again while the dose is still fresh
    if (!r.sent) await sb.from("push_log").delete().eq("user_id", u.user_id).eq("day", now.day).in("slot", go.map((d) => d.slot));
    out.push({ slots: go.map((d) => d.slot), ...r });
  }
  return json({ at: now, out });
});
