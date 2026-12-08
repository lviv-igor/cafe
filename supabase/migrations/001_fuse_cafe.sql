create extension if not exists pgcrypto;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  deadline timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id text primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null,
  sort_order smallint not null check (sort_order between 1 and 6),
  unique (event_id, sort_order),
  unique (event_id, id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, user_id),
  unique (event_id, id)
);

create table if not exists public.order_items (
  order_id uuid not null references public.orders(id) on delete cascade,
  event_id uuid not null,
  menu_item_id text not null,
  quantity integer not null check (quantity > 0),
  primary key (order_id, menu_item_id),
  foreign key (event_id, order_id) references public.orders(event_id, id) on delete cascade,
  foreign key (event_id, menu_item_id) references public.menu_items(event_id, id) on delete cascade
);

create index if not exists order_items_event_menu_idx
  on public.order_items(event_id, menu_item_id);

create table if not exists public.shared_totals_revision (
  event_id uuid primary key references public.events(id) on delete cascade,
  revision bigint not null default 0
);

insert into public.events (id, slug, title, deadline)
values (
  'f05b95c1-173d-4c87-bda2-3ab0d4dd1201',
  'december-2026',
  'FUSE CAFÉ — спільне замовлення вареників',
  timestamp '2026-12-10 16:00:00' at time zone 'Europe/Kyiv'
)
on conflict (slug) do update
set title = excluded.title,
    deadline = excluded.deadline;

