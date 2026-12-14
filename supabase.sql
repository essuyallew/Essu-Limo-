-- Essu Limo backend. Paste into Supabase > SQL Editor > Run.

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'rider' check (role in ('rider','driver','admin')),
  name text, phone text
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default ('ES-' || upper(substr(md5(random()::text),1,5))),
  rider_id uuid references profiles(id),
  rider_name text, rider_phone text,
  pickup_at timestamptz not null,
  mode text not null default 'transfer',
  pickup text not null, dropoff text,
  vehicle text, pax int default 1,
  flight text, meta text,
  total numeric(10,2), driver_pay numeric(10,2),
  driver_id uuid references profiles(id),
  status text not null default 'Requested',
  created_at timestamptz default now()
);

create table driver_locations (
  driver_id uuid primary key references profiles(id) on delete cascade,
  lat double precision, lng double precision,
  updated_at timestamptz default now()
);

create function my_role() returns text language sql security definer stable set search_path = public
as $$ select role from profiles where id = auth.uid() $$;
create function is_admin() returns boolean language sql security definer stable set search_path = public
as $$ select coalesce((select role = 'admin' from profiles where id = auth.uid()), false) $$;

create function handle_new_user() returns trigger language plpgsql security definer set search_path = public
as $$ begin
  insert into profiles(id, name) values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

alter table profiles enable row level security;
alter table bookings enable row level security;
alter table driver_locations enable row level security;

create policy "own or admin profile" on profiles for select using (id = auth.uid() or is_admin());
create policy "update own profile" on profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = my_role());
create policy "admin all profiles" on profiles for all using (is_admin()) with check (is_admin());

create policy "read own bookings" on bookings for select using (rider_id = auth.uid() or driver_id = auth.uid() or is_admin());
create policy "riders create requests" on bookings for insert with check (rider_id = auth.uid() and status = 'Requested' and driver_id is null);
create policy "admin all bookings" on bookings for all using (is_admin()) with check (is_admin());

create policy "driver writes own location" on driver_locations for insert with check (driver_id = auth.uid() and my_role() = 'driver');
create policy "driver updates own location" on driver_locations for update using (driver_id = auth.uid()) with check (driver_id = auth.uid());
create policy "read location" on driver_locations for select using (driver_id = auth.uid() or is_admin());

-- Drivers change trips only through these two functions.
create function driver_respond(p_booking uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from bookings where id = p_booking and driver_id = auth.uid() and status = 'Assigned') then
    raise exception 'No pending assignment';
  end if;
  if p_accept then update bookings set status = 'Accepted' where id = p_booking;
  else update bookings set driver_id = null, status = 'Requested' where id = p_booking;
  end if;
end $$;

create function driver_advance(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s text; n text;
begin
  select status into s from bookings where id = p_booking and driver_id = auth.uid();
  if s is null then raise exception 'Not your trip'; end if;
  n := case s when 'Accepted' then 'On the way' when 'On the way' then 'Arrived'
              when 'Arrived' then 'On board' when 'On board' then 'Completed' end;
  if n is null then raise exception 'Cannot advance from %', s; end if;
  update bookings set status = n where id = p_booking;
end $$;

alter publication supabase_realtime add table bookings;
