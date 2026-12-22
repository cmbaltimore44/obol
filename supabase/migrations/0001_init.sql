-- Obol schema. Paste into the Supabase SQL editor and run once.
-- Money is integer cents/pence; rates are integer micro-USD per unit.

create table public.settings (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  weekly_budget_cents bigint not null default 15000 check (weekly_budget_cents >= 0),
  total_budget_cents bigint not null default 500000 check (total_budget_cents >= 0),
  gbp_rate_micros bigint not null default 1340000 check (gbp_rate_micros > 0),
  eur_rate_micros bigint not null default 1140000 check (eur_rate_micros > 0),
  semester_start date not null default '2027-01-04',
  semester_end date not null default '2027-05-30',
  setup_done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (id = user_id),
  check (semester_end >= semester_start)
);

create table public.categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  is_everyday boolean not null default true,
  sort integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, id)
);

create table public.payment_methods (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Nicknames only. The check refuses anything shaped like a card number.
  name text not null check (
    length(trim(name)) between 1 and 60
    and regexp_replace(name, '[ -]', '', 'g') !~ '[0-9]{12,}'
  ),
  kind text not null check (kind in ('credit', 'debit', 'cash')),
  sort integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, id)
);

create table public.trips (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  budget_cents bigint check (budget_cents >= 0),
  sort integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, id)
);

create table public.expenses (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  spent_on date not null,
  amount_minor bigint not null check (amount_minor <> 0),
  currency text not null check (currency in ('GBP', 'EUR', 'USD')),
  rate_micros bigint not null check (rate_micros > 0),
  usd_cents bigint not null,
  usd_overridden boolean not null default false,
  category_id uuid not null,
  payment_method_id uuid not null,
  trip_id uuid,
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Composite keys: a row can only point at the same user's rows.
  foreign key (user_id, category_id) references public.categories (user_id, id),
  foreign key (user_id, payment_method_id) references public.payment_methods (user_id, id),
  foreign key (user_id, trip_id) references public.trips (user_id, id)
);

create table public.transfers (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  moved_on date not null,
  amount_minor bigint not null check (amount_minor <> 0),
  currency text not null check (currency in ('GBP', 'EUR', 'USD')),
  rate_micros bigint not null check (rate_micros > 0),
  usd_cents bigint not null,
  from_method_id uuid,
  to_method_id uuid not null,
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (user_id, from_method_id) references public.payment_methods (user_id, id),
  foreign key (user_id, to_method_id) references public.payment_methods (user_id, id)
);

-- Every change the server has accepted, so a retry is recognized instead of reapplied.
create table public.applied_mutations (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mutation_id uuid not null,
  applied_at timestamptz not null default now(),
  primary key (user_id, mutation_id)
);