insert into public.menu_items (id, event_id, name, sort_order)
values
  ('potato-cheese', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З картоплею та сиром', 1),
  ('potato', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З картоплею', 2),
  ('potato-mushroom', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З картоплею та грибами', 3),
  ('meat', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З м’ясом', 4),
  ('sweet-cheese', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З солодким сиром', 5),
  ('cherry', 'f05b95c1-173d-4c87-bda2-3ab0d4dd1201', 'З вишнею', 6)
on conflict (id) do update
set event_id = excluded.event_id,
    name = excluded.name,
    sort_order = excluded.sort_order;

insert into public.shared_totals_revision (event_id)
values ('f05b95c1-173d-4c87-bda2-3ab0d4dd1201')
on conflict (event_id) do nothing;

alter table public.events enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.shared_totals_revision enable row level security;

create policy "events are readable by participants"
  on public.events for select to anon, authenticated using (true);
create policy "menu is readable by participants"
  on public.menu_items for select to anon, authenticated using (true);
create policy "participants can read their own order"
  on public.orders for select to authenticated using (user_id = (select auth.uid()));
create policy "participants can insert their own order"
  on public.orders for insert to authenticated with check (user_id = (select auth.uid()));
create policy "participants can update their own order"
  on public.orders for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "participants can delete their own order"
  on public.orders for delete to authenticated using (user_id = (select auth.uid()));
create policy "participants can read their own order items"
  on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "participants can insert their own order items"
  on public.order_items for insert to authenticated
  with check (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "participants can update their own order items"
  on public.order_items for update to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())))
  with check (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "participants can delete their own order items"
  on public.order_items for delete to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "participants can read aggregate revision"
  on public.shared_totals_revision for select to authenticated using (true);

revoke all on public.events, public.menu_items, public.orders, public.order_items, public.shared_totals_revision
  from anon, authenticated;
grant select on public.events, public.menu_items to anon, authenticated;
grant select on public.orders, public.order_items, public.shared_totals_revision to authenticated;
revoke insert, update, delete on public.orders, public.order_items from anon, authenticated;

create or replace function public.guard_order_deadline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_event_id uuid;
  event_deadline timestamptz;
begin
  if tg_op = 'DELETE' then
    target_event_id := old.event_id;
  else
    target_event_id := new.event_id;
  end if;

  select e.deadline into event_deadline
  from public.events e
  where e.id = target_event_id;

  if event_deadline is null then
    raise exception using errcode = 'P0001', message = 'event_not_found';
  end if;
  if clock_timestamp() >= event_deadline then
    raise exception using errcode = 'P0001', message = 'order_closed';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger orders_deadline_guard
before insert or update or delete on public.orders
for each row execute function public.guard_order_deadline();
create trigger order_items_deadline_guard
before insert or update or delete on public.order_items
for each row execute function public.guard_order_deadline();

create or replace function public.get_shared_totals(p_event_slug text default 'december-2026')
returns table (menu_item_id text, quantity bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, coalesce(sum(i.quantity), 0)::bigint
  from public.menu_items m
  join public.events e on e.id = m.event_id
  left join public.order_items i on i.event_id = m.event_id and i.menu_item_id = m.id
  where e.slug = p_event_slug
  group by m.id, m.sort_order
  order by m.sort_order;
$$;

create or replace function public.save_my_order(p_event_slug text, p_quantities jsonb, p_delete boolean default false)
returns table (menu_item_id text, quantity bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  target_event_id uuid;
  target_order_id uuid;
  event_deadline timestamptz;
  item record;
begin
  if current_user_id is null then
    raise exception using errcode = '28000', message = 'anonymous_sign_in_required';
  end if;

  select e.id, e.deadline into target_event_id, event_deadline
  from public.events e where e.slug = p_event_slug;
  if target_event_id is null then
    raise exception using errcode = 'P0001', message = 'event_not_found';
  end if;
  if clock_timestamp() >= event_deadline then
    raise exception using errcode = 'P0001', message = 'order_closed';
  end if;
  if p_delete is not true and (p_quantities is null or jsonb_typeof(p_quantities) <> 'object') then
    raise exception using errcode = '22023', message = 'invalid_quantities';
  end if;

  if p_delete then
    delete from public.orders o where o.event_id = target_event_id and o.user_id = current_user_id;
  else
    for item in select key, value from jsonb_each(p_quantities)
    loop
      if item.value #>> '{}' is null
        or item.value #>> '{}' !~ '^[0-9]+$'
        or (item.value #>> '{}')::numeric > 2147483647
        or not exists (
          select 1 from public.menu_items m
          where m.event_id = target_event_id and m.id = item.key
        ) then
        raise exception using errcode = '22023', message = 'invalid_quantities';
      end if;
    end loop;
    if not exists (
      select 1 from jsonb_each(p_quantities) entry where (entry.value #>> '{}')::numeric > 0
    ) then
      raise exception using errcode = '22023', message = 'empty_order';
    end if;

    insert into public.orders (event_id, user_id)
    values (target_event_id, current_user_id)
    on conflict (event_id, user_id) do update set updated_at = clock_timestamp()
    returning id into target_order_id;

    delete from public.order_items i where i.order_id = target_order_id;
    insert into public.order_items (order_id, event_id, menu_item_id, quantity)
    select target_order_id, target_event_id, m.id, (entry.value #>> '{}')::integer
    from jsonb_each(p_quantities) entry
    join public.menu_items m on m.event_id = target_event_id and m.id = entry.key
    where (entry.value #>> '{}')::integer > 0;
  end if;

  update public.shared_totals_revision r set revision = r.revision + 1
  where r.event_id = target_event_id;

  return query
  select m.id, coalesce(sum(i.quantity), 0)::bigint
  from public.menu_items m
  left join public.order_items i on i.event_id = m.event_id and i.menu_item_id = m.id
  where m.event_id = target_event_id
  group by m.id, m.sort_order
  order by m.sort_order;
end;
$$;

revoke all on function public.get_shared_totals(text) from public;
revoke all on function public.save_my_order(text, jsonb, boolean) from public;
grant execute on function public.get_shared_totals(text) to anon, authenticated;
grant execute on function public.save_my_order(text, jsonb, boolean) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.shared_totals_revision;
exception
  when duplicate_object then null;
  when undefined_object then
    raise notice 'supabase_realtime publication is unavailable; enable Realtime for shared_totals_revision in the Supabase dashboard.';
end;
$$;
