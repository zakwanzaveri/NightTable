create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('donor', 'rider', 'hub_manager')),
  phone text,
  vehicle_type text not null default 'van' check (vehicle_type in ('van', 'bike')),
  default_venue text,
  default_lat float8,
  default_lng float8,
  hub_id uuid,
  created_at timestamptz not null default now()
);

create or replace function public.prevent_profile_role_change()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() = old.id
    and (new.role is distinct from old.role or new.hub_id is distinct from old.hub_id) then
    raise exception 'Profile role and hub assignment can only be changed by a trusted server.';
  end if;
  return new;
end
$$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.prevent_profile_role_change();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  selected_role text := new.raw_user_meta_data ->> 'role';
begin
  if selected_role is null or selected_role not in ('donor', 'rider', 'hub_manager') then
    selected_role := 'donor';
  end if;
  insert into public.profiles (id, full_name, role, phone, vehicle_type)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'NightTable User'),
    selected_role,
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    'van'
  )
  on conflict (id) do nothing;
  return new;
end
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create table if not exists public.hubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  area text not null,
  lat float8 not null,
  lng float8 not null,
  is_open_night boolean not null default true,
  capacity_meals int not null default 150,
  current_demand_meals int not null default 80,
  contact_desk text,
  is_verified boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.profiles
  drop constraint if exists profiles_hub_id_fkey;
alter table public.profiles
  add constraint profiles_hub_id_fkey foreign key (hub_id)
  references public.hubs(id) on delete set null;

create table if not exists public.food_batches (
  id uuid primary key default gen_random_uuid(),
  donor_id uuid references public.profiles(id),
  venue_name text not null,
  address_text text not null,
  lat float8 not null,
  lng float8 not null,
  thumbnail_base64 text check (thumbnail_base64 is null or length(thumbnail_base64) <= 153600),
  hours_since_cooked numeric not null check (hours_since_cooked >= 0),
  storage_type text not null check (storage_type in ('ac_chafing', 'ac_covered', 'refrigerated', 'open_lawn_covered', 'open_uncovered')),
  hygiene_sealed boolean not null default true,
  hygiene_clean_utensils boolean not null default true,
  hygiene_dairy_separated boolean not null default true,
  ambient_temp_c numeric not null default 26,
  overall_verdict text not null check (overall_verdict in ('SAFE', 'URGENT', 'BLOCKED')),
  safe_until timestamptz,
  total_safe_servings int not null default 0,
  discarded_items_count int not null default 0,
  status text not null default 'OPEN' check (status in ('OPEN', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'BLOCKED', 'EXPIRED')),
  pickup_pin text not null,
  dropoff_pin text not null,
  qr_token text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.batch_dishes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.food_batches(id) on delete cascade,
  name text not null,
  category text not null check (category in ('rice_meat', 'oil_curry', 'raw_dairy', 'bread_dry', 'sweets')),
  estimated_servings int not null check (estimated_servings >= 0),
  ai_confidence numeric not null default 1,
  source text not null check (source in ('ai_detected', 'manual_user')),
  safety_status text not null check (safety_status in ('SAFE', 'URGENT', 'DISCARD')),
  safety_reason text
);

