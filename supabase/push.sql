-- Creatine and protein reminders (v87): the tables and the clock behind the Edge Function `remind`.
-- A record of what the live project has, to set it up again. Deploy `remind` first (verify_jwt off).
-- The secret is made here by the database and the VAPID keys by the function on its first run; neither belongs in this repo.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- one row per phone or computer that said yes
create table public.push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) < 1000),
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  device text check (length(device) < 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
create policy "own" on public.push_subs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- one row per dose already sent; no policies, only the function reads it
create table public.push_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, slot text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, day, slot)
);
alter table public.push_log enable row level security;

-- the keys and the secret; no policies
create table public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text, vapid_private text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
alter table public.push_config enable row level security;
insert into public.push_config default values;

select cron.schedule('atlas-remind', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://gsyrqhoutpshtbzastyq.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.push_config where id = 1)),
    body := '{}'::jsonb)
$$);
