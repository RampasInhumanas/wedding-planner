-- Applied 14 Dec 2026 as migration "initial_schema".
-- Who may use the app: only emails listed in members (Rob and Ruth).
create table public.members (
  email text primary key,
  name text not null check (name in ('rob','ruth')),
  display_name text not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where lower(m.email) = lower(coalesce(auth.jwt()->>'email','')));
$$;
revoke all on function public.is_member() from public;
grant execute on function public.is_member() to authenticated;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

create table public.settings (
  id int primary key default 1 check (id = 1),
  wedding_date date not null default '2027-08-07',
  budget_total numeric(10,2) not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  notes text not null default '',
  due_date date,
  owner text not null default 'both' check (owner in ('rob','ruth','both')),
  done boolean not null default false,
  done_at timestamptz,
  category text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.costs (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  kind text not null default 'supplier' check (kind in ('supplier','item')),
  category text not null default '',
  status text not null default 'researching' check (status in ('researching','quoted','booked')),
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  website text not null default '',
  cost numeric(10,2),
  paid numeric(10,2) not null default 0,
  next_payment_amount numeric(10,2),
  next_payment_due date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  household text not null default '',
  side text not null default 'both' check (side in ('rob','ruth','both')),
  invited boolean not null default false,
  rsvp text not null default 'awaiting' check (rsvp in ('awaiting','yes','no')),
  dietary text not null default '',
  plus_one boolean not null default false,
  is_child boolean not null default false,
  table_no int,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'note' check (kind in ('photo','link','note')),
  title text not null default '',
  url text not null default '',
  note text not null default '',
  topic text not null default '',
  image_path text,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['settings','tasks','costs','guests','ideas'] loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members only" on public.%I for all to authenticated using (public.is_member()) with check (public.is_member())', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

alter table public.members enable row level security;
create policy "members can read members" on public.members for select to authenticated using (public.is_member());

insert into storage.buckets (id, name, public) values ('ideas','ideas', false), ('backups','backups', false);
create policy "members read idea photos" on storage.objects for select to authenticated using (bucket_id = 'ideas' and public.is_member());
create policy "members add idea photos" on storage.objects for insert to authenticated with check (bucket_id = 'ideas' and public.is_member());
create policy "members delete idea photos" on storage.objects for delete to authenticated using (bucket_id = 'ideas' and public.is_member());

-- The starter UK checklist (36 to-dos, dated back from 7 Aug 2027) was inserted as data on 14 Dec 2026.

-- 14 Dec 2026, migration "revoke_is_member_from_anon"
revoke execute on function public.is_member() from anon;