-- The server clock decides "last write wins"; clients cannot set updated_at.
create function public.stamp_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings', 'categories', 'payment_methods', 'trips', 'expenses', 'transfers'] loop
    execute format('create trigger stamp before insert or update on public.%I
      for each row execute function public.stamp_updated_at()', t);
    execute format('create index on public.%I (user_id, updated_at, id)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows: read" on public.%I for select to authenticated
      using (user_id = (select auth.uid()))', t);
    execute format('create policy "own rows: add" on public.%I for insert to authenticated
      with check (user_id = (select auth.uid()))', t);
    execute format('create policy "own rows: change" on public.%I for update to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    -- No delete policy or grant: deletes are always soft.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.applied_mutations enable row level security;
create policy "own rows: read" on public.applied_mutations for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own rows: add" on public.applied_mutations for insert to authenticated
  with check (user_id = (select auth.uid()));
revoke all on public.applied_mutations from anon, authenticated;
grant select, insert on public.applied_mutations to authenticated;

-- Applies a batch of changes. Each stands alone: one bad row never blocks the others.
create function public.push_changes(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  change jsonb;
  tbl text;
  cols text[];
  result jsonb := '[]'::jsonb;
  saved jsonb;
  is_new boolean;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if jsonb_array_length(changes) > 200 then raise exception 'Too many changes in one batch'; end if;

  for change in select * from jsonb_array_elements(changes) loop
    begin
      tbl := change ->> 'table';
      cols := case tbl
        when 'settings' then array['weekly_budget_cents', 'total_budget_cents', 'gbp_rate_micros',
          'eur_rate_micros', 'semester_start', 'semester_end', 'setup_done']
        when 'categories' then array['name', 'is_everyday', 'sort', 'archived']
        when 'payment_methods' then array['name', 'kind', 'sort', 'archived']
        when 'trips' then array['name', 'budget_cents', 'sort', 'archived']
        when 'expenses' then array['spent_on', 'amount_minor', 'currency', 'rate_micros', 'usd_cents',
          'usd_overridden', 'category_id', 'payment_method_id', 'trip_id', 'note']
        when 'transfers' then array['moved_on', 'amount_minor', 'currency', 'rate_micros', 'usd_cents',
          'from_method_id', 'to_method_id', 'note']
      end;
      if cols is null then raise exception 'Unknown table'; end if;
      cols := cols || array['created_at', 'deleted_at'];

      insert into public.applied_mutations (user_id, mutation_id)
        values (me, (change ->> 'mutation_id')::uuid) on conflict do nothing;
      is_new := found;

      if is_new then
        execute format(
          'insert into public.%1$I (id, user_id, %2$s)
             select r.id, $2, %3$s from jsonb_populate_record(null::public.%1$I, $1) r
           on conflict (id) do update set %4$s',
          tbl,
          (select string_agg(format('%I', c), ', ') from unnest(cols) c),
          (select string_agg(format('r.%I', c), ', ') from unnest(cols) c),
          (select string_agg(format('%1$I = excluded.%1$I', c), ', ') from unnest(cols) c)
        ) using change -> 'row', me;
      end if;

      execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl)
        into saved using (change -> 'row' ->> 'id')::uuid;
      result := result || jsonb_build_object(
        'mutation_id', change ->> 'mutation_id',
        'status', case when is_new then 'applied' else 'duplicate' end,
        'row', saved);
    exception when others then
      -- The sub-block rolls back, including the applied_mutations row, so it can be retried.
      result := result || jsonb_build_object(
        'mutation_id', change ->> 'mutation_id', 'status', 'rejected', 'error', sqlerrm);
    end;
  end loop;
  return result;
end $$;

-- Rows changed after (since, after_id), oldest first.
create function public.pull_changes(tbl text, since timestamptz, after_id uuid, max_rows integer) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if tbl not in ('settings', 'categories', 'payment_methods', 'trips', 'expenses', 'transfers') then
    raise exception 'Unknown table';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(p) order by p.updated_at, p.id), ''[]''::jsonb) from (
       select * from public.%I where user_id = auth.uid() and (updated_at, id) > ($1, $2)
       order by updated_at, id limit $3) p', tbl)
    into result using since, after_id, least(max_rows, 1000);
  return result;
end $$;

-- First sign-in: starting settings, categories and Cash. Does nothing on later calls.
create function public.ensure_defaults() returns void
language plpgsql security invoker set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  insert into public.settings (id, user_id) values (me, me) on conflict (id) do nothing;
  if not found then return; end if;
  insert into public.payment_methods (id, user_id, name, kind, sort)
    values (gen_random_uuid(), me, 'Cash', 'cash', 1000);
  insert into public.categories (id, user_id, name, is_everyday, sort)
    select gen_random_uuid(), me, c.name, c.everyday, c.ord::int
    from unnest(
      array['Groceries & food', 'Eating out', 'Going out', 'Local transport', 'Flights/trains/buses',
            'Lodging', 'Activities', 'Shopping', 'School', 'Phone', 'Other'],
      array[true, true, true, true, false, false, true, true, true, true, true]
    ) with ordinality as c (name, everyday, ord);
end $$;

revoke execute on function public.push_changes(jsonb) from public, anon;
revoke execute on function public.pull_changes(text, timestamptz, uuid, integer) from public, anon;
revoke execute on function public.ensure_defaults() from public, anon;
grant execute on function public.push_changes(jsonb) to authenticated;
grant execute on function public.pull_changes(text, timestamptz, uuid, integer) to authenticated;
grant execute on function public.ensure_defaults() to authenticated;
