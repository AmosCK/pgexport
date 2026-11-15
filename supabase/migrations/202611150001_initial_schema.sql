-- PG Bison Export Portal: initial hosted schema.
-- Run in the Supabase SQL editor or with the Supabase CLI.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'customer' check (role in ('customer','internal','admin')),
  status text not null default 'active' check (status in ('active','pending','disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text not null unique,
  phone text not null default '',
  city text not null default '',
  country text not null default '',
  currency text not null default 'ZAR',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  item_code text primary key,
  description text not null default '',
  hs_code text not null default '',
  supplier_code text not null default '',
  supplier_description text not null default '',
  category text not null default 'Other',
  unit text not null default 'each',
  moq numeric not null default 1,
  moq_unit text not null default 'pieces',
  pieces_per_pack numeric not null default 1,
  unit_cost numeric,
  customer_price numeric,
  length_mm numeric,
  width_mm numeric,
  depth_mm numeric,
  weight_kg numeric,
  pack_length_mm numeric,
  pack_width_mm numeric,
  pack_depth_mm numeric,
  pack_weight_kg numeric,
  source_sheets text[] not null default '{}',
  data_quality jsonb not null default '{}'::jsonb,
  workbook_updated_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.portal_settings (
  id text primary key default 'main' check (id = 'main'),
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.export_quotes (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  customer_id uuid references public.customer_profiles(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'Draft' check (status in ('Draft','In review','Sent','Accepted','Expired','Declined')),
  destination text not null default '',
  currency text not null default 'ZAR',
  total numeric not null default 0,
  weight_kg numeric not null default 0,
  volume_m3 numeric not null default 0,
  vehicle text not null default '',
  quote_data jsonb not null default '{}'::jsonb,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  record_type text not null,
  record_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('internal','admin') and p.status = 'active') $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'admin' and p.status = 'active') $$;

create or replace function public.customer_profile_id()
returns uuid language sql stable security definer set search_path = public
as $$ select c.id from public.customer_profiles c where c.auth_user_id = auth.uid() limit 1 $$;

create or replace function public.create_portal_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(user_id, full_name, role, status)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), 'customer',
    case when exists (select 1 from public.customer_profiles c where lower(c.email) = lower(new.email) and c.auth_user_id is null) then 'active' else 'pending' end)
  on conflict (user_id) do nothing;
  perform set_config('portal.auth_linking','true',true);
  update public.customer_profiles set auth_user_id = new.id, updated_at = now()
    where lower(email) = lower(new.email) and auth_user_id is null;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_portal on auth.users;
create trigger on_auth_user_created_portal after insert on auth.users
for each row execute procedure public.create_portal_user();

alter table public.profiles enable row level security;
alter table public.customer_profiles enable row level security;
alter table public.products enable row level security;
alter table public.portal_settings enable row level security;
alter table public.export_quotes enable row level security;
alter table public.audit_events enable row level security;

drop policy if exists "profile self or staff read" on public.profiles;
create policy "profile self or staff read" on public.profiles for select to authenticated
using (user_id = auth.uid() or public.is_admin());
drop policy if exists "profile self limited update" on public.profiles;
create policy "profile self limited update" on public.profiles for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid() and role = 'customer');
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() and current_setting('portal.allow_role_change',true) is distinct from 'true' and (new.role is distinct from old.role or new.status is distinct from old.status or new.user_id is distinct from old.user_id) then
    raise exception 'Only an administrator may change account roles or status';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_profile_privileges_trigger on public.profiles;
create trigger protect_profile_privileges_trigger before update on public.profiles
for each row execute procedure public.protect_profile_privileges();

create or replace function public.protect_customer_link()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_staff() and current_setting('portal.auth_linking',true) is distinct from 'true' and (new.id is distinct from old.id or new.email is distinct from old.email or new.auth_user_id is distinct from old.auth_user_id or new.created_by is distinct from old.created_by) then
    raise exception 'Customers cannot change account links';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_customer_link_trigger on public.customer_profiles;
create trigger protect_customer_link_trigger before update on public.customer_profiles
for each row execute procedure public.protect_customer_link();

drop policy if exists "customer self or staff read" on public.customer_profiles;
create policy "customer self or staff read" on public.customer_profiles for select to authenticated
using (auth_user_id = auth.uid() or public.is_staff());
drop policy if exists "staff manage customers" on public.customer_profiles;
create policy "staff manage customers" on public.customer_profiles for all to authenticated
using (public.is_staff()) with check (public.is_staff());
drop policy if exists "customer update own contact" on public.customer_profiles;
create policy "customer update own contact" on public.customer_profiles for update to authenticated
using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());