create table if not exists public.dispatches (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.food_batches(id) on delete cascade,
  hub_id uuid not null references public.hubs(id),
  rider_id uuid references public.profiles(id),
  required_vehicle text not null check (required_vehicle in ('van', 'bike')),
  distance_km numeric not null,
  eta_minutes int not null,
  feasibility_score numeric not null,
  safety_gate_confirmed boolean not null default false,
  status text not null default 'OPEN' check (status in ('OPEN', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED')),
  picked_up_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.custody_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.food_batches(id) on delete cascade,
  event_type text not null,
  actor_role text not null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists food_batches_status_created_idx on public.food_batches(status, created_at desc);
create index if not exists food_batches_safe_until_idx on public.food_batches(safe_until);
create index if not exists batch_dishes_batch_idx on public.batch_dishes(batch_id);
create index if not exists dispatches_status_created_idx on public.dispatches(status, created_at desc);
create index if not exists dispatches_batch_idx on public.dispatches(batch_id);
create index if not exists custody_logs_batch_created_idx on public.custody_logs(batch_id, created_at);
create index if not exists hubs_open_night_idx on public.hubs(is_open_night) where is_open_night;

alter table public.profiles enable row level security;
alter table public.hubs enable row level security;
alter table public.food_batches enable row level security;
alter table public.batch_dishes enable row level security;
alter table public.dispatches enable row level security;
alter table public.custody_logs enable row level security;

drop policy if exists "Profiles are visible to signed-in users" on public.profiles;
create policy "Profiles are visible to signed-in users" on public.profiles
  for select to authenticated using (true);
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "Verified hubs are publicly visible" on public.hubs;
create policy "Verified hubs are publicly visible" on public.hubs
  for select to anon, authenticated using (is_verified);
drop policy if exists "Hub managers can update hubs" on public.hubs;
create policy "Hub managers can update hubs" on public.hubs
  for update to authenticated using (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'hub_manager' and p.hub_id = hubs.id)
  ) with check (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'hub_manager' and p.hub_id = hubs.id)
  );
drop policy if exists "Authenticated users can onboard verified hubs" on public.hubs;
create policy "Authenticated users can onboard verified hubs" on public.hubs
  for insert to authenticated with check (is_verified = false);

drop policy if exists "Batches are publicly readable" on public.food_batches;
create policy "Batches are publicly readable" on public.food_batches
  for select to anon, authenticated using (true);
drop policy if exists "Donors can create their own batches" on public.food_batches;
create policy "Donors can create their own batches" on public.food_batches
  for insert to authenticated with check (
    auth.uid() = donor_id and
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'donor')
  );
drop policy if exists "Donors can update their own batches" on public.food_batches;
create policy "Donors can update their own batches" on public.food_batches
  for update to authenticated using (
    auth.uid() = donor_id and
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'donor')
  ) with check (
    auth.uid() = donor_id and
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'donor')
  );

drop policy if exists "Batch dishes are publicly readable" on public.batch_dishes;
create policy "Batch dishes are publicly readable" on public.batch_dishes
  for select to anon, authenticated using (true);
drop policy if exists "Donors can add dishes to their batches" on public.batch_dishes;
create policy "Donors can add dishes to their batches" on public.batch_dishes
  for insert to authenticated with check (
    exists (select 1 from public.food_batches b where b.id = batch_id and b.donor_id = auth.uid())
  );

drop policy if exists "Dispatches are publicly readable" on public.dispatches;
create policy "Dispatches are publicly readable" on public.dispatches
  for select to anon, authenticated using (true);
drop policy if exists "Donors can create dispatches for their batches" on public.dispatches;
create policy "Donors can create dispatches for their batches" on public.dispatches
  for insert to authenticated with check (
    exists (select 1 from public.food_batches b where b.id = batch_id and b.donor_id = auth.uid())
  );
drop policy if exists "Assigned riders can update their dispatch" on public.dispatches;
create policy "Assigned riders can update their dispatch" on public.dispatches
  for update to authenticated using (
    auth.uid() = rider_id and
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'rider')
  ) with check (
    auth.uid() = rider_id and
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'rider')
  );

drop policy if exists "Custody logs are publicly readable" on public.custody_logs;
create policy "Custody logs are publicly readable" on public.custody_logs
  for select to anon, authenticated using (true);
drop policy if exists "Authenticated users can append custody logs" on public.custody_logs;

do $$
declare
  hub record;
begin
  for hub in
    select * from (values
      ('JPMC Attendant Desk', 'Jamshed Town', 24.8520::float8, 67.0445::float8),
      ('Civil Hospital Night Gate', 'Saddar', 24.8588::float8, 67.0102::float8),
      ('SIUT Relief Point', 'Saddar', 24.8568::float8, 67.0085::float8),
      ('Abbasi Shaheed Pantry', 'Nazimabad', 24.9182::float8, 67.0308::float8),
      ('Bahadurabad Community Hub', 'Bahadurabad', 24.8824::float8, 67.0688::float8),
      ('Korangi Night Shelter', 'Korangi', 24.8350::float8, 67.1310::float8)
    ) as seeds(name, area, lat, lng)
  loop
    insert into public.hubs (name, area, lat, lng, is_verified)
    select hub.name, hub.area, hub.lat, hub.lng, true
    where not exists (select 1 from public.hubs existing where existing.name = hub.name);
  end loop;
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'food_batches'
  ) then
    alter publication supabase_realtime add table public.food_batches;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dispatches'
  ) then
    alter publication supabase_realtime add table public.dispatches;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'hubs'
  ) then
    alter publication supabase_realtime add table public.hubs;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'custody_logs'
  ) then
    alter publication supabase_realtime add table public.custody_logs;
  end if;
end
$$;
