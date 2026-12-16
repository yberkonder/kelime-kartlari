-- Kelime Kartları: Supabase > SQL Editor > New query içine yapıştır ve Run'a bas. Bir kez yeterli.

create table if not exists public.items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id      text not null,
  kind    text not null check (kind in ('deck', 'card', 'prog', 'cfg')),
  data    jsonb not null,
  upd     bigint not null,          -- değişikliğin cihazdaki zamanı (ms)
  del     boolean not null default false,
  srv     timestamptz not null default clock_timestamp(),  -- sunucuya geliş zamanı, eşitleme bununla çeker
  primary key (user_id, id)
);
create index if not exists items_user_srv on public.items (user_id, srv);

-- Daha eski bir değişiklik daha yenisinin üstüne yazamaz; her yazışta srv tazelenir.
create or replace function public.items_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.upd < old.upd then
    return null;
  end if;
  new.srv := clock_timestamp();
  return new;
end $$;

drop trigger if exists items_guard on public.items;
create trigger items_guard before insert or update on public.items
for each row execute function public.items_guard();

-- Herkes yalnızca kendi kartlarını görür ve değiştirir.
alter table public.items enable row level security;
drop policy if exists "own items" on public.items;
create policy "own items" on public.items
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