drop policy if exists "authenticated read products" on public.products;
create policy "authenticated read products" on public.products for select to authenticated using (true);
drop policy if exists "admin manage products" on public.products;
create policy "admin manage products" on public.products for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- The workbook's latest-cost value is private. Customers receive customer_price
-- through the role-checking API; internal cost is returned only by api/products.js.
revoke all on public.products from anon, authenticated;
grant select(item_code,description,hs_code,category,unit,moq,moq_unit,pieces_per_pack,customer_price,length_mm,width_mm,depth_mm,weight_kg,pack_length_mm,pack_width_mm,pack_depth_mm,pack_weight_kg,source_sheets,workbook_updated_at,updated_at) on public.products to authenticated;

drop policy if exists "authenticated read settings" on public.portal_settings;
create policy "authenticated read settings" on public.portal_settings for select to authenticated using (true);
drop policy if exists "admin manage settings" on public.portal_settings;
create policy "admin manage settings" on public.portal_settings for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "quote owner customer or staff read" on public.export_quotes;
create policy "quote owner customer or staff read" on public.export_quotes for select to authenticated
using (created_by = auth.uid() or customer_id = public.customer_profile_id() or public.is_staff());
drop policy if exists "staff or customer create quote" on public.export_quotes;
create policy "staff or customer create quote" on public.export_quotes for insert to authenticated
with check (created_by = auth.uid() and (public.is_staff() or (customer_id = public.customer_profile_id() and status = 'Draft')));
drop policy if exists "quote creator or staff update" on public.export_quotes;
create policy "quote creator or staff update" on public.export_quotes for update to authenticated
using (created_by = auth.uid() or public.is_staff()) with check (created_by = auth.uid() or public.is_staff());

create or replace function public.protect_quote_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_staff() then
    if new.created_by is distinct from old.created_by or new.reference is distinct from old.reference or new.customer_id is distinct from old.customer_id or new.customer_id is distinct from public.customer_profile_id() then
      raise exception 'Customer quote ownership cannot be changed';
    end if;
    if old.status = 'Draft' and new.status <> 'Draft' then
      raise exception 'Only staff can issue a quote';
    end if;
    if old.status <> 'Sent' and new.status is distinct from old.status then
      raise exception 'Only an issued quote can be accepted or declined';
    end if;
    if old.status = 'Sent' and (new.status not in ('Accepted','Declined') or new.quote_data is distinct from old.quote_data or new.total is distinct from old.total or new.destination is distinct from old.destination) then
      raise exception 'Customers can only accept or decline an issued quote';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_quote_fields_trigger on public.export_quotes;
create trigger protect_quote_fields_trigger before update on public.export_quotes
for each row execute procedure public.protect_quote_fields();
drop policy if exists "staff delete quotes" on public.export_quotes;
create policy "staff delete quotes" on public.export_quotes for delete to authenticated using (public.is_staff());

drop policy if exists "staff read audit" on public.audit_events;
create policy "staff read audit" on public.audit_events for select to authenticated using (public.is_admin());
drop policy if exists "authenticated append audit" on public.audit_events;
create policy "authenticated append audit" on public.audit_events for insert to authenticated with check (actor_id = auth.uid());

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('quote-documents','quote-documents',false,20971520,array['application/pdf','image/jpeg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

drop policy if exists "quote members read documents" on storage.objects;
create policy "quote members read documents" on storage.objects for select to authenticated
using (bucket_id='quote-documents' and exists (
  select 1 from public.export_quotes q where q.id::text=(storage.foldername(name))[1]
  and (q.created_by=auth.uid() or q.customer_id=public.customer_profile_id() or public.is_staff())
));
drop policy if exists "quote members upload documents" on storage.objects;
create policy "quote members upload documents" on storage.objects for insert to authenticated
with check (bucket_id='quote-documents' and exists (
  select 1 from public.export_quotes q where q.id::text=(storage.foldername(name))[1]
  and (q.created_by=auth.uid() or q.customer_id=public.customer_profile_id() or public.is_staff())
));
drop policy if exists "staff delete documents" on storage.objects;
create policy "staff delete documents" on storage.objects for delete to authenticated
using (bucket_id='quote-documents' and public.is_staff());

insert into public.portal_settings(id, config) values ('main', '{"baseCurrency":"ZAR","currencies":[{"code":"ZAR","rate":1}],"vehicles":[],"allowBelowMoq":false}'::jsonb)
on conflict (id) do nothing;

-- Bootstrap: after the first trusted staff account signs up, promote it manually:
-- begin;
-- select set_config('portal.allow_role_change','true',true);
-- update public.profiles set role = 'admin', status = 'active' where user_id = '<AUTH USER UUID>';
-- commit;
\n