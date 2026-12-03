-- Общий прогресс группы «Кальсоны Бэггинса».
-- Выполнить один раз в Supabase: SQL Editor → New query → вставить → Run.
create table if not exists public.members (
  band text not null,          -- код группы (одинаковый у всех участников)
  member text not null,        -- имя участника
  role text,                   -- rhythm | lead | bass | drums | keys
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (band, member)
);

alter table public.members enable row level security;

-- Доступ по публичному (anon) ключу: читать и обновлять строки может любой, кто знает URL и ключ.
-- Для группы друзей этого достаточно; не храните здесь ничего личного.
create policy "members read"   on public.members for select using (true);
create policy "members insert" on public.members for insert with check (true);
create policy "members update" on public.members for update using (true) with check (true);
